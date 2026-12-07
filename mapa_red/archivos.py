"""Almacén seguro de la página Documentos: cada persona guarda sus documentos en sus carpetas, los comparte con
quien quiera (solo ver o también editar), y todo queda en la bitácora del módulo.

Cómo funciona, igual que la página original pero con las reglas de la plataforma:
  - cada documento y cada carpeta tiene dueño; el dueño hace todo con lo suyo. El desarrollador hace las veces de SuperAdmin: ve y
    administra lo de todos. Los demás solo ven lo que les compartieron;
  - compartir es por documento y con una persona: «ver» (abrir y descargar) o «editar» (además renombrar, subir versión nueva y
    editar el texto). Mover, compartir y enviar a la papelera es solo del dueño;
  - el archivo se guarda en datos/documentos/<código al azar>/<versión>.bin, nunca con el nombre que trae quien lo sube
    (así no se pueden pisar archivos ni salir de la carpeta con nombres como «../../red.db»);
  - solo se aceptan unos tipos de archivo, y se comprueba que el contenido corresponda a la extensión (no basta con renombrar);
  - reemplazar NO borra lo anterior: queda como versión vieja y se puede descargar (nada se pierde por un error);
  - borrar es «a la papelera»: lo borrado junto (una carpeta con todo lo que tiene) forma un «lote» que se restaura entero;
  - si dos personas reemplazan a la vez, la segunda recibe un aviso en vez de pisar el trabajo de la primera;
  - al descargar se verifica que el archivo no se haya dañado (huella SHA-256).

Las funciones reciben `quien` = {'id', 'nombre', 'admin'} (la cuenta con sesión; lo arma web.py) y lanzan `Fallo(código, mensaje)` con
textos listos para mostrarse. Lo que alguien no puede ver responde «no existe» (404), para no revelar qué hay."""
import hashlib
import os
import re
import secrets
import sqlite3
import unicodedata
from datetime import datetime
from urllib.parse import quote

from . import almacen, comun
from .comun import Fallo, ahora, log

MAX_ARCHIVO = 20 * 1024 * 1024       # el envío viaja en JSON (base64 pesa 1/3 más) y el límite de una petición es de 30 MB
MAX_TEXTO = 1024 * 1024              # lo que se puede editar en la página (TXT y CSV)
MAX_NOMBRE = 120
MAX_CARPETA = 80
MAX_CARPETAS = 3000                  # por persona
MAX_PROFUNDIDAD = 15

# extensión -> comprobación del comienzo del archivo (None = texto)
_ZIP, _OLE = (b'PK\x03\x04', b'PK\x05\x06'), b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'
TIPOS = {
    'pdf': (b'%PDF-',), 'docx': _ZIP[:1], 'xlsx': _ZIP[:1], 'pptx': _ZIP[:1], 'doc': (_OLE,), 'xls': (_OLE,), 'ppt': (_OLE,),
    'png': (b'\x89PNG\r\n\x1a\n',), 'jpg': (b'\xff\xd8\xff',), 'jpeg': (b'\xff\xd8\xff',), 'gif': (b'GIF87a', b'GIF89a'), 'webp': (b'RIFF',),
    'txt': None, 'csv': None, 'zip': _ZIP, 'rar': (b'Rar!\x1a\x07',),
}
TEXTO = ('txt', 'csv')
# Grupos del filtro «Tipo» de la búsqueda (los de la página original; los nombres que se muestran están en documentos.js)
GRUPOS = {'pdf': ('pdf',), 'word': ('doc', 'docx'), 'excel': ('xls', 'xlsx', 'csv'), 'ppt': ('ppt', 'pptx'),
          'img': ('png', 'jpg', 'jpeg', 'gif', 'webp'), 'texto': ('txt',), 'zip': ('zip', 'rar')}
LEGIBLE ='PDF, Word, Excel, PowerPoint, imágenes (PNG, JPG, GIF, WEBP), TXT, CSV, ZIP o RAR'

