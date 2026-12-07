"""Pruebas de la página Documentos en el servidor: cada cuenta con su espacio, compartir, desarrollador como SuperAdmin, versiones,
papelera, vista previa, bitácora con PDF, cabeceras de seguridad y respaldo."""
import base64, json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, http.cookiejar, shutil
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='redtest-docs-')
env = dict(os.environ, RED_DATOS=tmp)
proc = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', '8796'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
time.sleep(1.2)
B = 'http://127.0.0.1:8796'
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1
class Cli:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar()
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def crudo(s, met, ruta, cuerpo=None, hdr=None):
        h = {'Content-Type': 'application/json'}
        if met == 'POST': h['X-Red'] = '1'
        h.update(hdr or {})
        r = urllib.request.Request(B + ruta, data=json.dumps(cuerpo).encode() if cuerpo is not None else (b'{}' if met == 'POST' else None), headers=h, method=met)
        try:
            with s.op.open(r) as x: return x.status, x.headers, x.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()
    def req(s, met, ruta, cuerpo=None, hdr=None):
        c, _, b = s.crudo(met, ruta, cuerpo, hdr)
        try: return c, json.loads(b or b'{}')
        except ValueError: return c, {}
b64 = lambda b: base64.b64encode(b).decode()
PDF1, PDF2 = b'%PDF-1.4 acta de entrega uno', b'%PDF-1.4 acta de entrega dos (firmada)'
PNG = b'\x89PNG\r\n\x1a\n' + b'\x00' * 40
def subir(cli, carpeta, nombre, contenido, nota=''):
    return cli.req('POST', '/api/documentos', {'carpetaId': carpeta, 'nombre': nombre, 'contenido': b64(contenido), 'nota': nota})
