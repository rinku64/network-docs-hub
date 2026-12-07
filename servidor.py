#!/usr/bin/env python3
"""Servidor de Mapa de red (punto de entrada).

    python3 servidor.py                 solo esta PC            -> http://localhost:8080
    python3 servidor.py --https         solo esta PC, cifrado   -> https://localhost:8443
    python3 servidor.py --lan --https --permitir 10.20.100.0/24
                                        para el departamento, cifrado y limitado a esas PCs

Ayuda completa:  python3 servidor.py --help      Documentación: carpeta docs/
"""
import sys

from mapa_red.cli import main

if __name__ == '__main__':
    sys.exit(main())
