"""Línea de comandos: arrancar el servidor y herramientas de administración y recuperación."""
import argparse
import ipaddress
import signal
import sys
import threading
from pathlib import Path

from . import VERSION, almacen, comun, demo as modo_demo, seguridad, tls, web
from .comun import Fallo, log

AYUDA = """Comandos:
  servir                 Enciende el servidor (es lo que se hace si no escribes ningún comando).
  demo                   Enciende una demostración con datos INVENTADOS (no toca tus datos reales).
  generar-certificado    Crea o renueva el certificado de cifrado (HTTPS).
  usuarios               Lista las cuentas.
  reiniciar-clave USER   Da un código temporal nuevo a una cuenta (recuperación, desde esta PC).
  reiniciar-2fa USER     Quita la verificación en dos pasos de una cuenta (recuperación, desde esta PC).
  respaldar              Hace un respaldo de la base de datos (y copia los documentos nuevos) ahora mismo.
  version                Muestra la versión."""


def _lista(x):
    if x is None:
        return None
    if isinstance(x, str):
        return [p.strip() for p in x.split(',') if p.strip()]
    return list(x)


def _opciones(args):
    """Une lo escrito en la línea de comandos con datos/config.json (la línea de comandos manda)."""
    c = comun.cargar_config()
    def pick(nombre, defecto=None):
        v = getattr(args, nombre, None)
        return v if v not in (None, False, []) else c.get(nombre, defecto)
    return {
        'puerto': pick('puerto') or (8443 if (args.https or c.get('https')) else 8080),
        'lan': bool(pick('lan', False)), 'https': bool(pick('https', False)), 'sin_cifrado': bool(pick('sin_cifrado', False)),
        'permitir': _lista(pick('permitir')) or [], 'nombre': _lista(pick('nombre')) or [], 'cert': pick('cert'), 'llave': pick('llave'),
    }


def servir(args, demo=False):
    o = _opciones(args)
    if demo:
        if args.lan or args.https:
            print('El modo demostración es solo para esta PC: no se puede usar con --lan ni --https.')
            return 2
        o['puerto'] = args.puerto or 8081
    if o['lan'] and not o['https'] and not o['sin_cifrado']:
        print('Con --lan el servidor queda visible para otras PCs, y las contraseñas viajarían sin cifrar.\n'
              'Usa  --https  (recomendado, ver docs/SEGURIDAD.md). Si de verdad quieres HTTP en una red de confianza, agrega --sin-cifrado.')
        return 2
    try:
        redes = seguridad.leer_redes(o['permitir']) if o['permitir'] else ([ipaddress.ip_network(r) for r in seguridad.REDES_PRIVADAS] if o['lan'] else [])
    except ValueError as e:
        print('Red no válida en --permitir:', e)
        return 2
    if o['lan'] and not o['permitir']:
        print('AVISO: no indicaste --permitir; se aceptan PCs de cualquier red privada. Para limitarlo al departamento usa, por ejemplo:\n'
              '       --permitir 10.20.100.0/24,10.20.101.15')
    if demo:
        modo_demo.preparar()
    else:
        almacen.abrir()
    threading.Thread(target=almacen.hilo_respaldos, daemon=True).start()
    ctx = None
    if o['https']:
        try:
            ctx = tls.contexto(o['cert'], o['llave'], o['nombre'])
        except Fallo as e:
            print('No se pudo preparar el cifrado:', e.mensaje)
            return 2
    srv = web.crear_servidor('0.0.0.0' if o['lan'] else '127.0.0.1', o['puerto'], https=o['https'], contexto_tls=ctx, redes=redes, nombres=o['nombre'],
                             demo={'cuentas': [{'usuario': u, 'nombre': n, 'rol': r, 'clave': modo_demo.CLAVE_DEMO} for u, n, r in modo_demo.CUENTAS]} if demo else None)
    esquema = 'https' if o['https'] else 'http'
    log.info('%s %s en marcha%s.', comun.PLATAFORMA['nombre'], VERSION, ' — MODO DEMOSTRACIÓN (datos inventados)' if demo else '')
    log.info('  En esta PC:  %s://localhost:%d', esquema, o['puerto'])
    if o['lan']:
        ip = tls.ip_principal()
        if ip:
            log.info('  En la red:   %s://%s:%d', esquema, ip, o['puerto'])
        log.info('  PCs permitidas: %s', ', '.join(o['permitir']) if o['permitir'] else 'cualquier red privada (usa --permitir para limitar)')
    else:
        log.info('  Solo se puede entrar desde esta PC (para abrirlo a la red usa --lan).')
    if o['https'] and not (o['cert'] and o['llave']):
        r = tls.rutas()
        log.info('  Certificado para instalar en cada PC: %s', r['ca_crt'])
        log.info('  Huella (SHA-256): %s', tls.huella(r['ca_crt']))
    elif not o['https']:
        log.info('  Sin cifrado (HTTP): usa --https cuando otras PCs vayan a conectarse.')
    if demo:
        log.info('  Cuentas de demostración (contraseña de todas: %s):', modo_demo.CLAVE_DEMO)
        for u, n, r in modo_demo.CUENTAS:
            log.info('    %-14s %s', u, {'admin': 'desarrollador', 'tecnico': 'usuario', 'lector': 'jefe (master, solo ve)'}[r])
        log.info('  Cada vez que lo enciendes con «demo», empieza de cero con los mismos datos.')
    log.info('  Datos y respaldos en: %s', comun.DATOS)
    log.info('  Para detener: Ctrl+C')
    def apagar(*_):
        threading.Thread(target=srv.shutdown, daemon=True).start()
    for senal in ('SIGTERM', 'SIGHUP'):      # SIGHUP llega al cerrar la ventana de la terminal; en Windows no existe
        if hasattr(signal, senal):
            signal.signal(getattr(signal, senal), apagar)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    log.info('Servidor detenido.')
    return 0


