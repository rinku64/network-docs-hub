"""Pruebas de roles: Desarrollador (admin), Jefe/master (lector) y Usuario (tecnico). Quién puede ver y crear qué."""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, http.cookiejar, shutil
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='redtest-')
env = dict(os.environ, RED_DATOS=tmp)
proc = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', '8792'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
time.sleep(1.2)
B = 'http://127.0.0.1:8792'
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1
class Cli:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar()
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def req(s, met, ruta, cuerpo=None, hdr=None):
        h = {'Content-Type': 'application/json'}
        if met == 'POST': h['X-Red'] = '1'
        h.update(hdr or {})
        r = urllib.request.Request(B + ruta, data=json.dumps(cuerpo).encode() if cuerpo is not None else (b'{}' if met == 'POST' else None), headers=h, method=met)
        try:
            with s.op.open(r) as x: return x.status, json.loads(x.read() or b'{}')
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read() or b'{}')
            except Exception: return e.code, {}
try:
    dev = Cli()
    ok(dev.req('POST', '/api/configurar', {'usuario': 'sora', 'nombre': 'Prueba Admin', 'clave': 'Una-clave-larga-93'})[0] == 200, 'desarrollador creado')
    def crear(quien, usuario, rol):
        return quien.req('POST', '/api/usuarios', {'usuario': usuario, 'nombre': 'Persona ' + usuario, 'rol': rol})
    def entrar(usuario, codigo):
        c = Cli()
        c.req('POST', '/api/login', {'usuario': usuario, 'clave': codigo})
        c.req('POST', '/api/cambiar-clave', {'actual': codigo, 'nueva': 'Una-frase-larga-de-prueba-77'})
        return c
    # el desarrollador crea los tres tipos
    cj = crear(dev, 'jefe', 'lector'); ct = crear(dev, 'user1', 'tecnico'); ca = crear(dev, 'dev2', 'admin')
    ok(cj[0] == 200 and ct[0] == 200 and ca[0] == 200, 'el desarrollador crea jefe, usuario y otro desarrollador')
    jefe, user = entrar('jefe', cj[1]['codigo']), entrar('user1', ct[1]['codigo'])
    yo_j, yo_u = jefe.req('GET', '/api/yo')[1], user.req('GET', '/api/yo')[1]
    ok(yo_j['rol'] == 'lector' and yo_j['creaUsuarios'] is False, 'el jefe nace SIN permiso de crear usuarios')
    ok(yo_u['rol'] == 'tecnico' and yo_u['creaUsuarios'] is False, 'el usuario normal nunca puede crear usuarios')

    # usuario normal: nada de usuarios
    ok(user.req('GET', '/api/usuarios')[0] == 403, 'usuario normal: no ve la lista de usuarios')
    ok(crear(user, 'x1', 'tecnico')[0] == 403, 'usuario normal: no crea usuarios')
    ok(user.req('POST', '/api/usuarios/1', {'accion': 'desactivar'})[0] == 403, 'usuario normal: no edita usuarios')
    ok(user.req('GET', '/api/respaldo')[0] == 403, 'usuario normal: no baja el respaldo completo')

    # jefe sin permiso
    ok(crear(jefe, 'x2', 'tecnico')[0] == 403, 'jefe sin permiso: no crea usuarios')
    c, r = jefe.req('GET', '/api/usuarios')
    ok(c == 200 and len(r['usuarios']) == 4 and r['eventos'] == [], 'jefe: ve al equipo pero NO la bitácora de seguridad')
    ok(all('totp_activo' not in u and 'crea_usuarios' not in u for u in r['usuarios']), 'jefe: no ve datos de seguridad de las cuentas (dos pasos, permisos)')
    ok(jefe.req('POST', '/api/usuarios/2', {'accion': 'desactivar'})[0] == 403 and jefe.req('POST', '/api/usuarios/2', {'accion': 'reiniciar'})[0] == 403, 'jefe: no desactiva ni reinicia contraseñas')
    ok(jefe.req('POST', '/api/usuarios/2', {'accion': 'crea-usuarios', 'valor': True})[0] == 403, 'jefe: no puede darse permisos a sí mismo')
    ok(jefe.req('GET', '/api/respaldo')[0] == 403, 'jefe: no baja el respaldo completo')
    ok(jefe.req('POST', '/api/cambios', {'upserts': [{'col': 'sedes', 'id': 's', 'data': {'id': 's', 'nombre': 'S'}, 'base': 0}]})[0] == 403, 'jefe: no cambia datos de la red')

    # el desarrollador le activa el permiso al jefe
    ok(dev.req('POST', '/api/usuarios/%d' % 3, {'accion': 'crea-usuarios', 'valor': True})[0] == 400, 'el permiso de crear no se le puede dar a un usuario normal')
    idj = next(u['id'] for u in dev.req('GET', '/api/usuarios')[1]['usuarios'] if u['usuario'] == 'jefe')
    idu = next(u['id'] for u in dev.req('GET', '/api/usuarios')[1]['usuarios'] if u['usuario'] == 'user1')
    ok(dev.req('POST', '/api/usuarios/%d' % idu, {'accion': 'crea-usuarios', 'valor': True})[0] == 400, 'tampoco a un usuario normal (por su id)')
    ok(dev.req('POST', '/api/usuarios/%d' % idj, {'accion': 'crea-usuarios', 'valor': True})[0] == 200, 'el desarrollador activa «puede crear usuarios» al jefe')
    ok(jefe.req('GET', '/api/yo')[1]['creaUsuarios'] is True, 'el jefe ahora lo ve en su cuenta')
    c, r = crear(jefe, 'nuevo1', 'tecnico')
    ok(c == 200 and r.get('codigo'), 'jefe con permiso: crea un usuario normal')
    ok(crear(jefe, 'nuevo2', 'lector')[0] == 403, 'jefe con permiso: NO puede crear otro jefe')
    ok(crear(jefe, 'nuevo3', 'admin')[0] == 403, 'jefe con permiso: NO puede crear un desarrollador')
    ok(crear(jefe, 'nuevo4', 'inventado')[0] == 403, 'jefe con permiso: un rol inventado también se rechaza')
    ok(crear(jefe, 'nuevo5', None)[0] == 403, 'jefe con permiso: sin rol, rechazado')
    ok(crear(jefe, 'nuevo1', 'tecnico')[0] == 409, 'jefe con permiso: no repite usuarios')
    ok(jefe.req('POST', '/api/usuarios/%d' % idu, {'accion': 'rol', 'rol': 'admin'})[0] == 403, 'jefe con permiso: no cambia roles (ni se hace desarrollador)')
    nuevo = entrar('nuevo1', r['codigo'])
    ok(nuevo.req('GET', '/api/yo')[1]['rol'] == 'tecnico', 'la cuenta creada por el jefe es de usuario normal y puede entrar')
    ev = dev.req('GET', '/api/usuarios')[1]['eventos']
    ok(any(e['accion'] == 'usuario-creado' and e['objetivo'] == 'nuevo1' and e['actor'] == 'jefe' and 'creado por el jefe' in e['detalle'] for e in ev), 'la bitácora anota que lo creó el jefe')
    ok(any(e['accion'] == 'permiso-crear-usuarios' for e in ev), 'la bitácora anota que el desarrollador dio el permiso')

    # quitar el permiso y cambios de rol
    ok(dev.req('POST', '/api/usuarios/%d' % idj, {'accion': 'crea-usuarios', 'valor': False})[0] == 200 and crear(jefe, 'nuevo6', 'tecnico')[0] == 403, 'al quitarle el permiso, el jefe deja de poder crear')
    dev.req('POST', '/api/usuarios/%d' % idj, {'accion': 'crea-usuarios', 'valor': True})
    dev.req('POST', '/api/usuarios/%d' % idj, {'accion': 'rol', 'rol': 'tecnico'}); dev.req('POST', '/api/usuarios/%d' % idj, {'accion': 'rol', 'rol': 'lector'})
    ok(dev.req('GET', '/api/usuarios')[1]['usuarios'][0] is not None and next(u for u in dev.req('GET', '/api/usuarios')[1]['usuarios'] if u['id'] == idj)['crea_usuarios'] == 0, 'si cambia de rol, el permiso de crear usuarios se pierde')

    # el desarrollador sigue viendo y haciendo todo
    c, r = dev.req('GET', '/api/usuarios')
    ok(c == 200 and r['eventos'] and 'totp_activo' in r['usuarios'][0], 'el desarrollador ve usuarios, seguridad y bitácora')
    ok(dev.req('GET', '/api/respaldo')[0] == 200, 'el desarrollador baja el respaldo')
finally:
    proc.terminate(); proc.wait()
    err = proc.stderr.read().decode()
    if err.strip(): print('STDERR del servidor:\n' + err)
    shutil.rmtree(tmp, ignore_errors=True)
print('\nFALLAS:', fallas); sys.exit(1 if fallas else 0)
