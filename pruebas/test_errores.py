"""Un error inesperado: el navegador recibe un mensaje sencillo y el log guarda el error completo (archivo y línea)."""
import os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from pathlib import Path
RAIZ = str(Path(__file__).resolve().parent.parent)
tmp = tempfile.mkdtemp(prefix='redtest-')
arranque = ("import sys; sys.path.insert(0, %r); sys.argv = ['servidor.py', '--puerto', '8792']\n"
            "from mapa_red import almacen, cli\nalmacen.numero_usuarios = lambda: 1 / 0  # error a propósito\ncli.main()") % RAIZ
proc = subprocess.Popen([sys.executable, '-c', arranque], env=dict(os.environ, RED_DATOS=tmp), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
fallas = 0
def ok(c, m):
    global fallas
    print(('OK   ' if c else 'FALLA ') + m)
    if not c: fallas += 1
try:
    time.sleep(1.2)
    try:
        urllib.request.urlopen('http://127.0.0.1:8792/api/estado'); codigo, cuerpo = 200, ''
    except urllib.error.HTTPError as e:
        codigo, cuerpo = e.code, e.read().decode()
    ok(codigo == 500 and 'avisa al administrador' in cuerpo, 'el navegador recibe un mensaje que dice qué hacer')
    ok('ZeroDivisionError' not in cuerpo and 'Traceback' not in cuerpo, 'el navegador no ve detalles internos')
    time.sleep(0.3)
    log = (Path(tmp) / 'servidor.log').read_text()
    ok('Traceback' in log and 'web.py", line' in log and 'ZeroDivisionError' in log, 'el log guarda el error completo: archivo, línea y tipo')
finally:
    proc.terminate(); proc.wait()
print('FALLAS:', fallas)
sys.exit(1 if fallas else 0)
