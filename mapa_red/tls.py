"""Cifrado de la conexión (HTTPS) con una autoridad certificadora propia del departamento.

Se crea una vez una "autoridad" (ca.crt / ca.key) y con ella se firma el certificado del servidor.
Cada PC solo necesita instalar ca.crt una vez; si cambia la IP del servidor se vuelve a emitir
el certificado del servidor sin tocar las PCs. Requiere el programa `openssl` solo para generar los
archivos; también se pueden usar certificados propios de la empresa con --cert y --llave.
"""
import hashlib
import ipaddress
import json
import os
import shutil
import socket
import ssl
import subprocess
import tempfile
from pathlib import Path

from . import comun
from .comun import Fallo, log


def carpeta():
    d = comun.DATOS / 'certificado'
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    return d


def rutas():
    d = carpeta()
    return {'ca_crt': d / 'ca.crt', 'ca_key': d / 'ca.key', 'crt': d / 'servidor.crt', 'key': d / 'servidor.key'}


def ip_principal():
    """La IP que usa esta PC para salir a la red (no envía nada)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 1))
            return s.getsockname()[0]
    except OSError:
        return None


def nombres_de_la_pc(extra=()):
    """Nombres y direcciones por los que se puede llegar a este servidor."""
    dns, ips = {'localhost'}, {'127.0.0.1', '::1'}
    n = socket.gethostname()      # (no se consulta el DNS: puede tardar mucho)
    if n and n != 'localhost':
        dns.add(n.lower())
    principal = ip_principal()
    if principal:
        ips.add(principal)
    for x in extra:
        x = str(x).strip()
        if not x:
            continue
        try:
            ips.add(str(ipaddress.ip_address(x)))
        except ValueError:
            dns.add(x.lower())
    return sorted(dns), sorted(ips)


def _openssl(*args):
    exe = shutil.which('openssl')
    if not exe:
        raise Fallo(500, 'No se encontró el programa «openssl» para crear el certificado. Instálalo, o usa tus propios archivos con --cert y --llave '
                         '(ver docs/SEGURIDAD.md).')
    r = subprocess.run([exe, *map(str, args)], capture_output=True, text=True)
    if r.returncode != 0:
        raise Fallo(500, 'openssl falló: ' + (r.stderr or r.stdout).strip()[:300])


def _proteger(*archivos):
    for a in archivos:
        try:
            os.chmod(a, 0o600)
        except OSError:
            pass


def generar(extra=(), renovar_autoridad=False):
    """Crea la autoridad (si no existe) y emite un certificado de servidor válido para los nombres de esta PC."""
    r = rutas()
    dns, ips = nombres_de_la_pc(extra)
    if renovar_autoridad or not (r['ca_crt'].exists() and r['ca_key'].exists()):
        _openssl('req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-keyout', r['ca_key'], '-out', r['ca_crt'], '-days', 3650,
                 '-subj', '/O=Mapa de red/CN=Mapa de red - Autoridad', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
                 '-addext', 'keyUsage=critical,keyCertSign,cRLSign')
        _proteger(r['ca_key'], r['ca_crt'])
        log.info('Autoridad certificadora creada: %s', r['ca_crt'])
    san = ','.join(['DNS:' + d for d in dns] + ['IP:' + i for i in ips])
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / 'ext.cnf').write_text('subjectAltName=%s\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n'
                                     'extendedKeyUsage=serverAuth\n' % san, encoding='ascii')
        _openssl('req', '-newkey', 'rsa:3072', '-nodes', '-keyout', r['key'], '-out', tmp / 'servidor.csr', '-subj', '/O=Mapa de red/CN=Mapa de red')
        _openssl('x509', '-req', '-in', tmp / 'servidor.csr', '-CA', r['ca_crt'], '-CAkey', r['ca_key'], '-CAcreateserial', '-out', r['crt'],
                 '-days', 825, '-sha256', '-extfile', tmp / 'ext.cnf')
    _proteger(r['key'], r['crt'])
    (carpeta() / 'nombres.json').write_text(json.dumps({'dns': dns, 'ips': ips}), encoding='utf-8')
    for srl in carpeta().glob('*.srl'):
        srl.unlink()
    log.info('Certificado del servidor emitido para: %s', ', '.join(dns + ips))
    return r, dns, ips


def _cubre(extra=()):
    """¿El certificado actual sirve para los nombres e IPs de esta PC y no vence pronto?"""
    try:
        guardado = json.loads((carpeta() / 'nombres.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return False
    dns, ips = nombres_de_la_pc(extra)
    if not (set(dns) <= set(guardado.get('dns', [])) and set(ips) <= set(guardado.get('ips', []))):
        return False
    exe = shutil.which('openssl')
    if exe:   # ¿vence en menos de 30 días?
        return subprocess.run([exe, 'x509', '-in', str(rutas()['crt']), '-noout', '-checkend', str(30 * 86400)], capture_output=True).returncode == 0
    return True


def contexto(cert=None, llave=None, extra=()):
    """Crea el contexto TLS del servidor (solo TLS 1.2 o superior). Genera el certificado si aún no existe."""
    if cert and llave:
        crt, key = Path(cert), Path(llave)
    else:
        r = rutas()
        if not (r['crt'].exists() and r['key'].exists()):
            generar(extra)
        elif not _cubre(extra):
            log.info('Cambió el nombre o la IP de esta PC (o el certificado está por vencer): se emite un certificado nuevo. '
                     'La autoridad es la misma, así que las PCs no necesitan hacer nada.')
            generar(extra)
        crt, key = r['crt'], r['key']
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(str(crt), str(key))
    return ctx


def huella(ruta_crt):
    der = ssl.PEM_cert_to_DER_cert(Path(ruta_crt).read_text(encoding='ascii'))
    h = hashlib.sha256(der).hexdigest().upper()
    return ':'.join(h[i:i + 2] for i in range(0, len(h), 2))
