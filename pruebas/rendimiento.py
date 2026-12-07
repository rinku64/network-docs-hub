#!/usr/bin/env python3
"""Mide el servidor con muchos datos inventados (8 000 IPs, unas diez veces más de lo normal).

    python3 pruebas/rendimiento.py

Sirve para comprobar que una actualización no vuelve lento el programa. Usa una carpeta temporal.
"""
import http.cookiejar
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
TMP = tempfile.mkdtemp(prefix='rendimiento-')
os.environ['RED_DATOS'] = TMP
from mapa_red import almacen, seguridad  # noqa: E402  (se importa después de fijar la carpeta de datos)


def preparar():
    almacen.abrir()
    db, azar, rev = almacen.DB, random.Random(1), 0
    sal, h = seguridad.hash_clave('Clave-de-prueba-123')
    db.execute("INSERT INTO usuarios(usuario, nombre, rol, sal, clave, debe_cambiar, creado) VALUES('adm', 'Adm', 'admin', ?, ?, 0, 'x')", (sal, h))
    db.execute('BEGIN')

    def reg(col, id_, d):
        nonlocal rev
        rev += 1
        db.execute('INSERT INTO registros(col, id, datos, rev) VALUES(?,?,?,?)', (col, id_, json.dumps(d, ensure_ascii=False), rev))
    total = 0
    for s in range(10):
        sid = 'sede%d' % s
        reg('sedes', sid, {'id': sid, 'nombre': 'Sede %d' % s})
        for v in range(8):
            vid = '%s-%d' % (sid, 100 + v)
            reg('vlans', vid, {'id': vid, 'sedeId': sid, 'numero': str(100 + v), 'nombre': 'Área %d' % v, 'subred': '10.%d.%d.0/24' % (s, v)})
            for i in range(3, 103):
                ip, total = '10.%d.%d.%d' % (s, v, i), total + 1
                reg('ips', '%s|%s' % (sid, ip), {'id': '%s|%s' % (sid, ip), 'ip': ip, 'vlanId': vid, 'sedeId': sid, 'estado': azar.choice(['en uso', 'en uso', 'libre', 'pendiente']),
                                                 'tipo': 'PC', 'nombre': 'Persona %d' % azar.randint(1, 900), 'inventario': '1190-%04d' % azar.randint(0, 9999),
                                                 'departamento': 'Área %d' % v, 'switchId': '', 'puerto': '', 'updatedAt': '2026-10-01T00:00:00Z'})
    db.execute("UPDATE meta SET valor=? WHERE clave='rev'", (str(rev),))
    db.execute('COMMIT')
    db.close()
    return total


def main():
    total = preparar()
    print('Datos de prueba: %d IPs' % total)
    srv = subprocess.Popen([sys.executable, str(RAIZ / 'servidor.py'), '--puerto', '8496'], env=dict(os.environ, RED_DATOS=TMP), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(3)
    base = 'http://127.0.0.1:8496'
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def pedir(met, ruta, cuerpo=None, gz=False):
        h = {'Content-Type': 'application/json', 'X-Red': '1', **({'Accept-Encoding': 'gzip'} if gz else {})}
        r = urllib.request.Request(base + ruta, data=json.dumps(cuerpo).encode() if cuerpo is not None else (b'{}' if met == 'POST' else None), headers=h, method=met)
        t = time.perf_counter()
        with op.open(r, timeout=30) as x:
            n = len(x.read())
        return (time.perf_counter() - t) * 1000, n
    try:
        print('entrar (cifrado de la contraseña):  %6.0f ms' % pedir('POST', '/api/login', {'usuario': 'adm', 'clave': 'Clave-de-prueba-123'})[0])
        ms, n = pedir('GET', '/api/datos?desde=0')
        print('cargar todos los datos:             %6.0f ms  %9d bytes' % (ms, n))
        ms, n = pedir('GET', '/api/datos?desde=0', gz=True)
        print('cargar todos los datos (comprimido):%6.0f ms  %9d bytes' % (ms, n))
        rev = json.loads(op.open(urllib.request.Request(base + '/api/datos?desde=999999999')).read())['rev']
        t = time.perf_counter()
        for _ in range(100):
            pedir('GET', '/api/datos?desde=%d' % rev)
        print('consulta de fondo sin cambios:      %6.1f ms' % ((time.perf_counter() - t) * 10))
        t = time.perf_counter()
        for _ in range(50):
            pedir('POST', '/api/cambios', {'upserts': [], 'deletes': [], 'historial': [{'accion': 'x', 'ip': '1.1.1.1', 'detalle': 'x', 'sede': ''}]})
        print('guardar un cambio:                  %6.1f ms' % ((time.perf_counter() - t) * 20))
    finally:
        srv.terminate()
        srv.wait()
        shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
