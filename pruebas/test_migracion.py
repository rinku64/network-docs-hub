"""Prueba de migración: una base creada con una versión anterior se actualiza sin perder datos."""
import json, os, shutil, sqlite3, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='migra-')
ANTIGUO = """
CREATE TABLE usuarios(id INTEGER PRIMARY KEY, usuario TEXT UNIQUE COLLATE NOCASE NOT NULL, nombre TEXT NOT NULL, rol TEXT NOT NULL, sal BLOB NOT NULL, clave BLOB NOT NULL,
  debe_cambiar INTEGER NOT NULL DEFAULT 1, activo INTEGER NOT NULL DEFAULT 1, creado TEXT, ultimo_ingreso TEXT);
CREATE TABLE sesiones(hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira REAL NOT NULL);
CREATE TABLE registros(col TEXT NOT NULL, id TEXT NOT NULL, datos TEXT NOT NULL, rev INTEGER NOT NULL, borrado INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(col, id));
CREATE TABLE historial(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT NOT NULL, usuario_id INTEGER, por TEXT, accion TEXT, ip TEXT, detalle TEXT);
CREATE TABLE accesos(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, usuario TEXT, desde TEXT, ok INTEGER);
CREATE TABLE meta(clave TEXT PRIMARY KEY, valor TEXT);
"""
con = sqlite3.connect(tmp + '/red.db'); con.executescript(ANTIGUO)
for i, (ip, sede) in enumerate([('10.20.19.3', 'norte'), ('10.20.19.4', 'norte')], 1):
    con.execute("INSERT INTO registros(col,id,datos,rev) VALUES('ips',?,?,?)", (ip, json.dumps({'ip': ip, 'sedeId': sede, 'vlanId': sede + '-119', 'estado': 'en uso', 'nombre': 'Persona%d' % i}), i))
con.execute("INSERT INTO meta(clave,valor) VALUES('rev','2')")
con.execute("INSERT INTO historial(t,por,accion,ip,detalle) VALUES('2026-01-01T00:00:00Z','Alguien','Editada','10.20.19.3','x')")
con.commit(); con.close()
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m); fallas += (not c)
proc = subprocess.Popen([sys.executable, RAIZ + '/servidor.py', '--puerto', '8793'], env=dict(os.environ, RED_DATOS=tmp), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
try:
    time.sleep(1.8)
    def llamar(met, ruta, cuerpo=None, cookie=[None]):
        h = {'Content-Type': 'application/json', 'X-Red': '1'}
        if cookie[0]: h['Cookie'] = cookie[0]
        r = urllib.request.Request('http://127.0.0.1:8793' + ruta, data=json.dumps(cuerpo or {}).encode() if met == 'POST' else None, headers=h, method=met)
        with urllib.request.urlopen(r, timeout=10) as x:
            sc = x.headers.get('Set-Cookie')
            if sc: cookie[0] = sc.split(';')[0]
            return json.loads(x.read())
    llamar('POST', '/api/configurar', {'usuario': 'admin1', 'nombre': 'Admin', 'clave': 'Una-clave-larga-93'})
    d = llamar('GET', '/api/datos?desde=0'); ips = d['registros']['ips']
    ok(sorted(x['id'] for x in ips) == ['norte|10.20.19.3', 'norte|10.20.19.4'], 'las IPs del formato anterior pasan a sede|IP')
    ok(all(x['id'] == x['sedeId'] + '|' + x['ip'] for x in ips) and ips[0]['nombre'].startswith('Persona'), 'los datos de cada IP se conservan')
    h = llamar('GET', '/api/historial')
    ok(len(h['items']) == 1 and h['items'][0]['por'] == 'Alguien', 'el historial anterior se conserva')
    con = sqlite3.connect(tmp + '/red.db')
    cols = lambda t: [c[1] for c in con.execute('PRAGMA table_info(%s)' % t)]
    ok('sede' in cols('historial') and 'creada' in cols('sesiones') and 'totp_activo' in cols('usuarios') and 'eventos' in [r[0] for r in con.execute("select name from sqlite_master where type='table'")], 'se añaden las columnas y tablas nuevas (sede, creada, dos pasos, bitácora)')
    con.close()
finally:
    proc.terminate(); proc.wait(); shutil.rmtree(tmp, ignore_errors=True)
print('FALLAS:', fallas); sys.exit(1 if fallas else 0)
