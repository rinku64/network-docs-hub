"""Pruebas del servidor para el modo campo: el «trabajador» sin conexión (sw.js) y la comprobación de contraseña al preparar una laptop."""
import json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error, http.cookiejar, shutil
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='redtest-')
env = dict(os.environ, RED_DATOS=tmp)
proc = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', '8793'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
time.sleep(1.2)
B = 'http://127.0.0.1:8793'
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1
class Cli:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar()
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def req(s, met, ruta, cuerpo=None, crudo=False):
        h = {'Content-Type': 'application/json'}
        if met == 'POST': h['X-Red'] = '1'
        r = urllib.request.Request(B + ruta, data=json.dumps(cuerpo).encode() if cuerpo is not None else (b'{}' if met == 'POST' else None), headers=h, method=met)
        try:
            with s.op.open(r) as x:
                cuerpo = x.read()
                return x.status, (cuerpo if crudo else json.loads(cuerpo or b'{}')), x.headers
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read() or b'{}'), e.headers
            except Exception: return e.code, {}, e.headers
try:
    dev = Cli()
    dev.req('POST', '/api/configurar', {'usuario': 'sora', 'nombre': 'Prueba Admin', 'clave': 'Una-clave-larga-93'})

    # --- el trabajador sin conexión ---
    c, cuerpo, cab = Cli().req('GET', '/sw.js', crudo=True)
    texto = cuerpo.decode()
    ok(c == 200 and cab['Content-Type'].startswith('text/javascript'), 'sw.js se sirve como JavaScript (sin necesidad de sesión: el navegador lo pide solo)')
    ok(cab['Service-Worker-Allowed'] == '/' and cab['Cache-Control'] == 'no-cache', 'sw.js puede controlar toda la página y no se queda viejo en el navegador')
    ver = re.search(r"const VERSION = '([0-9a-f]{16})'", texto)
    lista = json.loads(re.search(r'const ARCHIVOS = (\[.*?\]);', texto, re.S).group(1))
    ok(bool(ver) and '/*' not in texto.split('self.addEventListener')[0].replace('/* sw.js', ''), 'lleva su versión y la lista ya armada (sin marcas sin reemplazar)')
    ok('/' in lista and '/index.html' in lista and '/css/app.css' in lista and '/js/campo.js' in lista and '/js/plataforma.js' in lista, 'la lista incluye la página, el diseño y los módulos')
    ok('/sw.js' not in lista and not any('/_' in x for x in lista), 'la lista no incluye al propio sw.js ni archivos de plantilla')
    ok(all(not x.startswith('/api') for x in lista), 'nunca se guardan respuestas del servidor (/api) en la copia de la página')
    c2, cuerpo2, _ = Cli().req('GET', '/sw.js', crudo=True)
    ok(cuerpo2 == cuerpo, 'sin cambios en los archivos, la versión es la misma (no se vuelve a descargar todo)')
    ruta_nueva = Path(RAIZ) / 'web' / 'css' / 'prueba-campo.tmp.css'
    try:
        ruta_nueva.write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
        c3, cuerpo3, _ = Cli().req('GET', '/sw.js', crudo=True)
        ok(re.search(r"VERSION = '([0-9a-f]{16})'", cuerpo3.decode()).group(1) != ver.group(1) and '/css/prueba-campo.tmp.css' in cuerpo3.decode(), 'si cambia un archivo, cambia la versión y las laptops se actualizan al volver a la red')
    finally:
        ruta_nueva.unlink(missing_ok=True)

    # --- comprobar la contraseña (preparar la laptop) ---
    ok(Cli().req('POST', '/api/verificar-clave', {'clave': 'x'})[0] == 401, 'sin sesión no se puede comprobar contraseñas')
    c, r, _ = dev.req('POST', '/api/verificar-clave', {'clave': 'Una-clave-larga-93', 'motivo': 'preparar'})
    ok(c == 200 and r.get('ok') is True, 'la contraseña correcta se acepta')
    c, r, _ = dev.req('POST', '/api/verificar-clave', {'clave': 'otra-clave-equivocada'})
    ok(c == 401, 'una contraseña equivocada se rechaza')
    for _ in range(12):
        c, _, _ = dev.req('POST', '/api/verificar-clave', {'clave': 'sigue-equivocada'})
    ok(c == 429, 'tras varios intentos fallidos se bloquea un rato (no sirve para adivinar contraseñas)')
    c, r, _ = dev.req('POST', '/api/login', {'usuario': 'sora', 'clave': 'Una-clave-larga-93'})
    ok(c == 429, 'el bloqueo también protege el inicio de sesión')
finally:
    proc.terminate(); proc.wait(5)
    shutil.rmtree(tmp, ignore_errors=True)
print('FALLAS: %d' % fallas)
sys.exit(1 if fallas else 0)
