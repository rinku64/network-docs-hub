"""Constantes, configuración y utilidades compartidas por todos los módulos."""
import json
import logging
import logging.handlers
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
WEB = (BASE / 'web').resolve()
DATOS = Path(os.environ.get('RED_DATOS') or BASE / 'datos')

# Nombre de la plataforma y del área: se muestran en la entrada, el menú y el pie. Cambiarlos aquí basta.
PLATAFORMA = {'nombre': 'Plataforma de Redes', 'area': 'Redes y Seguridad Informática'}

COLECCIONES = ('sedes', 'vlans', 'switches', 'ips')
ESTADOS = {'en uso', 'libre', 'pendiente', 'sin revisar'}
ROLES = ('admin', 'tecnico', 'lector')
# Nombre con el que cada rol se muestra. Por dentro siguen llamándose admin / tecnico / lector (así no hubo que migrar datos).
NOMBRE_ROL = {'admin': 'Desarrollador', 'lector': 'Jefe (master)', 'tecnico': 'Usuario'}

MAX_CUERPO = 30 * 1024 * 1024        # tamaño máximo de una petición
MAX_REGISTRO = 20000                 # tamaño máximo de un registro
MAX_CONEXIONES = 64                  # peticiones atendidas a la vez
TIEMPO_CONEXION = 30                 # segundos sin actividad antes de cortar una conexión

UTC = timezone.utc
ZONA = timezone(timedelta(hours=-6), 'Honduras')   # Honduras no cambia la hora en verano

SESION_INACTIVIDAD = 2 * 3600        # la sesión se cierra tras 2 h sin usarla
SESION_MAXIMA = 12 * 3600            # y, en todo caso, tras 12 h
CLAVE_MINIMA = 12

log = logging.getLogger('red')


class Fallo(Exception):
    """Error que se le muestra a quien usa la página (con su código HTTP)."""

    def __init__(self, codigo, mensaje, extra=None):
        super().__init__(mensaje)
        self.codigo, self.mensaje, self.extra = codigo, mensaje, extra or {}


def ahora():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def preparar_carpeta_datos():
    DATOS.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(DATOS, 0o700)
    except OSError:
        pass


def configurar_log(a_consola=True):
    preparar_carpeta_datos()
    log.setLevel(logging.INFO)
    if log.handlers:
        return
    formato = logging.Formatter('%(asctime)s %(levelname)s %(message)s')
    archivo = logging.handlers.RotatingFileHandler(DATOS / 'servidor.log', maxBytes=1_000_000, backupCount=5, encoding='utf-8')
    archivo.setFormatter(formato)
    log.addHandler(archivo)
    if a_consola:
        consola = logging.StreamHandler()
        consola.setFormatter(logging.Formatter('%(message)s'))
        log.addHandler(consola)
    try:
        os.chmod(DATOS / 'servidor.log', 0o600)
    except OSError:
        pass


def cargar_config():
    """Lee datos/config.json si existe (opciones del servidor guardadas para el arranque automático)."""
    ruta = DATOS / 'config.json'
    if not ruta.exists():
        return {}
    try:
        c = json.loads(ruta.read_text(encoding='utf-8'))
        return c if isinstance(c, dict) else {}
    except (OSError, ValueError):
        log.warning('No se pudo leer %s; se ignora.', ruta)
        return {}