# Acciones de la bitácora del módulo: clave -> texto que se muestra
ACCIONES = {
    'ARCHIVO_SUBIDO': 'Archivo subido', 'ARCHIVO_VISTO': 'Archivo abierto', 'ARCHIVO_DESCARGADO': 'Archivo descargado',
    'ARCHIVO_RENOMBRADO': 'Archivo renombrado', 'NUEVA_VERSION': 'Nueva versión', 'TEXTO_EDITADO': 'Texto editado',
    'ARCHIVO_MOVIDO': 'Archivo movido', 'ARCHIVO_ELIMINADO': 'Enviado a la papelera', 'RESTAURADO': 'Restaurado de la papelera',
    'COMPARTIDO': 'Documento compartido', 'COMPARTIDO_QUITADO': 'Se dejó de compartir',
    'CARPETA_CREADA': 'Carpeta creada', 'CARPETA_RENOMBRADA': 'Carpeta renombrada', 'CARPETA_MOVIDA': 'Carpeta movida',
    'CARPETA_ELIMINADA': 'Carpeta a la papelera', 'BITACORA_EXPORTADA': 'Bitácora exportada', 'MIGRACION': 'Cambio de formato',
}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS doc_carpetas(
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, padre_id INTEGER, dueno_id INTEGER NOT NULL, creada TEXT, borrado INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS doc_carpetas_padre ON doc_carpetas(dueno_id, padre_id);
CREATE TABLE IF NOT EXISTS doc_archivos(
  id TEXT PRIMARY KEY, carpeta_id INTEGER, dueno_id INTEGER NOT NULL, nombre TEXT NOT NULL, ext TEXT NOT NULL, version INTEGER NOT NULL,
  creado TEXT, por TEXT, borrado INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS doc_archivos_carpeta ON doc_archivos(dueno_id, carpeta_id);
CREATE TABLE IF NOT EXISTS doc_versiones(
  archivo_id TEXT NOT NULL, version INTEGER NOT NULL, nombre TEXT NOT NULL, tamano INTEGER NOT NULL, sha256 TEXT NOT NULL,
  subido TEXT, por TEXT, nota TEXT, PRIMARY KEY(archivo_id, version));
CREATE TABLE IF NOT EXISTS doc_compartidos(
  archivo_id TEXT NOT NULL, usuario_id INTEGER NOT NULL, permiso TEXT NOT NULL, creado TEXT, por TEXT, PRIMARY KEY(archivo_id, usuario_id));
CREATE INDEX IF NOT EXISTS doc_compartidos_usuario ON doc_compartidos(usuario_id);
CREATE TABLE IF NOT EXISTS doc_papelera(
  lote INTEGER PRIMARY KEY, t TEXT, por TEXT, dueno_id INTEGER NOT NULL, tipo TEXT NOT NULL, objetivo TEXT NOT NULL, nombre TEXT);
CREATE TABLE IF NOT EXISTS doc_actividad(
  id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT NOT NULL, usuario_id INTEGER, usuario TEXT, accion TEXT NOT NULL, detalle TEXT,
  archivo_id TEXT, desde TEXT);
CREATE INDEX IF NOT EXISTS doc_actividad_usuario ON doc_actividad(usuario_id, id);
"""
_listo = None


def _columnas(db, tabla):
    return [c['name'] for c in db.execute('PRAGMA table_info(%s)' % tabla)]


def _db():
    """Las tablas se crean solas la primera vez (y otra vez si se abre otra base, como en las pruebas). Si la base viene de la primera
    versión de la página (categorías del área), se pasa al formato nuevo sin perder nada."""
    global _listo
    with almacen.LOCK:
        if _listo is not almacen.DB:
            db = almacen.DB
            if 'categoria_id' in _columnas(db, 'doc_archivos'):
                _migrar_categorias(db)
            db.executescript(_SCHEMA)
            _listo = db
    return almacen.DB


def _migrar_categorias(db):
    """Primera versión (2026-10-27): documentos del área en categorías. Ahora cada documento tiene dueño: quien lo subió (por su nombre;
    si no se encuentra, el primer desarrollador). Cada categoría pasa a ser una carpeta de ese dueño. Antes se guarda una copia de la base."""
    carpeta = comun.DATOS / 'respaldos'
    carpeta.mkdir(exist_ok=True)
    destino = carpeta / ('red-antes-de-documentos-por-persona-%s.db' % datetime.now().strftime('%Y-%m-%d-%H%M%S'))
    copia = sqlite3.connect(destino)
    db.backup(copia)
    copia.close()
    try:
        os.chmod(destino, 0o600)
    except OSError:
        pass
    usuarios = {f['nombre']: f['id'] for f in db.execute('SELECT id, nombre FROM usuarios ORDER BY id')}
    admin = db.execute("SELECT id FROM usuarios WHERE rol='admin' ORDER BY id LIMIT 1").fetchone()
    admin = admin['id'] if admin else 1
    cats = {f['id']: f['nombre'] for f in db.execute('SELECT id, nombre FROM doc_categorias')} if 'doc_categorias' in [
        t['name'] for t in db.execute("SELECT name FROM sqlite_master WHERE type='table'")] else {}
    viejos = [dict(f) for f in db.execute('SELECT * FROM doc_archivos')]
    db.execute('BEGIN IMMEDIATE')
    try:
        db.execute('ALTER TABLE doc_archivos RENAME TO doc_archivos_v1')
        for sql in _SCHEMA.strip().split(';'):
            if sql.strip():
                db.execute(sql)
        nuevas = {}
        for cid, nombre in cats.items():
            duenos = sorted({usuarios.get(a['por'], admin) for a in viejos if a['categoria_id'] == cid}) or [admin]
            for d in duenos:
                nuevas[(cid, d)] = db.execute('INSERT INTO doc_carpetas(nombre, padre_id, dueno_id, creada) VALUES(?,?,?,?)', (nombre, None, d, ahora())).lastrowid
        for a in viejos:
            d = usuarios.get(a['por'], admin)
            lote = 0
            if a['borrado']:
                lote = db.execute('INSERT INTO doc_papelera(t, por, dueno_id, tipo, objetivo, nombre) VALUES(?,?,?,?,?,?)',
                                  (ahora(), 'Sistema', d, 'archivo', a['id'], a['nombre'])).lastrowid
            db.execute('INSERT INTO doc_archivos(id, carpeta_id, dueno_id, nombre, ext, version, creado, por, borrado) VALUES(?,?,?,?,?,?,?,?,?)',
                       (a['id'], nuevas.get((a['categoria_id'], d)), d, a['nombre'], a['ext'], a['version'], a['creado'], a['por'], lote))
        db.execute('DROP TABLE doc_archivos_v1')
        db.execute('DROP TABLE IF EXISTS doc_categorias')
        db.execute('INSERT INTO doc_actividad(t, usuario_id, usuario, accion, detalle, desde) VALUES(?,?,?,?,?,?)',
                   (ahora(), None, 'Sistema', 'MIGRACION', 'Las categorías pasaron a ser carpetas de quien subió cada documento (%d documentos). Copia previa: %s' % (len(viejos), destino.name), ''))
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    log.info('Documentos: %d documentos pasados al formato por persona (copia previa en %s).', len(viejos), destino)


def _carpeta_disco():
    c = comun.DATOS / 'documentos'
    c.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(c, 0o700)
    except OSError:
        pass
    return c


# ---------------------------------------------------------------- nombres y contenido
def _limpio(texto):
    return ''.join(c for c in unicodedata.normalize('NFC', str(texto or '')) if unicodedata.category(c)[0] != 'C')


def limpiar_nombre(nombre):
    """Deja solo el nombre del archivo, sin carpetas, sin caracteres peligrosos ni invisibles. Devuelve (nombre, extensión)."""
    n = re.split(r'[\\/]', str(nombre or ''))[-1]                      # sin carpetas (de Windows o de Linux)
    n = _limpio(n)                                                    # sin caracteres de control ni invisibles
    n = re.sub(r'[<>:"|?*]', '_', n)
    n = re.sub(r'\s+', ' ', n).strip(' .')
    if '.' not in n:
        raise Fallo(400, 'El archivo no tiene extensión. Tipos permitidos: %s.' % LEGIBLE)
    base, ext = n.rsplit('.', 1)
    ext = ext.lower()
    if ext not in TIPOS:
        raise Fallo(400, 'No se aceptan archivos «.%s». Tipos permitidos: %s.' % (ext[:10], LEGIBLE))
    if len(base) > MAX_NOMBRE:
        base = base[:MAX_NOMBRE].rstrip(' .')
    if not base:
        raise Fallo(400, 'El archivo necesita un nombre.')
    return base + '.' + ext, ext


def _validar_contenido(contenido, ext):
    if not isinstance(contenido, (bytes, bytearray)) or not contenido:
        raise Fallo(400, 'El archivo está vacío.')
    if len(contenido) > MAX_ARCHIVO:
        raise Fallo(413, 'El archivo pesa más de %d MB.' % (MAX_ARCHIVO // 1048576))
    firmas = TIPOS[ext]
    if firmas is None:                                                # txt / csv: texto, sin bytes nulos
        if b'\x00' in contenido[:8192]:
            raise Fallo(400, 'El contenido no parece un archivo .%s de texto.' % ext)
    elif not any(contenido.startswith(f) for f in firmas) or (ext == 'webp' and contenido[8:12] != b'WEBP'):
        raise Fallo(400, 'El contenido no corresponde a un archivo .%s (¿se le cambió la extensión?).' % ext)


def _limpiar_carpeta(nombre):
    n = re.sub(r'[\\/<>:"|?*]', '_', re.sub(r'\s+', ' ', _limpio(nombre)).strip())
    if not n:
        raise Fallo(400, 'La carpeta necesita un nombre.')
    if len(n) > MAX_CARPETA:
        raise Fallo(400, 'El nombre de la carpeta es demasiado largo (máximo %d letras).' % MAX_CARPETA)
    return n


def _escribir(archivo_id, version, contenido):
    destino = _carpeta_disco() / archivo_id
    destino.mkdir(exist_ok=True)
    try:
        os.chmod(destino, 0o700)
    except OSError:
        pass
    final = destino / ('%d.bin' % version)
    tmp = destino / ('.%d.%s.tmp' % (version, secrets.token_hex(4)))
    with open(tmp, 'wb') as f:
        f.write(contenido)
        f.flush()
        os.fsync(f.fileno())
    os.chmod(tmp, 0o600)
    os.replace(tmp, final)                                            # el archivo aparece completo o no aparece
    return final


def plano(texto):
    """Para buscar sin importar tildes ni mayúsculas."""
    return ''.join(c for c in unicodedata.normalize('NFD', str(texto or '')) if unicodedata.category(c) != 'Mn').lower()


# ---------------------------------------------------------------- personas
def _nombres(db):
    return {f['id']: f['nombre'] for f in db.execute('SELECT id, nombre FROM usuarios')}


def personas(quien):
    """Con quién se puede compartir: las cuentas activas (sin uno mismo)."""
    with almacen.LOCK:
        return [dict(f) for f in _db().execute('SELECT id, nombre, usuario FROM usuarios WHERE activo=1 AND id<>? ORDER BY nombre COLLATE NOCASE', (quien['id'],))]


# ---------------------------------------------------------------- carpetas
def _carpeta(db, quien, cid, borradas=False):
    """La carpeta si quien puede verla (es suya, o es el desarrollador). Si no, «no existe»."""
    f = db.execute('SELECT * FROM doc_carpetas WHERE id=?', (cid,)).fetchone()
    if not f or (f['borrado'] and not borradas) or (f['dueno_id'] != quien['id'] and not quien['admin']):
        raise Fallo(404, 'Esa carpeta no existe (quizá se envió a la papelera). Vuelve a «Mis documentos».')
    return f


def _migas(db, carpeta_id):
    migas, vistos = [], set()
    while carpeta_id and carpeta_id not in vistos:
        vistos.add(carpeta_id)
        f = db.execute('SELECT id, nombre, padre_id FROM doc_carpetas WHERE id=?', (carpeta_id,)).fetchone()
        if not f:
            break
        migas.insert(0, {'id': f['id'], 'nombre': f['nombre']})
        carpeta_id = f['padre_id']
    return migas


def _repetida(db, dueno, padre, nombre, excepto=None):
    if db.execute('SELECT 1 FROM doc_carpetas WHERE dueno_id=? AND padre_id IS ? AND borrado=0 AND nombre=? COLLATE NOCASE AND id IS NOT ?',
                  (dueno, padre, nombre, excepto)).fetchone():
        raise Fallo(409, 'Ya hay una carpeta llamada «%s» en ese lugar.' % nombre)


def crear_carpeta(quien, nombre, padre_id=None):
    n = _limpiar_carpeta(nombre)
    with almacen.LOCK:
        db = _db()
        dueno = quien['id']
        if padre_id:
            p = _carpeta(db, quien, padre_id)
            dueno = p['dueno_id']                                     # dentro de una carpeta ajena (desarrollador): sigue siendo del dueño
            if len(_migas(db, padre_id)) >= MAX_PROFUNDIDAD:
                raise Fallo(400, 'Hay demasiadas carpetas una dentro de otra (máximo %d).' % MAX_PROFUNDIDAD)
        if db.execute('SELECT COUNT(*) FROM doc_carpetas WHERE dueno_id=?', (dueno,)).fetchone()[0] >= MAX_CARPETAS:
            raise Fallo(400, 'Ya hay demasiadas carpetas.')
        _repetida(db, dueno, padre_id or None, n)
        cid = db.execute('INSERT INTO doc_carpetas(nombre, padre_id, dueno_id, creada) VALUES(?,?,?,?)', (n, padre_id or None, dueno, ahora())).lastrowid
    return {'id': cid, 'nombre': n, 'padreId': padre_id or None}


def renombrar_carpeta(quien, cid, nombre):
    n = _limpiar_carpeta(nombre)
    with almacen.LOCK:
        db = _db()
        c = _carpeta(db, quien, cid)
        _repetida(db, c['dueno_id'], c['padre_id'], n, cid)
        db.execute('UPDATE doc_carpetas SET nombre=? WHERE id=?', (n, cid))
    return c['nombre'], n


def _descendientes(db, cid):
    todas, pendientes = [cid], [cid]
    while pendientes:
        hijos = [f['id'] for f in db.execute('SELECT id FROM doc_carpetas WHERE padre_id=? AND borrado=0', (pendientes.pop(),))]
        todas += hijos
        pendientes += hijos
    return todas


def mover_carpeta(quien, cid, destino_id):
    with almacen.LOCK:
        db = _db()
        c = _carpeta(db, quien, cid)
        if destino_id:
            d = _carpeta(db, quien, destino_id)
            if d['dueno_id'] != c['dueno_id']:
                raise Fallo(400, 'Solo se puede mover a otra carpeta del mismo dueño.')
            if destino_id in _descendientes(db, cid):
                raise Fallo(400, 'Una carpeta no se puede mover dentro de sí misma.')
        _repetida(db, c['dueno_id'], destino_id or None, c['nombre'], cid)
        db.execute('UPDATE doc_carpetas SET padre_id=? WHERE id=?', (destino_id or None, cid))
    return c['nombre']


def quitar_carpeta(quien, cid):
    """A la papelera con todo lo que tiene (subcarpetas y documentos), como un solo «lote» que se restaura entero."""
    with almacen.LOCK:
        db = _db()
        c = _carpeta(db, quien, cid)
        todas = _descendientes(db, cid)
        db.execute('BEGIN IMMEDIATE')
        try:
            lote = db.execute('INSERT INTO doc_papelera(t, por, dueno_id, tipo, objetivo, nombre) VALUES(?,?,?,?,?,?)',
                              (ahora(), quien['nombre'], c['dueno_id'], 'carpeta', str(cid), c['nombre'])).lastrowid
            marcas = ','.join('?' * len(todas))
            n = db.execute('UPDATE doc_archivos SET borrado=? WHERE borrado=0 AND carpeta_id IN (%s)' % marcas, [lote] + todas).rowcount
            db.execute('UPDATE doc_carpetas SET borrado=? WHERE borrado=0 AND id IN (%s)' % marcas, [lote] + todas)
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            raise
    return c['nombre'], len(todas) - 1, n


# ---------------------------------------------------------------- listas
def _fila_archivo(f, nombres, compartidos=None):
    d = {'id': f['id'], 'nombre': f['nombre'], 'ext': f['ext'], 'version': f['version'], 'carpetaId': f['carpeta_id'], 'duenoId': f['dueno_id'],
         'dueno': nombres.get(f['dueno_id'], '¿?'), 'tamano': f['tamano'], 'subido': f['subido'], 'subio': f['subio'], 'creado': f['creado']}
    if compartidos is not None:
        d['compartido'] = compartidos.get(f['id'], 0)
    return d


_SEL_ARCHIVO = ('SELECT a.*, v.tamano, v.subido, v.por AS subio FROM doc_archivos a '
                'JOIN doc_versiones v ON v.archivo_id=a.id AND v.version=a.version ')


def listar(quien, carpeta_id=None, todos=False):
    """Lo que hay en una carpeta (o en la raíz). En la raíz, el desarrollador puede pedir lo de todos (`todos`)."""
    with almacen.LOCK:
        db = _db()
        nombres = _nombres(db)
        carpeta = None
        if carpeta_id:
            carpeta = _carpeta(db, quien, carpeta_id)
            dueno_q, dueno_p = 'dueno_id=? AND ', [carpeta['dueno_id']]
        elif todos and quien['admin']:
            dueno_q, dueno_p = '', []
        else:
            dueno_q, dueno_p = 'dueno_id=? AND ', [quien['id']]
        cs = db.execute('SELECT c.*, (SELECT COUNT(*) FROM doc_carpetas h WHERE h.padre_id=c.id AND h.borrado=0) AS sub, '
                        '(SELECT COUNT(*) FROM doc_archivos a WHERE a.carpeta_id=c.id AND a.borrado=0) AS docs '
                        'FROM doc_carpetas c WHERE ' + dueno_q + 'padre_id IS ? AND borrado=0 ORDER BY nombre COLLATE NOCASE', dueno_p + [carpeta_id or None]).fetchall()
        fs = db.execute(_SEL_ARCHIVO + 'WHERE ' + dueno_q.replace('dueno_id', 'a.dueno_id') + 'a.carpeta_id IS ? AND a.borrado=0 ORDER BY a.nombre COLLATE NOCASE',
                        dueno_p + [carpeta_id or None]).fetchall()
        comp = {f['archivo_id']: f['n'] for f in db.execute('SELECT archivo_id, COUNT(*) AS n FROM doc_compartidos GROUP BY archivo_id')}
        return {
            'carpeta': {'id': carpeta['id'], 'nombre': carpeta['nombre'], 'padreId': carpeta['padre_id'], 'duenoId': carpeta['dueno_id'],
                        'dueno': nombres.get(carpeta['dueno_id'], '¿?')} if carpeta else None,
            'migas': _migas(db, carpeta_id) if carpeta_id else [],
            'carpetas': [{'id': c['id'], 'nombre': c['nombre'], 'duenoId': c['dueno_id'], 'dueno': nombres.get(c['dueno_id'], '¿?'),
                          'creada': c['creada'], 'subcarpetas': c['sub'], 'documentos': c['docs']} for c in cs],
            'archivos': [_fila_archivo(f, nombres, comp) for f in fs]}


def _ruta_texto(db, carpeta_id):
    return ' › '.join(m['nombre'] for m in _migas(db, carpeta_id)) if carpeta_id else ''


def buscar(quien, texto, todos=False, carpeta_id=None, tipo='', desde='', hasta=''):
    """Busca documentos y carpetas sin importar tildes ni mayúsculas (filtros traídos de la versión nueva de la página original).
    Un documento coincide por su nombre o por el de una carpeta donde está guardado (a cualquier nivel); en «todos» también por su dueño.
    Dentro de una carpeta busca solo en ella y sus subcarpetas; en la raíz, en todo lo propio (o de todos, para el desarrollador).
    `tipo` = un grupo de GRUPOS o «carpeta» (solo carpetas); `desde`/`hasta` = días de Honduras (AAAA-MM-DD) de la última versión."""
    q = plano(_limpio(texto or '')).strip()[:100]
    tipo = tipo if tipo in GRUPOS or tipo == 'carpeta' else ''
    d1, d2 = _dia_utc(desde), _dia_utc(hasta, True)
    res = {'archivos': [], 'carpetas': [], 'mas': False}
    if not (q or tipo or d1 or d2):
        return res
    with almacen.LOCK:
        db = _db()
        nombres = _nombres(db)
        base = _carpeta(db, quien, carpeta_id) if carpeta_id else None
        en_todos = todos and quien['admin'] and not base
        w, p = ('', []) if en_todos else (' AND dueno_id=?', [base['dueno_id'] if base else quien['id']])
        carpetas = {f['id']: f for f in db.execute('SELECT id, nombre, padre_id, dueno_id, creada FROM doc_carpetas WHERE borrado=0' + w, p)}
        dentro = set(_descendientes(db, carpeta_id)) if base else None

        def camino(cid):
            """Las carpetas desde la raíz (o desde la carpeta donde se busca, sin incluirla) hasta cid."""
            c, vistos = [], set()
            while cid in carpetas and cid not in vistos and cid != carpeta_id:
                vistos.add(cid)
                c.insert(0, carpetas[cid])
                cid = carpetas[cid]['padre_id']
            return c

        def ruta(cid):
            return ' › '.join(m['nombre'] for m in _migas(db, cid)) if base else ' › '.join(c['nombre'] for c in camino(cid))

        def coincide(*textos):
            return not q or any(q in plano(t) for t in textos)

        if tipo != 'carpeta':
            sql = _SEL_ARCHIVO + 'WHERE a.borrado=0' + w.replace('dueno_id', 'a.dueno_id')
            if tipo:
                sql += ' AND a.ext IN (%s)' % ','.join('?' * len(GRUPOS[tipo]))
                p = p + list(GRUPOS[tipo])
            for op, v in (('>=', d1), ('<=', d2)):
                if v:
                    sql += ' AND v.subido %s ?' % op
                    p = p + [v]
            for f in db.execute(sql + ' ORDER BY a.nombre COLLATE NOCASE', p):
                if dentro is not None and f['carpeta_id'] not in dentro:
                    continue
                if coincide(f['nombre'], *[c['nombre'] for c in camino(f['carpeta_id'])], *([nombres.get(f['dueno_id'], '')] if en_todos else [])):
                    if len(res['archivos']) >= 300:
                        res['mas'] = True
                        break
                    d = _fila_archivo(f, nombres)
                    d['ruta'] = ruta(f['carpeta_id'])
                    res['archivos'].append(d)
        if tipo == 'carpeta' or (q and not tipo):
            for c in sorted(carpetas.values(), key=lambda c: plano(c['nombre'])):
                if c['id'] == carpeta_id or (dentro is not None and c['id'] not in dentro) or (d1 and (c['creada'] or '') < d1) or (d2 and (c['creada'] or '') > d2):
                    continue
                if coincide(c['nombre'], *([nombres.get(c['dueno_id'], '')] if en_todos else [])) and len(res['carpetas']) < 100:
                    res['carpetas'].append({'id': c['id'], 'nombre': c['nombre'], 'duenoId': c['dueno_id'], 'dueno': nombres.get(c['dueno_id'], '¿?'),
                                            'creada': c['creada'], 'ruta': ruta(c['padre_id'])})
        return res


def resumen(quien, todos=False):
    with almacen.LOCK:
        db = _db()
        w, p = ('', []) if todos and quien['admin'] else (' AND a.dueno_id=?', [quien['id']])
        f = db.execute('SELECT COUNT(*) AS n, COALESCE(SUM(v.tamano), 0) AS b FROM doc_archivos a JOIN doc_versiones v ON v.archivo_id=a.id AND v.version=a.version '
                       'WHERE a.borrado=0' + w, p).fetchone()
        historico = db.execute('SELECT COALESCE(SUM(v.tamano), 0) FROM doc_versiones v JOIN doc_archivos a ON a.id=v.archivo_id WHERE 1=1' + w, p).fetchone()[0]
        carpetas = db.execute('SELECT COUNT(*) FROM doc_carpetas a WHERE borrado=0' + w, p).fetchone()[0]
        conmigo = db.execute('SELECT COUNT(*) FROM doc_compartidos s JOIN doc_archivos a ON a.id=s.archivo_id WHERE s.usuario_id=? AND a.borrado=0', (quien['id'],)).fetchone()[0]
        papelera = db.execute('SELECT COUNT(*) FROM doc_papelera WHERE 1=1' + ('' if quien['admin'] else ' AND dueno_id=?'), [] if quien['admin'] else [quien['id']]).fetchone()[0]
        return {'archivos': f['n'], 'bytes': f['b'], 'bytesConVersiones': historico, 'carpetas': carpetas, 'compartidosConmigo': conmigo, 'papelera': papelera}


def todas_mis_carpetas(quien, dueno_id=None):
    """Árbol plano de carpetas de un dueño (para «Mover a…»), con su ruta."""
    with almacen.LOCK:
        db = _db()
        dueno = dueno_id if (dueno_id and quien['admin']) else quien['id']
        filas = [dict(f) for f in db.execute('SELECT id, nombre, padre_id FROM doc_carpetas WHERE dueno_id=? AND borrado=0', (dueno,))]
        return sorted(({'id': f['id'], 'padreId': f['padre_id'], 'ruta': _ruta_texto(db, f['id'])} for f in filas), key=lambda x: plano(x['ruta']))


# ---------------------------------------------------------------- documentos
def _acceso(db, quien, archivo_id, borrados=False):
    """(fila, permiso): «dueno» (el dueño o el desarrollador), «editar» o «ver». Sin acceso: «no existe»."""
    f = db.execute('SELECT * FROM doc_archivos WHERE id=?', (str(archivo_id),)).fetchone()
    if f and (not f['borrado'] or borrados):
        if f['dueno_id'] == quien['id'] or quien['admin']:
            return f, 'dueno'
        s = db.execute('SELECT permiso FROM doc_compartidos WHERE archivo_id=? AND usuario_id=?', (f['id'], quien['id'])).fetchone()
        if s and not f['borrado']:
            return f, s['permiso']
    raise Fallo(404, 'Ese documento no existe o no está compartido contigo.')


def _exigir(permiso, quiero):
    if quiero == 'editar' and permiso not in ('dueno', 'editar'):
        raise Fallo(403, 'Te compartieron este documento solo para verlo.')
    if quiero == 'dueno' and permiso != 'dueno':
        raise Fallo(403, 'Solo el dueño del documento puede hacer esto.')


def _duplicado(db, dueno, carpeta_id, sha, excepto=None):
    f = db.execute('SELECT a.id, a.nombre FROM doc_archivos a JOIN doc_versiones v ON v.archivo_id=a.id AND v.version=a.version '
                   'WHERE a.dueno_id=? AND a.carpeta_id IS ? AND a.borrado=0 AND v.sha256=? AND a.id<>?', (dueno, carpeta_id, sha, excepto or '')).fetchone()
    if f:
        raise Fallo(409, 'Ese mismo archivo ya está en esta carpeta como «%s».' % f['nombre'], {'duplicado': f['id']})


def subir(quien, carpeta_id, nombre, contenido, nota=''):
    nombre, ext = limpiar_nombre(nombre)
    _validar_contenido(contenido, ext)
    sha = hashlib.sha256(contenido).hexdigest()
    with almacen.LOCK:
        db = _db()
        dueno = _carpeta(db, quien, carpeta_id)['dueno_id'] if carpeta_id else quien['id']
        _duplicado(db, dueno, carpeta_id or None, sha)
        aid = secrets.token_hex(16)
        ruta = _escribir(aid, 1, contenido)
        try:
            db.execute('BEGIN IMMEDIATE')
            db.execute('INSERT INTO doc_archivos(id, carpeta_id, dueno_id, nombre, ext, version, creado, por) VALUES(?,?,?,?,?,?,?,?)',
                       (aid, carpeta_id or None, dueno, nombre, ext, 1, ahora(), quien['nombre'][:80]))
            db.execute('INSERT INTO doc_versiones(archivo_id, version, nombre, tamano, sha256, subido, por, nota) VALUES(?,?,?,?,?,?,?,?)',
                       (aid, 1, nombre, len(contenido), sha, ahora(), quien['nombre'][:80], _limpio(nota)[:300]))
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            ruta.unlink(missing_ok=True)                              # que no quede un archivo huérfano
            raise
    return ver(quien, aid)


def reemplazar(quien, archivo_id, version_vista, nombre, contenido, nota=''):
    """Sube una versión nueva. `version_vista` es la versión que quien reemplaza tenía en pantalla: si mientras tanto otra persona
    ya reemplazó el documento, se avisa en vez de pisarlo. El documento conserva su nombre; la versión guarda el del archivo subido."""
    nombre, ext = limpiar_nombre(nombre)
    _validar_contenido(contenido, ext)
    return _nueva_version(quien, archivo_id, version_vista, nombre, ext, contenido, nota)


def guardar_texto(quien, archivo_id, version_vista, texto, nota=''):
    """Lo editado en la página (TXT o CSV) se guarda como versión nueva, en UTF-8."""
    if not isinstance(texto, str):
        raise Fallo(400, 'Texto inválido.')
    contenido = texto.replace('\r\n', '\n').encode('utf-8')
    if len(contenido) > MAX_TEXTO:
        raise Fallo(413, 'El texto pesa más de 1 MB; edítalo en tu equipo y sube una versión nueva.')
    if not contenido:
        raise Fallo(400, 'El texto está vacío. Si quieres quitar el documento, envíalo a la papelera.')
    with almacen.LOCK:
        a, _ = _acceso(_db(), quien, archivo_id)
    if a['ext'] not in TEXTO:
        raise Fallo(400, 'Solo se pueden editar en la página los archivos TXT y CSV.')
    return _nueva_version(quien, archivo_id, version_vista, None, a['ext'], contenido, nota or 'Editado en la página')


def _nueva_version(quien, archivo_id, version_vista, nombre, ext, contenido, nota):
    sha = hashlib.sha256(contenido).hexdigest()
    with almacen.LOCK:
        db = _db()
        a, permiso = _acceso(db, quien, archivo_id)
        _exigir(permiso, 'editar')
        if a['version'] != version_vista:
            raise Fallo(409, 'Otra persona ya cambió este documento (ahora va por la versión %d). Recarga y vuelve a intentarlo.' % a['version'])
        if ext != a['ext']:
            raise Fallo(400, 'La versión nueva debe ser del mismo tipo (.%s), no .%s.' % (a['ext'], ext))
        actual = db.execute('SELECT nombre, sha256 FROM doc_versiones WHERE archivo_id=? AND version=?', (archivo_id, a['version'])).fetchone()
        if actual['sha256'] == sha:
            raise Fallo(409, 'No hay cambios: es igual a la versión actual.')
        _duplicado(db, a['dueno_id'], a['carpeta_id'], sha, archivo_id)
        v = a['version'] + 1
        ruta = _escribir(archivo_id, v, contenido)
        try:
            db.execute('BEGIN IMMEDIATE')
            db.execute('INSERT INTO doc_versiones(archivo_id, version, nombre, tamano, sha256, subido, por, nota) VALUES(?,?,?,?,?,?,?,?)',
                       (archivo_id, v, nombre or actual['nombre'], len(contenido), sha, ahora(), quien['nombre'][:80], _limpio(nota)[:300]))
            db.execute('UPDATE doc_archivos SET version=? WHERE id=?', (v, archivo_id))
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            ruta.unlink(missing_ok=True)
            raise
    return ver(quien, archivo_id)


def ver(quien, archivo_id, borrados=True):
    """El documento con sus versiones (la más nueva primero), el permiso de quien lo ve y, para el dueño, con quién está compartido."""
    with almacen.LOCK:
        db = _db()
        a, permiso = _acceso(db, quien, archivo_id, borrados)
        nombres = _nombres(db)
        vs = [dict(v) for v in db.execute('SELECT version, nombre, tamano, sha256, subido, por, nota FROM doc_versiones WHERE archivo_id=? ORDER BY version DESC', (a['id'],))]
        comp = [{'usuarioId': s['usuario_id'], 'nombre': nombres.get(s['usuario_id'], '¿?'), 'permiso': s['permiso'], 'desde': s['creado']}
                for s in db.execute('SELECT * FROM doc_compartidos WHERE archivo_id=? ORDER BY creado', (a['id'],))] if permiso == 'dueno' else []
        return {'id': a['id'], 'carpetaId': a['carpeta_id'], 'nombre': a['nombre'], 'ext': a['ext'], 'version': a['version'], 'creado': a['creado'],
                'por': a['por'], 'duenoId': a['dueno_id'], 'dueno': nombres.get(a['dueno_id'], '¿?'), 'permiso': permiso, 'mio': a['dueno_id'] == quien['id'],
                'borrado': bool(a['borrado']), 'migas': _migas(db, a['carpeta_id']) if permiso == 'dueno' else [], 'versiones': vs, 'compartido': comp}


def renombrar(quien, archivo_id, nombre):
    """Cambia cómo se ve el nombre; la extensión no se puede cambiar."""
    nuevo, ext = limpiar_nombre(nombre)
    with almacen.LOCK:
        a, permiso = _acceso(_db(), quien, archivo_id)
        _exigir(permiso, 'editar')
        if ext != a['ext']:
            raise Fallo(400, 'La extensión no se puede cambiar (.%s).' % a['ext'])
        _db().execute('UPDATE doc_archivos SET nombre=? WHERE id=?', (nuevo, archivo_id))
    return a['nombre'], nuevo


def mover(quien, archivo_id, carpeta_id):
    with almacen.LOCK:
        db = _db()
        a, permiso = _acceso(db, quien, archivo_id)
        _exigir(permiso, 'dueno')
        if carpeta_id and _carpeta(db, quien, carpeta_id)['dueno_id'] != a['dueno_id']:
            raise Fallo(400, 'Solo se puede mover a una carpeta del mismo dueño.')
        v = db.execute('SELECT sha256 FROM doc_versiones WHERE archivo_id=? AND version=?', (archivo_id, a['version'])).fetchone()
        _duplicado(db, a['dueno_id'], carpeta_id or None, v['sha256'], archivo_id)
        db.execute('UPDATE doc_archivos SET carpeta_id=? WHERE id=?', (carpeta_id or None, archivo_id))
    return a['nombre']


def quitar(quien, archivo_id):
    """A la papelera: el archivo y sus versiones siguen en disco. Mientras esté ahí, nadie más lo ve (tampoco a quien se le compartió)."""
    with almacen.LOCK:
        db = _db()
        a, permiso = _acceso(db, quien, archivo_id)
        _exigir(permiso, 'dueno')
        db.execute('BEGIN IMMEDIATE')
        try:
            lote = db.execute('INSERT INTO doc_papelera(t, por, dueno_id, tipo, objetivo, nombre) VALUES(?,?,?,?,?,?)',
                              (ahora(), quien['nombre'], a['dueno_id'], 'archivo', a['id'], a['nombre'])).lastrowid
            db.execute('UPDATE doc_archivos SET borrado=? WHERE id=?', (lote, archivo_id))
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            raise
    return a['nombre']


# ---------------------------------------------------------------- compartir
PERMISOS = ('ver', 'editar')


def compartir(quien, archivo_id, usuario_id, permiso):
    if permiso not in PERMISOS:
        raise Fallo(400, 'Elige «Solo ver» o «Puede editar».')
    with almacen.LOCK:
        db = _db()
        a, p = _acceso(db, quien, archivo_id)
        _exigir(p, 'dueno')
        u = db.execute('SELECT id, nombre FROM usuarios WHERE id=? AND activo=1', (usuario_id,)).fetchone()
        if not u or u['id'] == a['dueno_id']:
            raise Fallo(400, 'Elige otra persona (una cuenta activa que no sea el dueño).')
        db.execute('INSERT INTO doc_compartidos(archivo_id, usuario_id, permiso, creado, por) VALUES(?,?,?,?,?) '
                   'ON CONFLICT(archivo_id, usuario_id) DO UPDATE SET permiso=excluded.permiso', (a['id'], u['id'], permiso, ahora(), quien['nombre']))
    return a['nombre'], u['nombre']


def dejar_de_compartir(quien, archivo_id, usuario_id):
    with almacen.LOCK:
        db = _db()
        a, p = _acceso(db, quien, archivo_id)
        _exigir(p, 'dueno')
        if not db.execute('DELETE FROM doc_compartidos WHERE archivo_id=? AND usuario_id=?', (a['id'], usuario_id)).rowcount:
            raise Fallo(404, 'Ya no estaba compartido con esa persona.')
        return a['nombre'], _nombres(db).get(usuario_id, '¿?')


def compartidos_conmigo(quien):
    with almacen.LOCK:
        db = _db()
        nombres = _nombres(db)
        filas = db.execute(_SEL_ARCHIVO.replace('SELECT a.*', 'SELECT a.*, s.permiso, s.creado AS compartido_el') +
                           'JOIN doc_compartidos s ON s.archivo_id=a.id WHERE s.usuario_id=? AND a.borrado=0 ORDER BY a.nombre COLLATE NOCASE', (quien['id'],)).fetchall()
        res = []
        for f in filas:
            d = _fila_archivo(f, nombres)
            d.update(permiso=f['permiso'], compartidoEl=f['compartido_el'])
            res.append(d)
        return res


# ---------------------------------------------------------------- papelera
def papelera(quien):
    with almacen.LOCK:
        db = _db()
        nombres = _nombres(db)
        w, p = ('', []) if quien['admin'] else (' WHERE dueno_id=?', [quien['id']])
        res = []
        for f in db.execute('SELECT * FROM doc_papelera' + w + ' ORDER BY lote DESC', p):
            n = db.execute('SELECT COUNT(*), COALESCE(SUM(v.tamano), 0) FROM doc_archivos a JOIN doc_versiones v ON v.archivo_id=a.id AND v.version=a.version WHERE a.borrado=?', (f['lote'],)).fetchone()
            d = {'lote': f['lote'], 'tipo': f['tipo'], 'nombre': f['nombre'], 't': f['t'], 'por': f['por'], 'dueno': nombres.get(f['dueno_id'], '¿?'),
                 'duenoId': f['dueno_id'], 'documentos': n[0], 'bytes': n[1]}
            if f['tipo'] == 'archivo':
                a = db.execute('SELECT ext, carpeta_id FROM doc_archivos WHERE id=?', (f['objetivo'],)).fetchone()
                d.update(ext=a['ext'] if a else '', id=f['objetivo'], estaba=_ruta_texto(db, a['carpeta_id']) if a else '')
            else:
                c = db.execute('SELECT padre_id FROM doc_carpetas WHERE id=?', (int(f['objetivo']),)).fetchone()
                d['estaba'] = _ruta_texto(db, c['padre_id']) if c else ''
                d['carpetas'] = db.execute('SELECT COUNT(*) FROM doc_carpetas WHERE borrado=?', (f['lote'],)).fetchone()[0] - 1
            res.append(d)
        return res


def restaurar(quien, lote):
    """Devuelve todo el lote a donde estaba. Si su carpeta ya no existe (o está en la papelera), vuelve a la raíz del dueño."""
    with almacen.LOCK:
        db = _db()
        f = db.execute('SELECT * FROM doc_papelera WHERE lote=?', (lote,)).fetchone()
        if not f or (f['dueno_id'] != quien['id'] and not quien['admin']):
            raise Fallo(404, 'Eso ya no está en la papelera.')
        db.execute('BEGIN IMMEDIATE')
        try:
            a_raiz = False
            if f['tipo'] == 'carpeta':
                c = db.execute('SELECT * FROM doc_carpetas WHERE id=?', (int(f['objetivo']),)).fetchone()
                padre = c['padre_id'] and db.execute('SELECT borrado FROM doc_carpetas WHERE id=?', (c['padre_id'],)).fetchone()
                if c['padre_id'] and (not padre or padre['borrado']):
                    db.execute('UPDATE doc_carpetas SET padre_id=NULL WHERE id=?', (c['id'],))
                    a_raiz = True
                nuevo = c['nombre']
                while db.execute('SELECT 1 FROM doc_carpetas WHERE dueno_id=? AND padre_id IS ? AND borrado=0 AND nombre=? COLLATE NOCASE',
                                 (c['dueno_id'], None if a_raiz else c['padre_id'], nuevo)).fetchone():
                    nuevo = nuevo + ' (restaurada)'                    # no queda con el mismo nombre que otra de su lugar
                db.execute('UPDATE doc_carpetas SET nombre=? WHERE id=?', (nuevo, c['id']))
            else:
                a = db.execute('SELECT * FROM doc_archivos WHERE id=?', (f['objetivo'],)).fetchone()
                if a['carpeta_id']:
                    c = db.execute('SELECT borrado FROM doc_carpetas WHERE id=?', (a['carpeta_id'],)).fetchone()
                    if not c or c['borrado']:
                        db.execute('UPDATE doc_archivos SET carpeta_id=NULL WHERE id=?', (a['id'],))
                        a_raiz = True
            db.execute('UPDATE doc_carpetas SET borrado=0 WHERE borrado=?', (lote,))
            db.execute('UPDATE doc_archivos SET borrado=0 WHERE borrado=?', (lote,))
            db.execute('DELETE FROM doc_papelera WHERE lote=?', (lote,))
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            raise
    return f['nombre'], f['tipo'], a_raiz


# ---------------------------------------------------------------- descargar y vista previa
def abrir_para_descargar(quien, archivo_id, version=None):
    """Devuelve (contenido, nombre para la descarga, ext). Comprueba que el archivo siga intacto."""
    with almacen.LOCK:
        a, _ = _acceso(_db(), quien, archivo_id, borrados=True)      # lo de la papelera solo lo abre su dueño (o el desarrollador)
        v = _db().execute('SELECT * FROM doc_versiones WHERE archivo_id=? AND version=?', (a['id'], a['version'] if version is None else int(version))).fetchone()
    if not v:
        raise Fallo(404, 'Esa versión no existe.')
    ruta = _carpeta_disco() / a['id'] / ('%d.bin' % v['version'])
    try:
        datos = ruta.read_bytes()
    except OSError:
        raise Fallo(500, 'No se encuentra el archivo en el servidor. Avisa al desarrollador (puede estar en los respaldos).') from None
    if hashlib.sha256(datos).hexdigest() != v['sha256']:
        raise Fallo(500, 'El archivo guardado se dañó y no se puede entregar. Avisa al desarrollador (hay que recuperarlo del respaldo).')
    nombre = a['nombre'] if v['version'] == a['version'] else v['nombre']   # la versión vigente se descarga con el nombre del documento
    return datos, nombre, a['ext'], v['version']


def cabeceras_vista():
    """Para la vista previa: los bytes los lee y dibuja la propia página (PDF, Word, Excel, imágenes, texto), así que se entregan
    como datos sin tipo, sin caché y «encerrados» (sandbox): abiertos directamente, el navegador no los muestra ni los ejecuta."""
    return {'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
            'Content-Security-Policy': "default-src 'none'; sandbox"}


def cabeceras_descarga(nombre):
    """Cabeceras HTTP para entregar siempre como descarga y con el nombre bien escrito (también con tildes y «ñ»)."""
    ascii_ = re.sub(r'[^A-Za-z0-9._ -]', '_', unicodedata.normalize('NFKD', nombre).encode('ascii', 'ignore').decode()) or 'documento'
    return {'Content-Disposition': 'attachment; filename="%s"; filename*=UTF-8\'\'%s' % (ascii_, quote(nombre, safe='')),
            'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'}


# ---------------------------------------------------------------- bitácora del módulo
def registrar(quien, accion, detalle='', archivo_id=None, desde=''):
    """Anota una acción. Abrir el mismo documento varias veces seguidas cuenta una sola vez cada 10 minutos (no llena la bitácora)."""
    try:
        with almacen.LOCK:
            db = _db()
            if accion == 'ARCHIVO_VISTO':
                u = db.execute("SELECT t FROM doc_actividad WHERE usuario_id=? AND accion='ARCHIVO_VISTO' AND archivo_id=? ORDER BY id DESC LIMIT 1",
                               (quien['id'], archivo_id)).fetchone()
                if u and (datetime.strptime(ahora(), '%Y-%m-%dT%H:%M:%SZ') - datetime.strptime(u['t'], '%Y-%m-%dT%H:%M:%SZ')).total_seconds() < 600:
                    return
            db.execute('INSERT INTO doc_actividad(t, usuario_id, usuario, accion, detalle, archivo_id, desde) VALUES(?,?,?,?,?,?,?)',
                       (ahora(), quien['id'], quien['nombre'][:100], accion, _limpio(detalle)[:500], archivo_id, desde or ''))
    except sqlite3.Error as e:                                        # la bitácora nunca debe impedir el trabajo
        log.warning('No se pudo anotar en la bitácora de documentos: %s', e)


def _dia_utc(v, fin=False):
    """Un día que elige la persona (AAAA-MM-DD, hora de Honduras) → su inicio o su fin en UTC, como se guarda en la base. None si no vale."""
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(v or '')):
        return None
    try:
        d = datetime.strptime(v + ('T23:59:59' if fin else 'T00:00:00'), '%Y-%m-%dT%H:%M:%S')
    except ValueError:             # 2026-02-31 y parecidos
        return None
    return d.replace(tzinfo=comun.ZONA).astimezone(comun.UTC).strftime('%Y-%m-%dT%H:%M:%SZ')


def _filtros(quien, f):
    where, p, desc = [], [], []
    if not quien['admin']:
        where.append('usuario_id=?')
        p.append(quien['id'])
    elif str(f.get('u') or '').isdigit():
        where.append('usuario_id=?')
        p.append(int(f['u']))
        with almacen.LOCK:
            desc.append('Persona: ' + _nombres(_db()).get(int(f['u']), '#' + str(f['u'])))
    a = f.get('a') or ''
    if a in ACCIONES:
        where.append('accion=?')
        p.append(a)
        desc.append('Acción: ' + ACCIONES[a])
    for k, op, fin, texto in (('desde', '>=', False, 'Desde'), ('hasta', '<=', True, 'Hasta')):
        v = f.get(k) or ''
        utc = _dia_utc(v, fin)
        if utc:
            where.append('t %s ?' % op)
            p.append(utc)
            desc.append('%s %s' % (texto, '/'.join(reversed(v.split('-')))))
    q = _limpio(f.get('q') or '').strip()[:100]
    if q:
        where.append('(detalle LIKE ? OR usuario LIKE ?)')
        p += ['%' + q + '%'] * 2
        desc.append('Texto: «%s»' % q)
    return (' WHERE ' + ' AND '.join(where)) if where else '', p, ' · '.join(desc) or 'Sin filtros'


def actividad(quien, filtros, pagina=1, por_pagina=50):
    w, p, desc = _filtros(quien, filtros)
    with almacen.LOCK:
        db = _db()
        total = db.execute('SELECT COUNT(*) FROM doc_actividad' + w, p).fetchone()[0]
        paginas = max(1, -(-total // por_pagina))
        pagina = min(max(1, pagina), paginas)
        filas = [dict(f) for f in db.execute('SELECT id, t, usuario_id, usuario, accion, detalle, archivo_id, desde FROM doc_actividad' + w +
                                             ' ORDER BY id DESC LIMIT ? OFFSET ?', p + [por_pagina, (pagina - 1) * por_pagina])]
        todo = db.execute('SELECT COUNT(*) FROM doc_actividad' + ('' if quien['admin'] else ' WHERE usuario_id=?'), [] if quien['admin'] else [quien['id']]).fetchone()[0]
    return {'filas': filas, 'total': total, 'totalSinFiltros': todo, 'pagina': pagina, 'paginas': paginas, 'filtros': desc}


def actividad_para_exportar(quien, filtros, maximo=10000):
    w, p, desc = _filtros(quien, filtros)
    with almacen.LOCK:
        filas = [dict(f) for f in _db().execute('SELECT t, usuario, accion, detalle, desde FROM doc_actividad' + w + ' ORDER BY id DESC LIMIT ?', p + [maximo + 1])]
    return filas[:maximo], len(filas) > maximo, desc