try:
    a = Cli()
    ok(a.req('GET', '/api/documentos')[0] == 401, 'sin sesión no se ve nada')
    a.req('POST', '/api/configurar', {'usuario': 'prueba.admin', 'nombre': 'Prueba Admin', 'clave': 'Una-clave-larga-93'})
    def cuenta(usuario, nombre, rol, clave):
        cod = a.req('POST', '/api/usuarios', {'usuario': usuario, 'nombre': nombre, 'rol': rol})[1]['codigo']
        c = Cli(); c.req('POST', '/api/login', {'usuario': usuario, 'clave': cod}); c.req('POST', '/api/cambiar-clave', {'actual': cod, 'nueva': clave})
        return c
    t = cuenta('tec1', 'Técnico Uno', 'tecnico', 'Mi-clave-propia-77')
    j = cuenta('jefe', 'Jefe Área', 'lector', 'Otra-clave-segura-55')
    ids = {u['usuario']: u['id'] for u in a.req('GET', '/api/usuarios')[1]['usuarios']}

    # cada cuenta tiene su espacio (como en la página original), también el jefe
    c, r = t.req('POST', '/api/documentos/carpetas', {'nombre': 'Actas'})
    ok(c == 200 and r['nombre'] == 'Actas', 'el usuario crea su carpeta')
    actas = r['id']
    ok(j.req('POST', '/api/documentos/carpetas', {'nombre': 'Del jefe'})[0] == 200, 'el jefe también tiene su espacio y crea carpetas')
    ok(t.req('POST', '/api/documentos/carpetas', {'nombre': 'actas'})[0] == 409, 'carpeta repetida en el mismo lugar → aviso')
    ok(t.req('POST', '/api/documentos/carpetas', {'nombre': 'Sin cabecera'}, hdr={'X-Red': ''})[0] == 403, 'envío sin la cabecera de la plataforma → rechazado')
    ok(j.req('POST', '/api/documentos/carpetas', {'nombre': 'Intrusa', 'padreId': actas})[0] == 404, 'nadie crea carpetas dentro de las de otro')
    sub = t.req('POST', '/api/documentos/carpetas', {'nombre': '2026', 'padreId': actas})[1]['id']

    # subir
    c, d = subir(t, actas, 'Acta de entrega «Norte».pdf', PDF1, 'primera')
    ok(c == 200 and d['version'] == 1 and d['dueno'] == 'Técnico Uno' and d['permiso'] == 'dueno', 'el usuario sube un PDF a su carpeta (tildes y comillas en el nombre)')
    aid = d['id']
    ok(subir(j, actas, 'intruso.pdf', PDF2)[0] == 404, 'nadie sube a la carpeta de otra persona')
    ok(subir(t, actas, 'copia.pdf', PDF1)[0] == 409, 'el mismo archivo en la misma carpeta → aviso, no se repite')
    ok(subir(t, actas, 'virus.pdf', b'MZ\x90\x00 programa')[0] == 400, 'un programa renombrado a .pdf → rechazado')
    ok(subir(t, actas, 'pagina.html', b'<script>alert(1)</script>')[0] == 400, 'un .html → rechazado (tipo no permitido)')
    ok(t.req('POST', '/api/documentos', {'carpetaId': actas, 'nombre': 'x.pdf', 'contenido': '%%no-es-base64%%'})[0] == 400, 'contenido dañado → aviso claro')
    ok(t.req('POST', '/api/documentos', {'carpetaId': 'abc', 'nombre': 'x.pdf', 'contenido': b64(PDF2)})[0] == 400, 'carpeta inválida → 400')
    c, d2 = subir(t, None, '../../red.db.png', PNG)
    ok(c == 200 and d2['nombre'] == 'red.db.png' and d2['carpetaId'] is None, 'un nombre con «../» se limpia; sin carpeta va a la raíz')
    pid = d2['id']
    tid = subir(t, sub, 'notas.txt', 'Configuración del SW-01\nVLAN 117'.encode())[1]['id']
    grande = t.crudo('POST', '/api/documentos', {'carpetaId': actas, 'nombre': 'grande.pdf', 'contenido': b64(b'%PDF-' + b'0' * (20 * 1024 * 1024 + 10))})[0]
    ok(grande == 413, 'archivo de más de 20 MB → rechazado')

    # listar, buscar, resumen
    c, l = t.req('GET', '/api/documentos')
    ok(c == 200 and [x['nombre'] for x in l['carpetas']] == ['Actas'] and [x['nombre'] for x in l['archivos']] == ['red.db.png'], 'el usuario ve su raíz')
    ok(l['resumen']['archivos'] == 3 and l['resumen']['carpetas'] == 2 and l['max'] == 20 * 1024 * 1024 and 'zip' in l['tipos'] and 'html' not in l['tipos'], 'resumen, tamaño máximo y tipos aceptados')
    l = t.req('GET', '/api/documentos?carpeta=%d' % actas)[1]
    ok(l['carpeta']['nombre'] == 'Actas' and [x['nombre'] for x in l['carpetas']] == ['2026'] and l['carpetas'][0]['documentos'] == 1, 'dentro de una carpeta: subcarpetas con cuántos documentos tienen')
    ok(j.req('GET', '/api/documentos?carpeta=%d' % actas)[0] == 404 and j.req('GET', '/api/documentos')[1]['archivos'] == [], 'el jefe no ve lo del usuario si no se lo comparten')
    ok(a.req('GET', '/api/documentos?carpeta=%d' % actas)[0] == 200 and {x['dueno'] for x in a.req('GET', '/api/documentos?todos=1')[1]['carpetas']} == {'Técnico Uno', 'Jefe Área'}, 'el desarrollador (SuperAdmin) ve lo de todos con su dueño')
    ok(t.req('GET', '/api/documentos?todos=1')[1]['carpetas'] == [x for x in t.req('GET', '/api/documentos')[1]['carpetas']], '«todos» no le sirve a quien no es desarrollador')
    ok([x['nombre'] for x in t.req('GET', '/api/documentos?q=NORTE')[1]['buscar']['archivos']] == ['Acta de entrega «Norte».pdf'], 'buscar sin importar mayúsculas')
    ok(t.req('GET', '/api/documentos?q=norte&tipo=excel')[1]['buscar']['archivos'] == [] and t.req('GET', '/api/documentos?q=norte&tipo=pdf&carpeta=%d' % actas)[0] == 200, 'buscar con filtros por la dirección (tipo y carpeta)')
    ok(j.req('GET', '/api/documentos?q=x&carpeta=%d' % actas)[0] == 404, 'buscar en la carpeta de otro: «no existe»')
    ok(t.req('GET', '/api/documentos?carpeta=xyz')[0] == 400, 'carpeta inválida en la dirección → 400')

    # ver, descargar, vista previa
    ok(j.req('GET', '/api/documentos/' + aid)[0] == 404 and j.req('GET', '/api/documentos/%s/descargar' % aid)[0] == 404, 'sin compartir, el jefe no abre ni descarga')
    c, h, b = t.crudo('GET', '/api/documentos/%s/descargar' % aid)
    ok(c == 200 and b == PDF1, 'el dueño descarga el documento intacto')
    ok(h['Content-Disposition'].startswith('attachment') and "filename*=UTF-8''Acta%20de%20entrega" in h['Content-Disposition'], 'la descarga va como archivo y con su nombre (tildes incluidas)')
    ok(h['Content-Type'] == 'application/octet-stream' and h['X-Content-Type-Options'] == 'nosniff' and h['Cache-Control'] == 'no-store', 'la descarga no se puede «abrir» ni queda en caché')
    ok(len(h.get_all('X-Content-Type-Options')) == 1 and h['X-Frame-Options'] == 'DENY', 'la descarga conserva las protecciones (sin cabeceras repetidas)')
    for x in (aid, pid, tid):
        c, h, b = t.crudo('GET', '/api/documentos/%s/vista' % x)
        ok(c == 200 and h['Content-Type'] == 'application/octet-stream' and h.get_all('Content-Security-Policy') == ["default-src 'none'; sandbox"] and h['X-Frame-Options'] == 'DENY',
           'vista previa: los bytes van como datos encerrados; la página los dibuja (%s)' % x[:6])
    ok(t.req('GET', '/api/documentos/%s/vista?version=abc' % aid)[0] == 400 and t.req('GET', '/api/documentos/%s/vista?version=7' % aid)[0] == 404, 'versión inválida → 400; que no existe → 404')
    ok(t.req('GET', '/api/documentos/..%2F..%2Fred.db')[0] == 404 and t.req('GET', '/api/documentos/' + 'z' * 32)[0] == 404 and t.req('GET', '/api/documentos/' + 'a' * 32)[0] == 404, 'direcciones raras o inventadas → 404')

    # compartir
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'compartir', 'usuarioId': ids['jefe'], 'permiso': 'ver'})[0] == 200, 'el usuario comparte con el jefe (solo ver)')
    c, r = j.req('GET', '/api/documentos/compartidos')
    ok(c == 200 and [x['nombre'] for x in r['archivos']] == ['Acta de entrega «Norte».pdf'] and r['archivos'][0]['permiso'] == 'ver' and r['archivos'][0]['dueno'] == 'Técnico Uno', '«Compartidos conmigo» del jefe')
    d = j.req('GET', '/api/documentos/' + aid)[1]
    ok(d['permiso'] == 'ver' and d['compartido'] == [] and d['migas'] == [], 'el jefe lo abre, sin ver con quién más está ni las carpetas del dueño')
    ok(j.crudo('GET', '/api/documentos/%s/descargar' % aid)[2] == PDF1, 'con «ver» descarga')
    ok(j.req('POST', '/api/documentos/' + aid, {'accion': 'renombrar', 'nombre': 'x.pdf'})[0] == 403, 'con «ver» no renombra')
    ok(j.req('POST', '/api/documentos/' + aid, {'accion': 'compartir', 'usuarioId': ids['prueba.admin'], 'permiso': 'ver'})[0] == 403, 'solo el dueño comparte')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'compartir', 'usuarioId': ids['jefe'], 'permiso': 'editar'})[0] == 200, 'cambiar el permiso a «puede editar»')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'compartir', 'usuarioId': 'x'})[0] == 400 and t.req('POST', '/api/documentos/' + aid, {'accion': 'compartir', 'usuarioId': ids['jefe'], 'permiso': 'dueño'})[0] == 400, 'compartir con datos inválidos → aviso')
    ok([p['nombre'] for p in t.req('GET', '/api/documentos/personas')[1]['personas']] == ['Jefe Área', 'Prueba Admin'], 'con quién se puede compartir: las demás cuentas activas')

    # versiones (también quien puede editar) y conflictos
    ok(j.req('POST', '/api/documentos/' + aid, {'accion': 'reemplazar', 'version': 1, 'nombre': 'acta-firmada.pdf', 'contenido': b64(PDF2)})[0] == 200, 'con «editar» el jefe sube la versión 2')
    d = t.req('GET', '/api/documentos/' + aid)[1]
    ok(d['version'] == 2 and d['nombre'] == 'Acta de entrega «Norte».pdf' and d['versiones'][0]['nombre'] == 'acta-firmada.pdf' and d['versiones'][0]['por'] == 'Jefe Área', 'el documento conserva su nombre; la versión dice quién la subió')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'reemplazar', 'version': 1, 'nombre': 'otra.pdf', 'contenido': b64(b'%PDF-1.4 tres')})[0] == 409, 'si otra persona ya subió una versión → aviso (no se pisa)')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'reemplazar', 'nombre': 'otra.pdf', 'contenido': b64(b'%PDF-1.4 tres')})[0] == 400, 'sin la versión que se tenía en pantalla → aviso')
    ok(t.crudo('GET', '/api/documentos/%s/descargar?version=1' % aid)[2] == PDF1, 'la versión 1 se sigue pudiendo descargar')
    ok(t.req('POST', '/api/documentos/' + tid, {'accion': 'texto', 'version': 1, 'texto': 'Configuración del SW-01\nVLAN 117 y 118', 'nota': 'agregada la 118'})[1].get('version') == 2, 'editar el texto en la página → versión 2')
    ok(t.crudo('GET', '/api/documentos/%s/descargar' % tid)[2].decode() == 'Configuración del SW-01\nVLAN 117 y 118', 'el texto editado queda guardado tal cual')

    # renombrar y mover
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'renombrar', 'nombre': 'Acta Norte 2026.pdf'})[0] == 200 and t.req('POST', '/api/documentos/' + aid, {'accion': 'renombrar', 'nombre': 'Acta.exe'})[0] == 400, 'renombrar, sin cambiar la extensión')
    ok(j.req('POST', '/api/documentos/' + aid, {'accion': 'mover', 'carpetaId': None})[0] == 403, 'mover es solo del dueño')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'mover', 'carpetaId': sub})[1]['carpetaId'] == sub, 'el dueño mueve a otra carpeta')
    ok(t.req('POST', '/api/documentos/carpetas/%d' % sub, {'accion': 'mover', 'destinoId': sub})[0] == 400, 'una carpeta no se mueve dentro de sí misma')
    ok(t.req('POST', '/api/documentos/carpetas/%d' % sub, {'accion': 'renombrar', 'nombre': 'Año 2026'})[0] == 200, 'renombrar carpeta')
    ok([c['ruta'] for c in t.req('GET', '/api/documentos/carpetas')[1]['carpetas']] == ['Actas', 'Actas › Año 2026'], 'la lista de carpetas para «Mover a…» con su camino')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'inventada'})[0] == 400 and t.req('POST', '/api/documentos/carpetas/%d' % sub, {'accion': 'x'})[0] == 400, 'acción desconocida → 400')

    # papelera
    ok(j.req('POST', '/api/documentos/' + aid, {'accion': 'quitar'})[0] == 403, 'quien solo tiene compartido no lo envía a la papelera')
    ok(t.req('POST', '/api/documentos/carpetas/%d' % actas, {'accion': 'quitar'})[0] == 200, 'el dueño envía la carpeta (con todo) a la papelera')
    ok(j.req('GET', '/api/documentos/' + aid)[0] == 404 and j.req('GET', '/api/documentos/compartidos')[1]['archivos'] == [], 'mientras está en la papelera, a quien se le compartió ya no lo ve')
    p = t.req('GET', '/api/documentos/papelera')[1]['lotes']
    ok(len(p) == 1 and p[0]['tipo'] == 'carpeta' and p[0]['documentos'] == 2, 'la papelera muestra la carpeta con sus 2 documentos')
    ok(j.req('GET', '/api/documentos/papelera')[1]['lotes'] == [] and len(a.req('GET', '/api/documentos/papelera')[1]['lotes']) == 1, 'cada quien su papelera; el desarrollador ve la de todos')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'renombrar', 'nombre': 'x.pdf'})[0] == 404, 'lo de la papelera no se cambia sin restaurarlo')
    ok(j.req('POST', '/api/documentos/papelera/%d' % p[0]['lote'], {'accion': 'restaurar'})[0] == 404, 'nadie restaura lo de otra persona')
    ok(t.req('POST', '/api/documentos/papelera/%d' % p[0]['lote'], {'accion': 'restaurar'})[0] == 200, 'el dueño restaura la carpeta entera')
    ok(j.req('GET', '/api/documentos/' + aid)[1]['permiso'] == 'editar', 'al restaurar, lo compartido vuelve como estaba')
    ok(t.req('POST', '/api/documentos/' + aid, {'accion': 'dejar-de-compartir', 'usuarioId': ids['jefe']})[0] == 200 and j.req('GET', '/api/documentos/' + aid)[0] == 404, 'dejar de compartir')
    ok(a.req('POST', '/api/documentos/' + pid, {'accion': 'quitar'})[0] == 200, 'el desarrollador puede enviar a la papelera lo de cualquiera')

    # bitácora del módulo
    r = t.req('GET', '/api/documentos/actividad')[1]
    acc = [f['accion'] for f in r['filas']]
    ok(all(k in acc for k in ('ARCHIVO_SUBIDO', 'ARCHIVO_DESCARGADO', 'COMPARTIDO', 'COMPARTIDO_QUITADO', 'CARPETA_CREADA', 'CARPETA_ELIMINADA', 'RESTAURADO', 'TEXTO_EDITADO', 'ARCHIVO_MOVIDO', 'ARCHIVO_RENOMBRADO')), 'la bitácora anota cada acción del usuario')
    ok(all(f['usuario'] == 'Técnico Uno' for f in r['filas']) and 'usuarios' not in r, 'el usuario solo ve su actividad (y no la lista de personas)')
    ra = a.req('GET', '/api/documentos/actividad?u=%d' % ids['jefe'])[1]
    ok(ra['total'] >= 3 and all(f['usuario'] == 'Jefe Área' for f in ra['filas']) and len(ra['usuarios']) == 3, 'el desarrollador ve todo y filtra por persona')
    ok('NUEVA_VERSION' in [f['accion'] for f in ra['filas']] and 'ARCHIVO_VISTO' not in [f['accion'] for f in ra['filas']], 'abrir solo se anota cuando la página lo pide (no al repintar)')
    t.req('GET', '/api/documentos/%s?abrir=1' % tid); t.req('GET', '/api/documentos/%s?abrir=1' % tid)
    ok([f['accion'] for f in t.req('GET', '/api/documentos/actividad?a=ARCHIVO_VISTO')[1]['filas']] == ['ARCHIVO_VISTO'], 'abrir el mismo documento seguido cuenta una sola vez')
    ok(t.req('GET', '/api/documentos/actividad?p=x')[0] == 400, 'página inválida → 400')
    c, h, b = a.crudo('GET', '/api/documentos/actividad/pdf?a=ARCHIVO_SUBIDO')
    ok(c == 200 and h['Content-Type'] == 'application/pdf' and b.startswith(b'%PDF-1.4') and b.rstrip().endswith(b'%%EOF') and 'attachment' in h['Content-Disposition'], 'exportar la bitácora a PDF')
    ok(b'Bit\xe1cora del Gestor de documentos' in b and b'Plataforma de Redes' in b and b'Acci\xf3n: Archivo subido' in b and b'red.db.png' in b, 'el PDF trae título, filtro y datos (con tildes)')
    c, h, b2 = t.crudo('GET', '/api/documentos/actividad/pdf?todo=1')
    ok(c == 200 and b'solo tu actividad' in b2 and b'Prueba Admin' not in b2 and b'Nueva versi' not in b2, 'el PDF del usuario solo trae lo suyo (no la versión que subió el jefe ni lo del desarrollador)')
    ok('BITACORA_EXPORTADA' in [f['accion'] for f in a.req('GET', '/api/documentos/actividad')[1]['filas']], 'exportar también queda anotado')
    sec = [e['accion'] for e in a.req('GET', '/api/usuarios')[1]['eventos']]
    ok(not any(x.startswith('documento') for x in sec), 'la bitácora de seguridad no se llena con lo de Documentos')

    # respaldo de la carpeta de documentos
    r = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'respaldar'], env=env, capture_output=True, text=True, timeout=60)
    copias = sorted(p.relative_to(Path(tmp) / 'respaldos' / 'documentos').as_posix() for p in (Path(tmp) / 'respaldos' / 'documentos').glob('*/*.bin'))
    origen = sorted(p.relative_to(Path(tmp) / 'documentos').as_posix() for p in (Path(tmp) / 'documentos').glob('*/*.bin'))
    ok(r.returncode == 0 and copias == origen and len(origen) == 5, '«respaldar» copia todos los archivos de documentos (%d)' % len(copias))
    ok(all((Path(tmp) / 'respaldos' / 'documentos' / p).read_bytes() == (Path(tmp) / 'documentos' / p).read_bytes() for p in copias), 'las copias del respaldo son idénticas')
    r2 = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'respaldar'], env=env, capture_output=True, text=True, timeout=60)
    ok('copiados al respaldo: 0' in r2.stdout, 'el segundo respaldo no vuelve a copiar lo que ya está')
    # el modo sin conexión no descarga las librerías de vista previa
    sw = a.crudo('GET', '/sw.js')[2].decode()
    ok('/lib/xlsx.full.min.js' in sw and '/lib/pdfjs/' not in sw and '/lib/mammoth/' not in sw, 'la copia sin conexión no carga las librerías de vista previa (Documentos necesita el servidor)')
    ok(a.crudo('GET', '/lib/pdfjs/pdf.min.mjs')[1]['Content-Type'].startswith('text/javascript'), 'pdf.js se sirve como JavaScript (para cargarlo como módulo)')
finally:
    proc.terminate(); proc.wait()
    err = proc.stderr.read().decode()
    if 'Traceback' in err: print('FALLA el servidor mostró un error:\n' + err[-1500:]); fallas += 1
    shutil.rmtree(tmp, ignore_errors=True)
print('\n%d fallas' % fallas)
sys.exit(1 if fallas else 0)