def generar_certificado(args):
    o = _opciones(args)
    try:
        r, dns, ips = tls.generar(o['nombre'], renovar_autoridad=args.renovar_autoridad)
    except Fallo as e:
        print('Error:', e.mensaje)
        return 1
    print('Certificado emitido para:', ', '.join(dns + ips))
    print('Archivo para instalar en cada PC (solo una vez):', r['ca_crt'])
    print('Huella SHA-256 (compárala al instalarlo):', tls.huella(r['ca_crt']))
    print('Reinicia el servidor para que use el certificado nuevo.')
    return 0


def _usuario(nombre):
    almacen.abrir()
    with almacen.LOCK:
        f = almacen.DB.execute('SELECT * FROM usuarios WHERE usuario=?', (nombre,)).fetchone()
    if not f:
        print('No existe el usuario «%s». Usa «usuarios» para ver la lista.' % nombre)
    return f


def cmd_usuarios(args):
    almacen.abrir()
    with almacen.LOCK:
        filas = almacen.DB.execute('SELECT usuario, nombre, rol, activo, totp_activo, ultimo_ingreso FROM usuarios ORDER BY nombre').fetchall()
    for f in filas:
        print('%-16s %-28s %-14s %-10s %-9s %s' % (f['usuario'], f['nombre'], comun.NOMBRE_ROL.get(f['rol'], f['rol']), 'activo' if f['activo'] else 'desactivado',
                                                  '2 pasos' if f['totp_activo'] else '', f['ultimo_ingreso'] or 'nunca'))
    return 0


def cmd_reiniciar_clave(args):
    f = _usuario(args.objetivo or '')
    if not f:
        return 1
    codigo = seguridad.codigo_temporal()
    sal, h = seguridad.hash_clave(codigo)
    with almacen.LOCK:
        almacen.DB.execute('UPDATE usuarios SET sal=?, clave=?, debe_cambiar=1, activo=1 WHERE id=?', (sal, h, f['id']))
        almacen.DB.execute('DELETE FROM sesiones WHERE usuario_id=?', (f['id'],))
    seguridad.evento('consola', 'clave-reiniciada', f['usuario'], 'desde la línea de comandos', 'local')
    print('Código temporal para «%s»: %s' % (f['usuario'], codigo))
    print('Al entrar con él, la persona elegirá su propia contraseña.')
    return 0


