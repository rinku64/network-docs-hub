"""Seguridad: contraseñas, verificación en dos pasos (TOTP), límite de intentos, redes permitidas y bitácora."""
import base64
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import struct
import threading
import time
from urllib.parse import quote

from . import almacen
from .comun import CLAVE_MINIMA, Fallo, ahora

# ---------- contraseñas ----------


def hash_clave(clave, sal=None):
    """scrypt (memoria dura): resistente a ataques con tarjetas gráficas."""
    sal = sal or os.urandom(16)
    return sal, hashlib.scrypt(clave.encode('utf-8'), salt=sal, n=2 ** 14, r=8, p=1, dklen=32)


def clave_correcta(clave, sal, esperado):
    return hmac.compare_digest(hash_clave(clave[:200], sal)[1], esperado)


SAL_FALSA, CLAVE_FALSA = hash_clave('relleno-para-igualar-tiempos')   # evita revelar si un usuario existe por el tiempo de respuesta
COMUNES = {'password123', 'contrasena123', 'contraseña123', '1234567890ab', 'qwertyuiop12', 'redes12345678', 'plataforma2026',
           'administrador', 'administrator', 'passw0rd1234', 'honduras12345', 'tegucigalpa1'}


def validar_clave(clave, usuario, nombre=''):
    if not isinstance(clave, str) or len(clave) < CLAVE_MINIMA:
        raise Fallo(400, 'La contraseña debe tener al menos %d caracteres.' % CLAVE_MINIMA)
    if len(clave) > 200:
        raise Fallo(400, 'La contraseña es demasiado larga.')
    bajo = clave.lower()
    if len(usuario) >= 3 and usuario.lower() in bajo:
        raise Fallo(400, 'La contraseña no puede contener tu nombre de usuario.')
    if bajo in COMUNES or len(set(clave)) < 5 or clave.isdigit() or re.fullmatch(r'(.)\1+', clave):
        raise Fallo(400, 'Esa contraseña es muy fácil de adivinar. Elige otra.')


def codigo_temporal():
    return secrets.token_urlsafe(9)


# ---------- verificación en dos pasos (TOTP, RFC 6238) ----------

def generar_secreto():
    return base64.b32encode(os.urandom(20)).decode('ascii').rstrip('=')


def _totp(secreto, paso):
    clave = base64.b32decode(secreto + '=' * (-len(secreto) % 8))
    h = hmac.new(clave, struct.pack('>Q', paso), hashlib.sha1).digest()
    o = h[-1] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000)


def verificar_totp(secreto, codigo, ultimo_paso=0, ahora_t=None):
    """Devuelve el paso de tiempo aceptado, o None. Acepta ±30 s y no deja reutilizar un código."""
    codigo = re.sub(r'\s+', '', str(codigo or ''))
    if not re.fullmatch(r'\d{6}', codigo) or not secreto:
        return None
    actual = int((ahora_t if ahora_t is not None else time.time()) // 30)
    for paso in (actual, actual - 1, actual + 1):
        if paso > ultimo_paso and hmac.compare_digest(_totp(secreto, paso), codigo):
            return paso
    return None


def uri_totp(secreto, usuario):
    cuenta = quote('Mapa de red:' + usuario)
    return 'otpauth://totp/%s?secret=%s&issuer=%s&algorithm=SHA1&digits=6&period=30' % (cuenta, secreto, quote('Mapa de red'))


# ---------- límite de intentos de acceso ----------

class Limitador:
    """Cuenta intentos fallidos por (IP+usuario), por IP y por usuario, y bloquea un rato al pasarse."""
    REGLAS = (('ip_usuario', 5, 300), ('ip', 25, 600), ('usuario', 15, 900))   # (clave, intentos, bloqueo en segundos)

    def __init__(self):
        self.estado = {}
        self.cerrojo = threading.Lock()

    @staticmethod
    def _claves(ip, usuario):
        u = usuario.lower()
        return (('ip_usuario', (ip, u)), ('ip', ip), ('usuario', u))

    def bloqueado(self, ip, usuario):
        with self.cerrojo:
            return any(self.estado.get((r, k), [0, 0])[1] > time.time() for (r, k) in self._claves(ip, usuario))

    def fallo(self, ip, usuario):
        with self.cerrojo:
            for (regla, k), (_, tope, bloqueo) in zip(self._claves(ip, usuario), self.REGLAS):
                e = self.estado.setdefault((regla, k), [0, 0])
                e[0] += 1
                if e[0] >= tope:
                    e[0], e[1] = 0, time.time() + bloqueo

    def exito(self, ip, usuario):
        with self.cerrojo:
            self.estado.pop(('ip_usuario', (ip, usuario.lower())), None)
            self.estado.pop(('usuario', usuario.lower()), None)

    def reiniciar(self):
        with self.cerrojo:
            self.estado.clear()


LIMITADOR = Limitador()


# ---------- redes permitidas ----------

REDES_PRIVADAS = ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fd00::/8', 'fe80::/10')
REDES_LOCALES = ('127.0.0.0/8', '::1/128')


def leer_redes(texto_o_lista):
    """Convierte '10.20.0.0/16, 192.168.1.50' en una lista de redes. Lanza ValueError si algo no es válido."""
    items = texto_o_lista.split(',') if isinstance(texto_o_lista, str) else list(texto_o_lista or [])
    return [ipaddress.ip_network(x.strip(), strict=False) for x in items if str(x).strip()]


def ip_permitida(ip, redes):
    """La propia PC siempre puede entrar; las demás, solo si están dentro de alguna red permitida."""
    try:
        a = ipaddress.ip_address(ip.split('%')[0])
    except ValueError:
        return False
    if getattr(a, 'ipv4_mapped', None):
        a = a.ipv4_mapped
    if any(a in ipaddress.ip_network(r) for r in REDES_LOCALES):
        return True
    return any(a in r for r in redes if r.version == a.version)


# ---------- bitácora de seguridad ----------

_anotados = 0


def evento(actor, accion, objetivo='', detalle='', desde=''):
    """Anota algo que importa para la seguridad (accesos, cambios de usuarios, respaldos...). Se conservan los últimos 20 000."""
    global _anotados
    with almacen.LOCK:
        almacen.DB.execute('INSERT INTO eventos(t, actor, accion, objetivo, detalle, desde) VALUES(?,?,?,?,?,?)',
                           (ahora(), str(actor)[:60], accion[:60], str(objetivo)[:80], str(detalle)[:300], str(desde)[:60]))
        _anotados += 1
        if _anotados % 500 == 0:
            almacen.DB.execute('DELETE FROM eventos WHERE id < (SELECT MAX(id) - 20000 FROM eventos)')
