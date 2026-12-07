"""Pruebas del servidor: usuarios, roles, conflictos, permisos y protecciones básicas."""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, http.cookiejar, shutil
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='redtest-')
env = dict(os.environ, RED_DATOS=tmp)
proc = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', '8791'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
time.sleep(1.2)
B = 'http://127.0.0.1:8791'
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
    a = Cli()
    ok(a.req('GET', '/api/estado')[1]['configurado'] is False, 'sistema sin configurar')
    ok(a.req('GET', '/api/datos')[0] == 401, 'datos sin sesión → 401')
    ok(a.req('POST', '/api/configurar', {'usuario': 'admin', 'nombre': 'Admin', 'clave': 'corta'})[0] == 400, 'contraseña corta rechazada')
    c, _ = a.req('POST', '/api/configurar', {'usuario': 'prueba.admin', 'nombre': 'Prueba Admin', 'clave': 'Una-clave-larga-93'})
    ok(c == 200, 'admin creado')
    ok(a.req('POST', '/api/configurar', {'usuario': 'x1x', 'nombre': 'Otro', 'clave': 'Una-clave-larga-94'})[0] == 403, 'no se puede reconfigurar')
    ok(a.req('GET', '/api/yo')[1]['rol'] == 'admin', 'sesión de admin activa')
    # crear usuarios
    c, r = a.req('POST', '/api/usuarios', {'usuario': 'tec1', 'nombre': 'Técnico Uno', 'rol': 'tecnico'}); cod_tec = r.get('codigo')
    ok(c == 200 and cod_tec, 'técnico creado con código temporal')
    c, r = a.req('POST', '/api/usuarios', {'usuario': 'jefe', 'nombre': 'Jefe Área', 'rol': 'lector'}); cod_jefe = r.get('codigo')
    ok(c == 200, 'lector (jefe) creado')
    ok(a.req('POST', '/api/usuarios', {'usuario': 'tec1', 'nombre': 'Dup', 'rol': 'tecnico'})[0] == 409, 'usuario duplicado rechazado')
    # técnico: login con código y cambio forzado
    t = Cli()
    ok(t.req('POST', '/api/login', {'usuario': 'tec1', 'clave': 'mala'})[0] == 401, 'login con clave mala → 401')
    c, r = t.req('POST', '/api/login', {'usuario': 'tec1', 'clave': cod_tec})
    ok(c == 200 and r['usuario']['debeCambiar'], 'login con código temporal pide cambiar')
    ok(t.req('GET', '/api/datos')[0] == 403, 'bloqueado hasta cambiar contraseña')
    ok(t.req('POST', '/api/cambiar-clave', {'actual': cod_tec, 'nueva': 'abc'})[0] == 400, 'clave nueva débil rechazada')
    ok(t.req('POST', '/api/cambiar-clave', {'actual': cod_tec, 'nueva': 'Mi-clave-propia-77'})[0] == 200, 'técnico elige su clave')
    ok(t.req('GET', '/api/datos')[0] == 200, 'ya puede entrar a los datos')
    # datos
    sede = {'id': 'centro', 'nombre': 'Centro'}
    vlan = {'id': 'centro-123', 'sedeId': 'centro', 'numero': '123', 'nombre': 'Test', 'subred': '10.20.23.0/24'}
    ip = {'id': 'centro|10.20.23.5', 'ip': '10.20.23.5', 'vlanId': 'centro-123', 'sedeId': 'centro', 'estado': 'en uso', 'nombre': 'Persona'}
    c, r = t.req('POST', '/api/cambios', {'upserts': [{'col': 'sedes', 'id': 'centro', 'data': sede, 'base': 0}, {'col': 'vlans', 'id': 'centro-123', 'data': vlan, 'base': 0}, {'col': 'ips', 'id': 'centro|10.20.23.5', 'data': ip, 'base': 0}],
                                         'historial': [{'accion': 'Editada', 'ip': '10.20.23.5', 'detalle': 'x', 'por': 'FALSO'}]})
    ok(c == 200 and r['aceptados'] == 3 and not r['conflictos'], 'técnico guarda registros')
    ok(t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'centro|10.20.23.5', 'data': dict(ip, estado='inventado'), 'base': 3}]})[0] == 400, 'estado inválido rechazado')
    ok(t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'centro|999.1.1.1', 'data': dict(ip, id='centro|999.1.1.1', ip='999.1.1.1'), 'base': 0}]})[0] == 400, 'IP inválida rechazada')
    d = t.req('GET', '/api/datos?desde=0')[1]
    ok(len(d['registros']['ips']) == 1 and d['registros']['ips'][0]['_rev'] == 3, 'datos con revisión')
    # conflicto
    c, r = t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'centro|10.20.23.5', 'data': dict(ip, nombre='A'), 'base': 3}]})
    ok(r['aceptados'] == 1, 'edición con base correcta')
    c, r = t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'centro|10.20.23.5', 'data': dict(ip, nombre='B'), 'base': 3}]})
    ok(r['aceptados'] == 0 and r['conflictos'][0]['actual']['nombre'] == 'A', 'conflicto detectado (alguien más cambió)')
    ok(t.req('GET', '/api/datos?desde=%d' % d['rev'])[1]['registros']['ips'][0]['nombre'] == 'A', 'sondeo incremental trae el cambio')
    ok(t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'otra|10.20.23.5', 'data': dict(ip, id='otra|10.20.23.5'), 'base': 0}]})[0] == 400, 'id de IP que no coincide con su sede → 400')
    c, r = t.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'saguera|10.20.23.5', 'data': dict(ip, id='saguera|10.20.23.5', sedeId='saguera'), 'base': 0}]})
    ok(c == 200 and r['aceptados'] == 1, 'la misma IP en otra sede se guarda sin chocar')
    # permisos
    ok(t.req('POST', '/api/cambios', {'deletes': [{'col': 'ips', 'id': 'centro|10.20.23.5'}]})[0] == 403, 'técnico NO puede eliminar IPs')
    h = t.req('GET', '/api/historial')[1]
    ok(h['items'] and h['items'][0]['por'] == 'Técnico Uno', 'historial usa el usuario autenticado (no el que dice el cliente)')
    ok(t.req('GET', '/api/usuarios')[0] == 403 and t.req('GET', '/api/respaldo')[0] == 403, 'técnico NO ve usuarios ni respaldo')
    # jefe lector
    j = Cli(); j.req('POST', '/api/login', {'usuario': 'jefe', 'clave': cod_jefe})
    j.req('POST', '/api/cambiar-clave', {'actual': cod_jefe, 'nueva': 'Otra-clave-segura-55'})
    ok(j.req('GET', '/api/datos')[0] == 200 and j.req('GET', '/api/historial')[0] == 200, 'lector puede ver datos e historial')
    ok(j.req('POST', '/api/cambios', {'upserts': [{'col': 'ips', 'id': 'centro|10.20.23.5', 'data': ip, 'base': 4}]})[0] == 403, 'lector NO puede escribir')
    # admin
    ok(a.req('POST', '/api/cambios', {'deletes': [{'col': 'ips', 'id': 'centro|10.20.23.5'}]})[0] == 200, 'admin elimina IP')
    ok(any(x['id'] == 'centro|10.20.23.5' for x in a.req('GET', '/api/datos?desde=4')[1]['borrados']), 'borrado llega a los demás')
    rs = a.req('GET', '/api/respaldo')[1]
    ok(rs['vlans'] and list(rs['ips']) == ['saguera|10.20.23.5'], 'respaldo completo (admin): solo queda la IP de la otra sede')
    us = a.req('GET', '/api/usuarios')[1]
    ok(len(us['usuarios']) == 3 and all(not ({'clave', 'sal', 'totp_secreto'} & set(u)) for u in us['usuarios']), 'lista de usuarios sin hashes ni secretos')
    ok(isinstance(us.get('ultimoRespaldo'), float) and time.time() - us['ultimoRespaldo'] < 600, 'el admin ve la fecha del último respaldo (recién hecho al arrancar)')
    ok('ultimoRespaldo' not in j.req('GET', '/api/usuarios')[1], 'el jefe NO ve el estado de los respaldos')
    tid = [u['id'] for u in us['usuarios'] if u['usuario'] == 'tec1'][0]
    ok(a.req('POST', '/api/usuarios/%d' % tid, {'accion': 'desactivar'})[0] == 200, 'admin desactiva técnico')
    ok(t.req('GET', '/api/datos')[0] == 401, 'su sesión se cierra al desactivarlo')
    aid = [u['id'] for u in us['usuarios'] if u['usuario'] == 'prueba.admin'][0]
    ok(a.req('POST', '/api/usuarios/%d' % aid, {'accion': 'desactivar'})[0] == 400, 'no se puede desactivar al último admin')
    ok(a.req('POST', '/api/usuarios/%d' % aid, {'accion': 'rol', 'rol': 'lector'})[0] == 400, 'no se puede quitar el rol al último admin')
    c, r = a.req('POST', '/api/usuarios/%d' % tid, {'accion': 'reiniciar'}); ok(c == 200 and r['codigo'], 'reinicio de contraseña da código nuevo')
    # seguridad
    ok(a.req('POST', '/api/cambios', {}, {'X-Red': ''})[0] == 403, 'POST sin cabecera X-Red → 403')
    ok(a.req('POST', '/api/cambios', {}, {'Origin': 'http://malo.example'})[0] == 403, 'POST con Origin ajeno → 403')
    ok(urllib.request.urlopen(B + '/').status == 200, 'página principal se sirve')
    for mala in ('/../servidor.py', '/%2e%2e/servidor.py', '/..%2fdatos/red.db', '/datos/red.db'):
        try: st = urllib.request.urlopen(B + mala).status
        except urllib.error.HTTPError as e: st = e.code
        ok(st == 404, 'no se filtra ' + mala + ' (' + str(st) + ')')
    # bloqueo por intentos
    x = Cli()
    for _ in range(5): x.req('POST', '/api/login', {'usuario': 'jefe', 'clave': 'incorrecta'})
    ok(x.req('POST', '/api/login', {'usuario': 'jefe', 'clave': 'Otra-clave-segura-55'})[0] == 429, 'bloqueo tras 5 intentos fallidos')
    ok(os.path.exists(tmp + '/respaldos') and os.listdir(tmp + '/respaldos'), 'respaldo diario creado')
    ok(oct(os.stat(tmp + '/red.db').st_mode)[-3:] == '600', 'base de datos solo legible por su dueño')
finally:
    proc.terminate(); proc.wait()
    err = proc.stderr.read().decode()
    if err.strip(): print('STDERR del servidor:\n' + err)
    shutil.rmtree(tmp, ignore_errors=True)
print('\nFALLAS:', fallas); sys.exit(1 if fallas else 0)
