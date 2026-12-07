"""Pruebas del almacén de documentos (mapa_red/archivos.py): nombres, tipos, dueños, carpetas, compartir, versiones, papelera por lotes,
conflictos, descargas, bitácora y el paso desde el formato anterior (categorías del área)."""
import json, sqlite3, sys, tempfile, shutil, threading
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, RAIZ)
from mapa_red import almacen, archivos, comun, seguridad
from mapa_red.comun import Fallo

tmp = tempfile.mkdtemp(prefix='redtest-doc-')
comun.DATOS = Path(tmp)
almacen.abrir()
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1
def falla(codigo, f, *a, **k):
    try: f(*a, **k)
    except Fallo as e: return e.codigo == codigo
    return False
def cuenta(usuario, nombre, rol='tecnico', activo=1):
    sal, h = seguridad.hash_clave('Una-clave-larga-93')
    uid = almacen.DB.execute('INSERT INTO usuarios(usuario, nombre, rol, sal, clave, activo) VALUES(?,?,?,?,?,?)', (usuario, nombre, rol, sal, h, activo)).lastrowid
    return {'id': uid, 'nombre': nombre, 'admin': rol == 'admin'}

PDF = b'%PDF-1.4\n' + b'a' * 100
try:
    dev, ana, luis, marta = cuenta('dev', 'Desarrollador', 'admin'), cuenta('ana', 'Ana Castro'), cuenta('luis', 'Luis Reyes'), cuenta('marta', 'Marta Soto', 'lector')
    baja = cuenta('baja', 'Cuenta Desactivada', activo=0)

    # nombres y tipos
    ok(archivos.limpiar_nombre('../../etc/passwd.pdf')[0] == 'passwd.pdf', 'nombre: se quitan las carpetas (Linux)')
    ok(archivos.limpiar_nombre('C:\\Users\\x\\Informe: final?.PDF')[0] == 'Informe_ final_.pdf', 'nombre: carpetas de Windows, signos raros y mayúsculas')
    ok(archivos.limpiar_nombre('Acta\u202egpj.pdf')[0] == 'Actagpj.pdf', 'nombre: caracteres invisibles que disfrazan la extensión')
    ok(archivos.limpiar_nombre('Inventario años 2026.xlsx')[0] == 'Inventario años 2026.xlsx', 'nombre: tildes y ñ se conservan')
    ok(falla(400, archivos.limpiar_nombre, 'virus.exe') and falla(400, archivos.limpiar_nombre, 'pagina.html') and falla(400, archivos.limpiar_nombre, 'logo.svg'), 'tipos: se rechazan .exe, .html y .svg')
    ok(falla(400, archivos.limpiar_nombre, 'sin_extension') and falla(400, archivos.limpiar_nombre, '.pdf'), 'nombre: sin extensión o sin nombre')
    ok(len(archivos.limpiar_nombre('a' * 500 + '.pdf')[0]) <= archivos.MAX_NOMBRE + 4, 'nombre: se acorta si es larguísimo')
    ok(all(t in archivos.TIPOS for t in ('zip', 'rar', 'gif', 'webp')), 'tipos de la página original: ZIP, RAR, GIF y WEBP también se aceptan')

    # carpetas (cada persona las suyas)
    c1 = archivos.crear_carpeta(ana, '  Contratos  ')
    ok(c1['nombre'] == 'Contratos', 'carpeta: se limpian los espacios')
    ok(falla(409, archivos.crear_carpeta, ana, 'contratos'), 'carpeta: no se repite en el mismo lugar (ni con otras mayúsculas)')
    ok(archivos.crear_carpeta(luis, 'Contratos')['nombre'] == 'Contratos', 'carpeta: otra persona puede tener una con el mismo nombre')
    ok(falla(400, archivos.crear_carpeta, ana, '   ') and falla(400, archivos.crear_carpeta, ana, 'x' * 100), 'carpeta: vacía o demasiado larga')
    sub = archivos.crear_carpeta(ana, '2026', c1['id'])
    subsub = archivos.crear_carpeta(ana, 'Firmados', sub['id'])
    ok(archivos.crear_carpeta(ana, 'Contratos', sub['id'])['nombre'] == 'Contratos', 'carpeta: el mismo nombre sí puede ir en otro lugar')
    ok(falla(404, archivos.crear_carpeta, luis, 'Intrusa', c1['id']), 'carpeta: nadie crea carpetas dentro de las de otra persona')
    cd = archivos.crear_carpeta(dev, 'Del desarrollador', c1['id'])
    ok(archivos.listar(ana, c1['id'])['carpetas'][-1]['nombre'] == 'Del desarrollador', 'carpeta: el desarrollador puede crear dentro de las de otro (y queda del dueño)')
    l = archivos.listar(ana, subsub['id'])
    ok([m['nombre'] for m in l['migas']] == ['Contratos', '2026', 'Firmados'], 'carpeta: el camino (migas) completo')
    ok(falla(404, archivos.listar, luis, c1['id']) and archivos.listar(dev, c1['id'])['carpeta']['dueno'] == 'Ana Castro', 'carpeta: solo la ve su dueño y el desarrollador')
    ok(falla(400, archivos.mover_carpeta, ana, c1['id'], subsub['id']), 'carpeta: no se puede mover dentro de sí misma')
    ok(falla(400, archivos.mover_carpeta, dev, c1['id'], archivos.crear_carpeta(dev, 'Mía')['id']), 'carpeta: no se mueve a la carpeta de otro dueño')
    ok(archivos.renombrar_carpeta(ana, sub['id'], 'Año 2026') == ('2026', 'Año 2026'), 'carpeta: renombrar')

    # subir
    d = archivos.subir(ana, c1['id'], 'Contrato 1.pdf', PDF, 'primera')
    ok(d['version'] == 1 and d['nombre'] == 'Contrato 1.pdf' and len(d['id']) == 32 and d['dueno'] == 'Ana Castro' and d['permiso'] == 'dueno', 'subir: documento creado con código al azar y dueño')
    ruta = Path(tmp) / 'documentos' / d['id'] / '1.bin'
    ok(ruta.exists() and oct(ruta.stat().st_mode)[-3:] == '600', 'subir: guardado con otro nombre y permisos privados')
    ok(falla(409, archivos.subir, ana, c1['id'], 'Copia.pdf', PDF), 'subir: el mismo contenido en la misma carpeta se rechaza')
    ok(archivos.subir(ana, sub['id'], 'Copia.pdf', PDF)['nombre'] == 'Copia.pdf', 'subir: el mismo archivo en otra carpeta sí se permite')
    ok(falla(400, archivos.subir, ana, c1['id'], 'falso.pdf', b'<html><script>alert(1)</script>'), 'subir: un HTML con extensión .pdf se detecta')
    ok(falla(400, archivos.subir, ana, c1['id'], 'falso.docx', PDF), 'subir: un PDF renombrado a .docx se detecta')
    ok(falla(400, archivos.subir, ana, c1['id'], 'falso.webp', b'RIFF0000AVI '), 'subir: un video renombrado a .webp se detecta')
    ok(archivos.subir(ana, None, 'Respaldo.zip', b'PK\x03\x04' + b'z' * 30)['ext'] == 'zip' and archivos.subir(ana, None, 'r.rar', b'Rar!\x1a\x07\x00x')['ext'] == 'rar', 'subir: ZIP y RAR de verdad sí, a la raíz')
    ok(falla(400, archivos.subir, ana, None, 'vacio.pdf', b''), 'subir: archivo vacío')
    ok(falla(413, archivos.subir, ana, None, 'grande.pdf', b'%PDF-' + b'0' * archivos.MAX_ARCHIVO), 'subir: demasiado grande')
    ok(falla(400, archivos.subir, ana, None, 'bin.txt', b'hola\x00mundo'), 'subir: un .txt con contenido binario')
    ok(falla(404, archivos.subir, luis, c1['id'], 'x.pdf', b'%PDF-1.4 x'), 'subir: nadie sube a la carpeta de otra persona')
    ok(falla(404, archivos.subir, ana, 99999, 'x.pdf', b'%PDF-1.4 x'), 'subir: carpeta que no existe')
    ok(not list((Path(tmp) / 'documentos').rglob('*.tmp')), 'subir: no quedan archivos temporales')

    # acceso y compartir
    ok(falla(404, archivos.ver, luis, d['id']), 'sin compartir, otra persona no lo ve (y no se revela que existe)')
    ok(archivos.ver(dev, d['id'])['permiso'] == 'dueno', 'el desarrollador lo ve como dueño (SuperAdmin)')
    ok(archivos.compartir(ana, d['id'], luis['id'], 'ver') == ('Contrato 1.pdf', 'Luis Reyes'), 'compartir: con Luis, solo ver')
    ok(archivos.ver(luis, d['id'])['permiso'] == 'ver' and archivos.ver(luis, d['id'])['compartido'] == [] and archivos.ver(luis, d['id'])['migas'] == [], 'con «ver» lo abre, sin ver con quién más está ni sus carpetas')
    ok(falla(403, archivos.renombrar, luis, d['id'], 'x.pdf') and falla(403, archivos.reemplazar, luis, d['id'], 1, 'x.pdf', b'%PDF-1.4 l'), 'con «ver» no renombra ni sube versiones')
    ok(archivos.abrir_para_descargar(luis, d['id'])[0] == PDF, 'con «ver» sí descarga')
    ok(falla(400, archivos.compartir, ana, d['id'], baja['id'], 'ver') and falla(400, archivos.compartir, ana, d['id'], ana['id'], 'ver') and falla(400, archivos.compartir, ana, d['id'], luis['id'], 'todo'), 'compartir: no con cuentas desactivadas, ni consigo mismo, ni con permisos inventados')
    ok(falla(403, archivos.compartir, luis, d['id'], marta['id'], 'ver'), 'compartir: solo el dueño comparte')
    archivos.compartir(ana, d['id'], luis['id'], 'editar')
    ok(archivos.ver(luis, d['id'])['permiso'] == 'editar' and len(archivos.ver(ana, d['id'])['compartido']) == 1, 'compartir otra vez cambia el permiso (no se duplica)')
    archivos.compartir(ana, d['id'], marta['id'], 'ver')
    ok([x['nombre'] for x in archivos.compartidos_conmigo(marta)] == ['Contrato 1.pdf'] and archivos.compartidos_conmigo(marta)[0]['dueno'] == 'Ana Castro', '«Compartidos conmigo» del jefe (lector): también tiene su espacio')
    ok(archivos.resumen(luis)['compartidosConmigo'] == 1, 'resumen: cuenta lo compartido conmigo')

    # versiones (con «editar») y conflictos
    PDF2 = b'%PDF-1.7\n' + b'b' * 200
    d2 = archivos.reemplazar(luis, d['id'], 1, 'Contrato 1 (firmado).pdf', PDF2, 'con firma')
    ok(d2['version'] == 2 and d2['nombre'] == 'Contrato 1.pdf' and d2['versiones'][0]['nombre'] == 'Contrato 1 (firmado).pdf' and d2['versiones'][0]['por'] == 'Luis Reyes', 'versión nueva por quien puede editar: conserva el nombre del documento')
    ok(archivos.abrir_para_descargar(ana, d['id'], 1)[0] == PDF and archivos.abrir_para_descargar(ana, d['id'])[0] == PDF2, 'se pueden bajar la vieja y la nueva')
    ok(archivos.abrir_para_descargar(ana, d['id'], 1)[1] == 'Contrato 1.pdf', 'la versión vieja se descarga con el nombre que tenía al subirla')
    ok(falla(409, archivos.reemplazar, ana, d['id'], 1, 'otra.pdf', b'%PDF-1.4 otra'), 'si otra persona ya subió una versión, se avisa en vez de pisar')
    ok(falla(400, archivos.reemplazar, ana, d['id'], 2, 'otra.xlsx', b'PK\x03\x04x'), 'la versión nueva debe ser del mismo tipo')
    ok(falla(409, archivos.reemplazar, ana, d['id'], 2, 'igual.pdf', PDF2), 'igual a la versión actual: no hay cambios')
    res = []
    def intento(n):
        try: archivos.reemplazar(ana, d['id'], 2, 'v%d.pdf' % n, b'%PDF-1.4 ' + bytes([65 + n]) * 50); res.append('ok')
        except Fallo as e: res.append(e.codigo)
    hs = [threading.Thread(target=intento, args=(n,)) for n in range(6)]
    [h.start() for h in hs]; [h.join() for h in hs]
    ok(res.count('ok') == 1 and res.count(409) == 5 and archivos.ver(ana, d['id'])['version'] == 3, '6 a la vez → gana una y las otras 5 reciben el aviso')

    # editar texto en la página
    t = archivos.subir(ana, None, 'notas.txt', 'Revisar SW-06'.encode())
    t2 = archivos.guardar_texto(ana, t['id'], 1, 'Revisar SW-06\r\nFa0/23 cambiado ✓', 'revisado')
    ok(t2['version'] == 2 and archivos.abrir_para_descargar(ana, t['id'])[0] == 'Revisar SW-06\nFa0/23 cambiado ✓'.encode(), 'texto: se guarda como versión nueva, en UTF-8 y con saltos normales')
    ok(falla(400, archivos.guardar_texto, ana, d['id'], 3, 'x') and falla(409, archivos.guardar_texto, ana, t['id'], 1, 'otro') and falla(400, archivos.guardar_texto, ana, t['id'], 2, ''), 'texto: solo TXT/CSV, con la versión vigente y sin dejarlo vacío')
    ok(falla(413, archivos.guardar_texto, ana, t['id'], 2, 'x' * (archivos.MAX_TEXTO + 1)), 'texto: más de 1 MB no se edita en la página')
    ok(falla(404, archivos.guardar_texto, luis, t['id'], 2, 'intruso'), 'texto: nadie edita lo que no le compartieron')

    # mover, renombrar
    ok(archivos.renombrar(luis, d['id'], 'Contrato Norte.pdf') == ('Contrato 1.pdf', 'Contrato Norte.pdf'), 'renombrar: también quien puede editar')
    ok(falla(400, archivos.renombrar, ana, d['id'], 'Contrato.docx'), 'renombrar: sin cambiar el tipo')
    ok(falla(403, archivos.mover, luis, d['id'], None), 'mover: solo el dueño')
    ok(archivos.mover(ana, d['id'], sub['id']) and archivos.ver(ana, d['id'])['carpetaId'] == sub['id'], 'mover a otra carpeta')
    ok(falla(400, archivos.mover, dev, d['id'], archivos.crear_carpeta(dev, 'Otra mía')['id']), 'mover: no a la carpeta de otra persona')

    # buscar y listar
    nb = lambda r: [x['nombre'] for x in r['archivos']]
    ok(nb(archivos.buscar(ana, 'nórte')) == ['Contrato Norte.pdf'] and archivos.buscar(ana, 'norte')['archivos'][0]['ruta'] == 'Contratos › Año 2026', 'buscar: sin tildes ni mayúsculas, con dónde está')
    ok(nb(archivos.buscar(luis, 'norte')) == [] and len(archivos.buscar(dev, 'norte', todos=True)['archivos']) == 1, 'buscar: cada quien en lo suyo; el desarrollador en todo')
    r = archivos.buscar(ana, 'ano 2026')
    ok('Contrato Norte.pdf' in nb(r) and [c['nombre'] for c in r['carpetas']] == ['Año 2026'] and r['carpetas'][0]['ruta'] == 'Contratos', 'buscar: por el nombre de la carpeta salen la carpeta y lo que tiene dentro')
    ok(nb(archivos.buscar(dev, 'ana castro', todos=True)) and nb(archivos.buscar(ana, 'ana castro')) == [], 'buscar por dueño: solo en «todos» del desarrollador')
    ok(nb(archivos.buscar(ana, 'respaldo', carpeta_id=c1['id'])) == [] and nb(archivos.buscar(ana, 'norte', carpeta_id=c1['id'])) == ['Contrato Norte.pdf'], 'buscar dentro de una carpeta: solo en ella y sus subcarpetas')
    ok(nb(archivos.buscar(ana, 'contratos', carpeta_id=c1['id'])) == [], 'buscar dentro de una carpeta: su propio nombre no hace que todo coincida')
    ok(sorted(nb(archivos.buscar(ana, '', tipo='zip'))) == ['Respaldo.zip', 'r.rar'] and archivos.buscar(ana, '', tipo='zip')['carpetas'] == [], 'filtro por tipo (sin texto): solo ese tipo, sin carpetas')
    r = archivos.buscar(ana, '', tipo='carpeta', carpeta_id=c1['id'])
    ok(r['archivos'] == [] and {'Año 2026', 'Firmados'} <= {c['nombre'] for c in r['carpetas']} and c1['id'] not in [c['id'] for c in r['carpetas']], '«Solo carpetas»: las subcarpetas, sin documentos ni la carpeta misma')
    ok(len(nb(archivos.buscar(ana, '', desde='2000-01-01'))) >= 4 and nb(archivos.buscar(ana, '', hasta='2000-01-01')) == [], 'filtro por fechas')
    ok(archivos.buscar(ana, '', desde='2026-02-31') == {'archivos': [], 'carpetas': [], 'mas': False} and archivos.buscar(ana, '', tipo='exe')['archivos'] == [], 'fechas o tipos inválidos se ignoran (sin error)')
    ok(falla(404, archivos.buscar, luis, 'x', carpeta_id=c1['id']), 'nadie busca dentro de la carpeta de otra persona')
    raiz = archivos.listar(dev, todos=True)
    ok({c['dueno'] for c in raiz['carpetas']} >= {'Ana Castro', 'Luis Reyes', 'Desarrollador'}, 'listar todo (desarrollador): las carpetas de todos con su dueño')
    ok(archivos.listar(ana)['archivos'][0]['nombre'] in ('notas.txt', 'Respaldo.zip', 'r.rar'), 'listar la raíz propia')
    ok([a['compartido'] for a in archivos.listar(ana, sub['id'])['archivos'] if a['id'] == d['id']] == [2], 'la lista dice con cuántas personas está compartido')

    # papelera por lotes
    nombre, subc, docs = archivos.quitar_carpeta(ana, c1['id'])
    ok((nombre, subc) == ('Contratos', 4) and docs == 2, 'carpeta a la papelera con todo lo que tiene (4 subcarpetas, 2 documentos)')
    ok(falla(404, archivos.ver, luis, d['id']) and archivos.compartidos_conmigo(luis) == [], 'en la papelera, a quien se le compartió ya no lo ve')
    ok(all(c['id'] != c1['id'] for c in archivos.listar(ana)['carpetas']) and archivos.buscar(ana, 'norte')['archivos'] == [], 'ya no aparece en la lista ni en la búsqueda')
    ok(archivos.abrir_para_descargar(ana, d['id'], 1)[0] == PDF, 'nada se borra: su dueño aún lo puede descargar')
    p = archivos.papelera(ana)
    ok(len(p) == 1 and p[0]['tipo'] == 'carpeta' and p[0]['documentos'] == 2 and p[0]['carpetas'] == 4, 'la papelera muestra el lote con lo que contiene')
    ok(archivos.papelera(luis) == [] and len(archivos.papelera(dev)) == 1, 'la papelera de cada quien; el desarrollador ve la de todos')
    ok(falla(404, archivos.restaurar, luis, p[0]['lote']), 'nadie restaura lo de otra persona')
    archivos.crear_carpeta(ana, 'Contratos')                 # mientras tanto, otra con el mismo nombre
    ok(archivos.restaurar(ana, p[0]['lote']) == ('Contratos', 'carpeta', False), 'restaurar el lote completo')
    nombres = sorted(c['nombre'] for c in archivos.listar(ana)['carpetas'])
    ok('Contratos (restaurada)' in nombres and archivos.ver(luis, d['id'])['permiso'] == 'editar', 'si ya hay otra igual, vuelve como «(restaurada)»; lo compartido vuelve a verse')
    archivos.quitar(ana, t['id'])
    archivos.quitar_carpeta(ana, c1['id'])
    lote_t = [x for x in archivos.papelera(ana) if x['tipo'] == 'archivo'][0]['lote']
    archivos.restaurar(ana, lote_t)
    ok(archivos.ver(ana, t['id'])['carpetaId'] is None, 'un documento suelto vuelve a su lugar')
    doc_en_sub = archivos.subir(ana, archivos.crear_carpeta(ana, 'Temporal')['id'], 'suelto.pdf', b'%PDF-1.4 suelto')
    archivos.quitar(ana, doc_en_sub['id'])
    archivos.quitar_carpeta(ana, doc_en_sub['carpetaId'])
    l_doc = [x for x in archivos.papelera(ana) if x['nombre'] == 'suelto.pdf'][0]['lote']
    ok(archivos.restaurar(ana, l_doc)[2] is True and archivos.ver(ana, doc_en_sub['id'])['carpetaId'] is None, 'si su carpeta sigue en la papelera, vuelve a la raíz (y se avisa)')

    # integridad y descargas
    (Path(tmp) / 'documentos' / d['id'] / '1.bin').write_bytes(b'%PDF-1.4 alterado')
    ok(falla(500, archivos.abrir_para_descargar, ana, d['id'], 1), 'un archivo alterado en disco se detecta y no se entrega')
    (Path(tmp) / 'documentos' / d['id'] / '1.bin').unlink()
    ok(falla(500, archivos.abrir_para_descargar, ana, d['id'], 1), 'archivo que falta en disco → aviso claro')
    ok(falla(404, archivos.abrir_para_descargar, ana, '../../red', 1) and falla(404, archivos.ver, ana, "x' OR 1=1 --"), 'un código inventado o malicioso no encuentra nada')
    h = archivos.cabeceras_descarga('Informe año "final".pdf')
    ok('attachment' in h['Content-Disposition'] and 'filename*=UTF-8\'\'Informe%20a%C3%B1o%20%22final%22.pdf' in h['Content-Disposition'] and h['X-Content-Type-Options'] == 'nosniff', 'cabeceras: siempre descarga, con tildes bien escritas')
    ok('"' not in h['Content-Disposition'].split('filename="')[1].split('"')[0], 'cabeceras: el nombre simple no puede cerrar la comilla')
    ok('sandbox' in archivos.cabeceras_vista()['Content-Security-Policy'], 'vista previa: los bytes van encerrados (sandbox)')

    # bitácora del módulo
    archivos.registrar(ana, 'ARCHIVO_VISTO', '«x»', d['id'], '10.0.0.5')
    archivos.registrar(ana, 'ARCHIVO_VISTO', '«x»', d['id'], '10.0.0.5')
    archivos.registrar(luis, 'ARCHIVO_DESCARGADO', '«Contrato Norte.pdf»', d['id'], '10.0.0.6')
    ok(archivos.actividad(ana, {})['total'] == 1, 'bitácora: abrir lo mismo varias veces seguidas cuenta una vez')
    ok(archivos.actividad(luis, {})['filas'][0]['accion'] == 'ARCHIVO_DESCARGADO' and archivos.actividad(luis, {})['total'] == 1, 'bitácora: cada quien ve lo suyo')
    ok(archivos.actividad(dev, {})['total'] == 2 and archivos.actividad(dev, {'u': str(luis['id'])})['total'] == 1, 'bitácora: el desarrollador ve todo y filtra por persona')
    ok(archivos.actividad(dev, {'q': 'norte'})['total'] == 1 and archivos.actividad(dev, {'a': 'ARCHIVO_VISTO'})['total'] == 1, 'bitácora: filtros por texto y por acción')
    hoy = __import__('datetime').datetime.now(comun.ZONA).strftime('%Y-%m-%d')
    ok(archivos.actividad(dev, {'desde': hoy, 'hasta': hoy})['total'] == 2 and archivos.actividad(dev, {'desde': '2099-01-01'})['total'] == 0, 'bitácora: filtros por fecha (hora de Honduras)')
    ok(archivos.actividad(dev, {'u': "1 OR 1=1", 'a': 'INVENTADA', 'desde': "2026'--"})['total'] == 2, 'bitácora: filtros inválidos se ignoran (sin inyección)')
    ok(archivos.actividad(dev, {}, pagina=99, por_pagina=1)['pagina'] == 2, 'bitácora: página fuera de rango → la última')
    filas, cortado, desc = archivos.actividad_para_exportar(dev, {'u': str(luis['id'])})
    ok(len(filas) == 1 and not cortado and desc == 'Persona: Luis Reyes', 'bitácora: exportar con la descripción del filtro')
