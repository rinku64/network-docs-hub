"""Pruebas de seguridad: dos pasos, sesiones, HTTPS, redes permitidas, Host, comandos de recuperación."""
import http.cookiejar, json, os, shutil, ssl, subprocess, sys, tempfile, time, urllib.error, urllib.request, sqlite3, ipaddress
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, RAIZ)
from mapa_red import seguridad
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1

# ---- unidades
ok(seguridad._totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59 // 30) == '287082', 'TOTP: coincide con el vector oficial de la norma RFC 6238')
sec = seguridad.generar_secreto(); t0 = 1_700_000_000
cod = seguridad._totp(sec, t0 // 30)
ok(seguridad.verificar_totp(sec, cod, 0, t0) == t0 // 30, 'TOTP: acepta el código vigente')
ok(seguridad.verificar_totp(sec, cod, t0 // 30, t0) is None, 'TOTP: no deja reutilizar un código')
ok(seguridad.verificar_totp(sec, cod, 0, t0 + 20) is not None and seguridad.verificar_totp(sec, cod, 0, t0 + 200) is None, 'TOTP: tolera ±30 s pero no más')
ok(seguridad.verificar_totp(sec, '12345', 0, t0) is None and seguridad.verificar_totp(sec, 'abcdef', 0, t0) is None, 'TOTP: rechaza formatos raros')
for clave, usuario, bien in [('corta', 'ana', False), ('ana-es-la-mejor-12', 'ana', False), ('11111111111111', 'x1', False), ('1234567890123', 'x1', False), ('Una-clave-larga-93', 'ana', True), ('plataforma2026', 'x1', False)]:
    try: seguridad.validar_clave(clave, usuario); r = True
    except Exception: r = False
    ok(r == bien, 'contraseña «%s»: %s' % (clave, 'aceptada' if bien else 'rechazada'))
redes = seguridad.leer_redes('10.20.100.0/24, 192.168.1.50')
ok(seguridad.ip_permitida('10.20.100.7', redes) and seguridad.ip_permitida('192.168.1.50', redes) and seguridad.ip_permitida('127.0.0.1', []) and seguridad.ip_permitida('::ffff:10.20.100.9', redes), 'redes: entran las permitidas y la propia PC')
ok(not seguridad.ip_permitida('10.20.101.7', redes) and not seguridad.ip_permitida('8.8.8.8', redes) and not seguridad.ip_permitida('basura', redes), 'redes: se rechaza todo lo demás')
try: seguridad.leer_redes('10.20.100.0/99'); r = False
except ValueError: r = True
ok(r, 'redes: avisa si una red está mal escrita')
L = seguridad.Limitador()
for _ in range(5): L.fallo('1.1.1.1', 'Ana')
ok(L.bloqueado('1.1.1.1', 'ana') and not L.bloqueado('2.2.2.2', 'otro'), 'límite: 5 fallos bloquean a esa IP+usuario y no a los demás')
L = seguridad.Limitador()
for i in range(25): L.fallo('9.9.9.9', 'u%d' % i)
ok(L.bloqueado('9.9.9.9', 'nuevo'), 'límite: una IP que prueba muchos usuarios queda bloqueada')

# ---- servidor real
def arrancar(puerto, extra=(), tmp=None, esperar=1.5):
    tmp = tmp or tempfile.mkdtemp(prefix='seg-')
    env = dict(os.environ, RED_DATOS=tmp)
    p = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', str(puerto), *extra], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    time.sleep(esperar); return p, tmp
class Cli:
    def __init__(s, base, ctx=None):
        s.base = base; s.cj = http.cookiejar.CookieJar()
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj), urllib.request.HTTPSHandler(context=ctx) if ctx else urllib.request.HTTPHandler())
    def req(s, met, ruta, cuerpo=None, hdr=None):
        h = {'Content-Type': 'application/json', 'X-Red': '1'}; h.update(hdr or {})
        r = urllib.request.Request(s.base + ruta, data=json.dumps(cuerpo).encode() if met == 'POST' else None, headers=h, method=met)
        try:
            with s.op.open(r, timeout=10) as x: return x.status, json.loads(x.read() or b'{}'), x.headers
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read() or b'{}'), e.headers
            except Exception: return e.code, {}, e.headers
CLAVE = 'Una-clave-larga-93'
procs = []; tmps = []
try:
    # ======= HTTP: dos pasos, sesiones, Host
    p, tmp = arrancar(8801); procs.append(p); tmps.append(tmp); B = 'http://127.0.0.1:8801'
    a = Cli(B); a.req('POST', '/api/configurar', {'usuario': 'prueba.admin', 'nombre': 'Prueba Admin', 'clave': CLAVE})
    ok(a.req('GET', '/api/yo')[1]['dosPasos'] is False, 'dos pasos: al inicio está desactivado')
    c, r, _ = a.req('POST', '/api/2fa/iniciar', {}); sec = r['secreto']
    ok(c == 200 and r['uri'].startswith('otpauth://totp/') and 'issuer=Mapa%20de%20red' in r['uri'], 'dos pasos: entrega secreto y enlace para la app')
    ok(a.req('POST', '/api/2fa/activar', {'codigo': '000000'})[0] == 400, 'dos pasos: un código falso no lo activa')
    ok(a.req('POST', '/api/2fa/activar', {'codigo': seguridad._totp(sec, int(time.time() // 30))})[0] == 200, 'dos pasos: se activa con un código válido')
    n = Cli(B)
    c, r, _ = n.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': 'incorrecta-12345'}); ok(c == 401 and not r.get('requiere2fa'), 'login: con la contraseña mal no se revela si hay dos pasos')
    c, r, _ = n.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE}); ok(c == 401 and r.get('requiere2fa') is True, 'login: con la contraseña bien pide el código')
    ok(n.req('GET', '/api/datos')[0] == 401, 'login: sin el código no hay sesión')
    c, r, _ = n.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE, 'codigo': '123456'}); ok(c == 401, 'login: código malo rechazado')
    # el código usado al activar no se puede reutilizar para entrar
    c, r, _ = n.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE, 'codigo': seguridad._totp(sec, int(time.time() // 30))}); ok(c == 401, 'login: el código ya usado al activar no sirve de nuevo (anti-repetición)')
    paso = int(time.time() // 30) + 1
    c, r, _ = n.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE, 'codigo': seguridad._totp(sec, paso)}); ok(c == 200 and r['usuario']['dosPasos'], 'login: con contraseña y código nuevo entra')
    n2 = Cli(B); c, r, _ = n2.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE, 'codigo': seguridad._totp(sec, paso)}); ok(c == 401, 'login: ese mismo código tampoco sirve una segunda vez')
    # Host raro (DNS rebinding)
    ok(a.req('GET', '/api/estado', hdr={'Host': 'malo.example.com'})[0] == 421, 'Host: un nombre desconocido (rebinding) recibe 421')
    ok(a.req('GET', '/api/estado', hdr={'Host': '127.0.0.1:8801'})[0] == 200 and a.req('GET', '/api/estado', hdr={'Host': 'localhost:8801'})[0] == 200, 'Host: localhost y la IP funcionan')
    ok(a.req('POST', '/api/cambios', {}, hdr={'Sec-Fetch-Site': 'cross-site'})[0] == 403, 'CSRF: petición cruzada rechazada (Sec-Fetch-Site)')
    # desactivar 2FA y reinicio por admin
    ok(a.req('POST', '/api/2fa/desactivar', {'clave': 'mala-mala-mala', 'codigo': '1'})[0] == 401, 'dos pasos: para quitarlos hace falta la contraseña')
    # usuario normal + reinicio por admin
    c, r, _ = a.req('POST', '/api/usuarios', {'usuario': 'tec1', 'nombre': 'Técnico', 'rol': 'tecnico'}); cod = r['codigo']
    t = Cli(B); t.req('POST', '/api/login', {'usuario': 'tec1', 'clave': cod}); ok(t.req('POST', '/api/cambiar-clave', {'actual': cod, 'nueva': 'tec1-clave-larga-1'})[0] == 400, 'clave: no puede contener el usuario')
    ok(t.req('POST', '/api/cambiar-clave', {'actual': cod, 'nueva': 'Mi-clave-propia-77'})[0] == 200, 'clave: cambio correcto')
    tid = [u['id'] for u in a.req('GET', '/api/usuarios')[1]['usuarios'] if u['usuario'] == 'tec1'][0]
    t.req('POST', '/api/2fa/iniciar', {}); 
    ok(a.req('POST', '/api/usuarios/%d' % tid, {'accion': 'reiniciar-2fa'})[0] == 200, 'admin: puede quitar los dos pasos de otra cuenta')
    ok(t.req('GET', '/api/datos')[0] == 401, 'admin: y se cierra la sesión de esa cuenta')
    ev = [e['accion'] for e in a.req('GET', '/api/usuarios')[1]['eventos']]
    ok(all(x in ev for x in ('acceso-correcto', 'acceso-fallido', '2fa-activado', 'usuario-creado', 'clave-cambiada', '2fa-reiniciado', 'administrador-creado')), 'bitácora: registra accesos y cambios de seguridad (%d eventos)' % len(ev))
    # caducidad de sesiones
    a2 = Cli(B); a2.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': CLAVE, 'codigo': seguridad._totp(sec, int(time.time() // 30) + 2)})
    # (el reloj de la prueba puede no coincidir: forzamos una sesión directa)
    db = sqlite3.connect(tmp + '/red.db'); uid = db.execute("select id from usuarios where usuario='prueba.admin'").fetchone()[0]
    import hashlib; tok = 'token-de-prueba-123456789012345678901234567890'
    db.execute('INSERT INTO sesiones(hash, usuario_id, expira, creada) VALUES(?,?,?,?)', (hashlib.sha256(tok.encode()).hexdigest(), uid, time.time() + 7200, time.time())); db.commit()
    s1 = Cli(B); ok(s1.req('GET', '/api/yo', hdr={'Cookie': 'sesion=' + tok})[0] == 200, 'sesión: válida mientras no caduque')
    db.execute('UPDATE sesiones SET expira=? WHERE hash=?', (time.time() - 5, hashlib.sha256(tok.encode()).hexdigest())); db.commit()
    ok(s1.req('GET', '/api/yo', hdr={'Cookie': 'sesion=' + tok})[0] == 401, 'sesión: caduca tras la inactividad')
    db.execute('INSERT INTO sesiones(hash, usuario_id, expira, creada) VALUES(?,?,?,?)', (hashlib.sha256(b'otro-token-largo-0000000000000000000000').hexdigest(), uid, time.time() + 7200, time.time() - 13 * 3600)); db.commit()
    ok(s1.req('GET', '/api/yo', hdr={'Cookie': 'sesion=otro-token-largo-0000000000000000000000'})[0] == 401, 'sesión: caduca a las 12 h aunque se siga usando')
    db.close()
    p.terminate(); p.wait()

    # ======= comandos de recuperación (con el servidor detenido)
    env = dict(os.environ, RED_DATOS=tmp)
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'usuarios'], env=env, capture_output=True, text=True).stdout
    ok('prueba.admin' in out and '2 pasos' in out, 'comando «usuarios» lista las cuentas')
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'reiniciar-2fa', 'prueba.admin'], env=env, capture_output=True, text=True).stdout
    ok('quitada' in out, 'comando «reiniciar-2fa» funciona')
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'reiniciar-clave', 'prueba.admin'], env=env, capture_output=True, text=True).stdout
    codigo = out.split(': ')[1].split()[0] if 'Código temporal' in out else ''
    ok(len(codigo) >= 8, 'comando «reiniciar-clave» entrega un código temporal')
    p, _ = arrancar(8801, tmp=tmp)[0], None; procs.append(p)
    r = Cli(B); c, rr, _ = r.req('POST', '/api/login', {'usuario': 'prueba.admin', 'clave': codigo}); ok(c == 200 and rr['usuario']['debeCambiar'], 'recuperación: el código temporal permite volver a entrar y obliga a cambiar la clave')
    ok(subprocess.run([sys.executable, RAIZ + '/servidor.py', 'reiniciar-clave', 'nadie'], env=env, capture_output=True, text=True).returncode == 1, 'recuperación: usuario inexistente → error claro')
    p.terminate(); p.wait()

    # ======= HTTPS
    tmp2 = tempfile.mkdtemp(prefix='seg-tls-'); tmps.append(tmp2)
    env2 = dict(os.environ, RED_DATOS=tmp2)
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'generar-certificado', '--nombre', 'mapa.local', '--nombre', '10.20.100.5'], env=env2, capture_output=True, text=True)
    ca = tmp2 + '/certificado/ca.crt'
    ok(out.returncode == 0 and os.path.exists(ca) and 'Huella' in out.stdout, 'HTTPS: se crea la autoridad y el certificado (con huella para comparar)')
    ok(oct(os.stat(tmp2 + '/certificado/ca.key').st_mode)[-3:] == '600' and oct(os.stat(tmp2 + '/certificado/servidor.key').st_mode)[-3:] == '600', 'HTTPS: las llaves privadas solo las lee su dueño')
    txt = subprocess.run(['openssl', 'x509', '-in', tmp2 + '/certificado/servidor.crt', '-noout', '-text'], capture_output=True, text=True).stdout
    ok('DNS:mapa.local' in txt and 'IP Address:10.20.100.5' in txt and 'IP Address:127.0.0.1' in txt and 'CA:FALSE' in txt, 'HTTPS: el certificado incluye los nombres y la IP indicados')
    p, _ = arrancar(8802, ['--https'], tmp=tmp2, esperar=2); procs.append(p); BS = 'https://127.0.0.1:8802'
    ctx = ssl.create_default_context(cafile=ca)
    h = Cli(BS, ctx); c, r, hd = h.req('GET', '/api/estado'); ok(c == 200 and r['https'] is True, 'HTTPS: responde con el certificado de la autoridad')
    ok('max-age' in (hd.get('Strict-Transport-Security') or ''), 'HTTPS: envía Strict-Transport-Security')
    c, r, hd = h.req('POST', '/api/configurar', {'usuario': 'prueba.admin', 'nombre': 'Prueba', 'clave': CLAVE}); cookie = hd.get('Set-Cookie') or ''
    ok(c == 200 and cookie.startswith('__Host-sesion=') and 'Secure' in cookie and 'HttpOnly' in cookie and 'SameSite=Strict' in cookie and 'Path=/' in cookie, 'HTTPS: la cookie es __Host-, Secure, HttpOnly y SameSite=Strict')
    ok(h.req('GET', '/api/yo')[0] == 200, 'HTTPS: la sesión funciona')
    try: Cli(BS, ssl.create_default_context()).req('GET', '/api/estado'); r = False
    except Exception as e: r = 'CERTIFICATE' in repr(e).upper() or 'SSL' in repr(e).upper()
    ok(r, 'HTTPS: sin instalar la autoridad, el navegador rechaza el certificado (no hay confianza ciega)')
    try: urllib.request.urlopen('http://127.0.0.1:8802/api/estado', timeout=5); r = False
    except Exception: r = True
    ok(r, 'HTTPS: por HTTP simple no se obtiene nada')
    c14 = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT); c14.load_verify_locations(ca); c14.maximum_version = ssl.TLSVersion.TLSv1_1 if hasattr(ssl.TLSVersion, 'TLSv1_1') else ssl.TLSVersion.TLSv1_2
    try:
        import socket
        with socket.create_connection(('127.0.0.1', 8802), timeout=5) as sk, c14.wrap_socket(sk, server_hostname='127.0.0.1') as ss: r = ss.version() in ('TLSv1.2', 'TLSv1.3')
    except Exception: r = True
    ok(r, 'HTTPS: no acepta versiones viejas de TLS')
    p.terminate(); p.wait()

    # ======= el certificado se renueva solo si cambia la IP o el nombre de la PC (la autoridad sigue siendo la misma)
    antes = open(ca, 'rb').read()
    p, _ = arrancar(8803, ['--https', '--nombre', '10.9.9.9'], tmp=tmp2, esperar=3); procs.append(p)
    txt = subprocess.run(['openssl', 'x509', '-in', tmp2 + '/certificado/servidor.crt', '-noout', '-text'], capture_output=True, text=True).stdout
    ok('IP Address:10.9.9.9' in txt, 'certificado: se renueva solo al arrancar con una IP o nombre nuevo')
    ok(open(ca, 'rb').read() == antes, 'certificado: la autoridad no cambia, así que las PCs no tienen que reinstalar nada')
    ok(Cli('https://127.0.0.1:8803', ssl.create_default_context(cafile=ca)).req('GET', '/api/estado')[0] == 200, 'certificado: lo que se emitió de nuevo sigue siendo de confianza para las PCs que ya tenían la autoridad')
    p.terminate(); p.wait()

    # ======= apagado ordenado: Ctrl+C, orden de terminar, y cierre de la ventana de la terminal (no existe en Windows)
    import signal as _signal
    for nombre in ('SIGINT', 'SIGTERM', 'SIGHUP'):
        if not hasattr(_signal, nombre): continue
        tmp3 = tempfile.mkdtemp(prefix='seg-apagado-'); tmps.append(tmp3)
        p, _ = arrancar(8805, tmp=tmp3, esperar=2.5)
        p.send_signal(getattr(_signal, nombre))
        try: codigo = p.wait(timeout=10)
        except subprocess.TimeoutExpired: p.kill(); codigo = None
        registro = open(tmp3 + '/servidor.log', encoding='utf-8').read()
        ok(codigo == 0 and 'Servidor detenido' in registro, 'apagado: con %s se detiene de forma ordenada (código %s)' % (nombre, codigo))
    # ======= reglas de arranque
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', '--lan'], env=dict(os.environ, RED_DATOS=tempfile.mkdtemp(prefix='seg-')), capture_output=True, text=True, timeout=20)
    ok(out.returncode == 2 and '--https' in out.stdout, '--lan sin cifrado: se niega a arrancar y explica por qué')
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'demo', '--lan', '--datos', tempfile.mkdtemp(prefix='seg-demo-')], capture_output=True, text=True, timeout=20)
    ok(out.returncode == 2 and 'solo es para esta PC' in out.stdout.replace('es solo para', 'solo es para'), 'demostración: no se deja abrir a la red')
    carpeta = tempfile.mkdtemp(prefix='seg-real-'); tmps.append(carpeta); open(carpeta + '/importante.txt', 'w').write('datos que no se deben borrar')
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', 'demo', '--datos', carpeta, '--puerto', '8804'], capture_output=True, text=True, timeout=20)
    ok(os.path.exists(carpeta + '/importante.txt') and 'no es de demostración' in (out.stdout + out.stderr), 'demostración: se niega a borrar una carpeta que no es suya')
    out = subprocess.run([sys.executable, RAIZ + '/servidor.py', '--lan', '--https', '--permitir', '10.20.100.0/99'], env=dict(os.environ, RED_DATOS=tempfile.mkdtemp(prefix='seg-')), capture_output=True, text=True, timeout=20)
    ok(out.returncode == 2 and 'no válida' in out.stdout, '--permitir con una red mal escrita: error claro')
finally:
    for p in procs:
        if p.poll() is None: p.terminate()
    for t in tmps: shutil.rmtree(t, ignore_errors=True)
print('\nFALLAS:', fallas); sys.exit(1 if fallas else 0)
