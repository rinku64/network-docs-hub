#!/usr/bin/env python3
"""Ejecuta todas las pruebas automáticas de Mapa de red y muestra un resumen.

    python3 pruebas/ejecutar.py

Las pruebas del navegador necesitan Node.js:  cd pruebas && npm install   (una sola vez)
Usan datos inventados y una carpeta temporal: nunca tocan tus datos reales.
"""
import shutil
import subprocess
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
TANDAS = [('Servidor: usuarios, roles y permisos', [sys.executable, str(AQUI / 'test_servidor.py')]),
          ('Roles: desarrollador, jefe y usuario', [sys.executable, str(AQUI / 'test_roles.py')]),
          ('Modo campo: servidor', [sys.executable, str(AQUI / 'test_campo.py')]),
          ('Seguridad: dos pasos, HTTPS, sesiones, redes', [sys.executable, str(AQUI / 'test_seguridad.py')]),
          ('Errores inesperados: mensaje y registro', [sys.executable, str(AQUI / 'test_errores.py')]),
          ('Migración de bases anteriores', [sys.executable, str(AQUI / 'test_migracion.py')]),
          ('Almacén de documentos', [sys.executable, str(AQUI / 'test_archivos.py')]),
          ('Página Documentos: servidor y permisos', [sys.executable, str(AQUI / 'test_documentos.py')])]
if shutil.which('npm') and (AQUI / 'node_modules').exists():
    TANDAS.append(('Página completa en un navegador simulado', ['npm', 'test', '--silent', '--prefix', str(AQUI)]))
else:
    print('(Se omiten las pruebas del navegador: instala Node.js y ejecuta «npm install» dentro de la carpeta pruebas.)\n')

mal = 0
for nombre, cmd in TANDAS:
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    salida = r.stdout + r.stderr
    buenas, malas = salida.count('\nOK ') + (1 if salida.startswith('OK ') else 0), salida.count('FALLA ')
    estado = 'BIEN' if r.returncode == 0 else 'FALLÓ'
    print('%-6s %-48s %3d correctas' % (estado, nombre, buenas) + ('' if r.returncode == 0 else '  (%d con fallas)' % malas))
    if r.returncode != 0:
        mal += 1
        print('\n'.join('       ' + l for l in salida.splitlines() if 'FALLA' in l or 'Traceback' in l or 'Error' in l)[:2000])
print('\n' + ('Todo en orden.' if not mal else '%d tanda(s) con problemas.' % mal))
sys.exit(1 if mal else 0)