finally:
    almacen.DB.close()
    shutil.rmtree(tmp, ignore_errors=True)

# ---- paso desde el formato anterior (categorías del área, 2026-10-27) ----
tmp = tempfile.mkdtemp(prefix='redtest-doc-v1-')
try:
    comun.DATOS = Path(tmp)
    db = sqlite3.connect(Path(tmp) / 'red.db')
    db.executescript(almacen.SCHEMA + """
      CREATE TABLE doc_categorias(id INTEGER PRIMARY KEY, nombre TEXT UNIQUE COLLATE NOCASE NOT NULL, creada TEXT);
      CREATE TABLE doc_archivos(id TEXT PRIMARY KEY, categoria_id INTEGER NOT NULL, nombre TEXT NOT NULL, ext TEXT NOT NULL, version INTEGER NOT NULL, creado TEXT, por TEXT, borrado INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE doc_versiones(archivo_id TEXT NOT NULL, version INTEGER NOT NULL, nombre TEXT NOT NULL, tamano INTEGER NOT NULL, sha256 TEXT NOT NULL, subido TEXT, por TEXT, nota TEXT, PRIMARY KEY(archivo_id, version));
      INSERT INTO usuarios(id, usuario, nombre, rol, sal, clave) VALUES (1, 'carlos', 'Carlos', 'admin', x'00', x'00'), (2, 'ana', 'Ana', 'tecnico', x'00', x'00');
      INSERT INTO doc_categorias VALUES (1, 'Actas', '2026-10-27T10:00:00Z'), (2, 'Vacía', '2026-10-27T10:00:00Z');
      INSERT INTO doc_archivos VALUES ('a1', 1, 'Acta.pdf', 'pdf', 1, 't', 'Carlos', 0), ('a2', 1, 'De Ana.pdf', 'pdf', 1, 't', 'Ana', 0), ('a3', 1, 'Borrado.pdf', 'pdf', 1, 't', 'Carlos', 1), ('a4', 1, 'X.pdf', 'pdf', 1, 't', 'Alguien que no existe', 0);
      INSERT INTO doc_versiones VALUES ('a1', 1, 'Acta.pdf', 9, 'h', 't', 'Carlos', ''), ('a2', 1, 'De Ana.pdf', 9, 'h2', 't', 'Ana', ''), ('a3', 1, 'Borrado.pdf', 9, 'h3', 't', 'Carlos', ''), ('a4', 1, 'X.pdf', 9, 'h4', 't', 'x', '');
    """)
    db.commit(); db.close()
    almacen.abrir()
    carlos, ana2 = {'id': 1, 'nombre': 'Carlos', 'admin': True}, {'id': 2, 'nombre': 'Ana', 'admin': False}
    lm, la = archivos.listar(carlos), archivos.listar(ana2)
    ok([c['nombre'] for c in lm['carpetas']] == ['Actas', 'Vacía'] and [c['nombre'] for c in la['carpetas']] == ['Actas'], 'formato anterior: cada categoría pasa a ser carpeta de quien subió sus documentos')
    ok(sorted(a['nombre'] for a in archivos.listar(carlos, lm['carpetas'][0]['id'])['archivos']) == ['Acta.pdf', 'X.pdf'], 'formato anterior: lo de alguien que ya no existe queda del desarrollador')
    ok([a['nombre'] for a in archivos.listar(ana2, la['carpetas'][0]['id'])['archivos']] == ['De Ana.pdf'], 'formato anterior: lo de Ana queda en su propia carpeta')
    ok([p['nombre'] for p in archivos.papelera(carlos)] == ['Borrado.pdf'], 'formato anterior: lo que estaba en la papelera sigue ahí')
    ok(list((Path(tmp) / 'respaldos').glob('red-antes-de-documentos-por-persona-*.db')), 'formato anterior: antes de cambiar se guardó una copia de la base')
    ok(archivos.actividad(carlos, {})['filas'][0]['accion'] == 'MIGRACION', 'formato anterior: el cambio queda en la bitácora')
    almacen.DB.close(); almacen.abrir()
    ok(len(archivos.listar(carlos)['carpetas']) == 2, 'formato anterior: al volver a abrir no se repite el cambio')
finally:
    almacen.DB.close()
    shutil.rmtree(tmp, ignore_errors=True)
print('\n%d falla(s).' % fallas if fallas else '\nTodo bien.')
sys.exit(1 if fallas else 0)