def cmd_reiniciar_2fa(args):
    f = _usuario(args.objetivo or '')
    if not f:
        return 1
    with almacen.LOCK:
        almacen.DB.execute('UPDATE usuarios SET totp_activo=0, totp_secreto=NULL, totp_ultimo=0 WHERE id=?', (f['id'],))
        almacen.DB.execute('DELETE FROM sesiones WHERE usuario_id=?', (f['id'],))
    seguridad.evento('consola', '2fa-reiniciado', f['usuario'], 'desde la línea de comandos', 'local')
    print('Verificación en dos pasos quitada a «%s». Puede volver a activarla desde su menú.' % f['usuario'])
    return 0


def cmd_respaldar(args):
    almacen.abrir()
    destino = almacen.respaldo_diario(forzar=True)
    print('Respaldo guardado en', destino)
    n = almacen.respaldo_documentos()
    print('Documentos copiados al respaldo:', n)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog='servidor.py', description='Servidor de la Plataforma de Redes (Mapa de red, documentos y herramientas)', epilog=AYUDA, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('comando', nargs='?', default='servir', choices=['servir', 'demo', 'generar-certificado', 'usuarios', 'reiniciar-clave', 'reiniciar-2fa', 'respaldar', 'version'])
    ap.add_argument('objetivo', nargs='?', help='usuario (para reiniciar-clave y reiniciar-2fa)')
    ap.add_argument('--puerto', type=int, help='puerto (8080, o 8443 con --https; 8081 en la demostración)')
    ap.add_argument('--datos', help='carpeta donde se guardan los datos (por defecto, la carpeta «datos» del programa)')
    ap.add_argument('--lan', action='store_true', help='aceptar conexiones de otras PCs de la red (por defecto solo esta PC)')
    ap.add_argument('--https', action='store_true', help='cifrar la conexión (recomendado)')
    ap.add_argument('--permitir', help='redes o IPs que pueden entrar, separadas por comas. Ej.: 10.20.100.0/24,10.20.101.15')
    ap.add_argument('--nombre', action='append', help='nombre o IP adicional del servidor (para el certificado); se puede repetir')
    ap.add_argument('--cert', help='archivo de certificado propio (.crt/.pem)')
    ap.add_argument('--llave', help='archivo de llave privada del certificado propio')
    ap.add_argument('--sin-cifrado', action='store_true', help='permitir --lan sin HTTPS (no recomendado)')
    ap.add_argument('--renovar-autoridad', action='store_true', help='con generar-certificado: crear una autoridad nueva (hay que reinstalarla en cada PC)')
    args = ap.parse_args(argv)
    if args.datos:
        comun.DATOS = Path(args.datos).resolve()
    elif args.comando == 'demo':
        comun.DATOS = comun.BASE / 'datos-demo'
    comun.configurar_log(a_consola=args.comando in ('servir', 'demo'))
    if args.comando == 'version':
        print(comun.PLATAFORMA['nombre'], VERSION)
        return 0
    if args.comando in ('reiniciar-clave', 'reiniciar-2fa') and not args.objetivo:
        ap.error('indica el usuario, por ejemplo:  python3 servidor.py %s jperez' % args.comando)
    acciones = {'servir': servir, 'demo': lambda a: servir(a, demo=True), 'generar-certificado': generar_certificado, 'usuarios': cmd_usuarios, 'reiniciar-clave': cmd_reiniciar_clave,
                'reiniciar-2fa': cmd_reiniciar_2fa, 'respaldar': cmd_respaldar}
    return acciones[args.comando](args)


if __name__ == '__main__':
    sys.exit(main())
