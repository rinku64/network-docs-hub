@echo off
rem Enciende Mapa de red en Windows. Requiere Python 3 instalado (python.org) y, para HTTPS, el programa openssl
rem (viene con "Git for Windows"). Cambia las opciones de abajo según tu red (ver docs/GUIA_ADMINISTRADOR.md).
cd /d "%~dp0\.."
python servidor.py --lan --https --permitir 10.20.100.0/24
pause
