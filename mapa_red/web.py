"""Servidor HTTP: sirve la página y la API, con inicio de sesión, roles y protecciones."""
import base64
import gzip
import hashlib
import http.cookies
import ipaddress
import json
import mimetypes
import re
import secrets
import socket
import ssl
import sqlite3
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import VERSION, almacen, archivos, comun, datos, seguridad
from .comun import MAX_CUERPO, PLATAFORMA, ROLES, SESION_INACTIVIDAD, SESION_MAXIMA, WEB, Fallo, ahora, log
from .seguridad import LIMITADOR, evento


class Ajustes:
    """Opciones con las que se arrancó el servidor."""
    https = False
    redes = []                 # redes permitidas además de la propia PC
    hosts = set()              # nombres con los que se puede llamar al servidor
    cookie = 'sesion'
    demo = None                # en modo demostración: cuentas de ejemplo que se muestran en la pantalla de entrada


AJUSTES = Ajustes()
_DENEGADOS = {}                # IP -> última vez que se anotó un acceso denegado
_ESTATICOS = {}                # archivo -> (fecha, tamaño, tipo, cuerpo, comprimido, etag): se leen del disco solo si cambian
_CUPO = threading.BoundedSemaphore(comun.MAX_CONEXIONES)


class Servidor(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64

    def verify_request(self, request, client_address):
        """Primer filtro: solo responde a las PCs de las redes permitidas (las demás ni siquiera reciben respuesta)."""
        ip = client_address[0]
        if seguridad.ip_permitida(ip, AJUSTES.redes):
            return True
        if time.time() - _DENEGADOS.get(ip, 0) > 600:
            _DENEGADOS[ip] = time.time()
            log.warning('Conexión rechazada de %s (fuera de las redes permitidas).', ip)
            try:
                seguridad.evento('-', 'acceso-denegado', ip, 'IP fuera de las redes permitidas', ip)
            except sqlite3.Error:
                pass
        return False

    def handle_error(self, request, client_address):
        # Errores de red normales (conexión cortada, certificado rechazado por el navegador...): no llenar la consola.
        e = sys.exc_info()[1]
        if not isinstance(e, (OSError, ssl.SSLError)):
            log.error('Error atendiendo a %s: %r', client_address[0], e)


class Manejador(BaseHTTPRequestHandler):
    server_version = 'MapaDeRed'
    sys_version = ''
    timeout = comun.TIEMPO_CONEXION

    def setup(self):
        if isinstance(self.request, ssl.SSLSocket):      # el cifrado se negocia aquí, en el hilo de la conexión
            self.request.settimeout(15)
            self.request.do_handshake()
        super().setup()

    def log_message(self, fmt, *args):
        pass

    # --- respuestas ---
    def cabeceras_seguras(self, propias=()):
        """`propias`: cabeceras que la respuesta trae ya puestas (p. ej. la vista previa de un documento, que se deja mostrar dentro de
        la plataforma) y que por eso no se repiten aquí."""
        for k, v in (('X-Content-Type-Options', 'nosniff'), ('X-Frame-Options', 'DENY'), ('Referrer-Policy', 'no-referrer'),
                     ('Cross-Origin-Opener-Policy', 'same-origin'), ('Cross-Origin-Resource-Policy', 'same-origin'),
                     ('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'),
                     ('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                                                 "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")):
            if k not in propias:
                self.send_header(k, v)
        if AJUSTES.https:
            self.send_header('Strict-Transport-Security', 'max-age=31536000')

    def acepta_gzip(self):
        return 'gzip' in self.headers.get('Accept-Encoding', '')

    def responder(self, codigo, cuerpo, tipo, extra=None, comprimir=False):
        cab = dict(extra or {})
        if comprimir:
            cab['Vary'] = 'Accept-Encoding'
            if len(cuerpo) > 1500 and self.acepta_gzip():     # lo grande viaja comprimido (unas 10 veces menos)
                cuerpo = gzip.compress(cuerpo, 4)
                cab['Content-Encoding'] = 'gzip'
        self.send_response(codigo)
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(cuerpo)))
        if 'Cache-Control' not in cab:                              # quien responde puede imponer la suya (p. ej. «no-store» en descargas)
            self.send_header('Cache-Control', 'no-store' if tipo.startswith('application/json') else 'no-cache')
        self.cabeceras_seguras(cab)
        for k, v in cab.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(cuerpo)

    def json(self, obj, codigo=200, extra=None):
        self.responder(codigo, json.dumps(obj, ensure_ascii=False).encode('utf-8'), 'application/json; charset=utf-8', extra, comprimir=True)

    # --- sesiones ---
    def _cookie(self, token, max_age):
        base = '%s=%s; HttpOnly; SameSite=Strict; Path=/; Max-Age=%d' % (AJUSTES.cookie, token, max_age)
        return base + ('; Secure' if AJUSTES.https else '')

    def usuario_actual(self):
        c = http.cookies.SimpleCookie(self.headers.get('Cookie', ''))
        if AJUSTES.cookie not in c:
            return None
        h = hashlib.sha256(c[AJUSTES.cookie].value.encode()).hexdigest()
        t = time.time()
        with almacen.LOCK:
            f = almacen.DB.execute('SELECT u.*, s.expira, s.creada FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id WHERE s.hash=? AND u.activo=1', (h,)).fetchone()
            if not f:
                return None
            if f['expira'] < t or t - f['creada'] > SESION_MAXIMA:
                almacen.DB.execute('DELETE FROM sesiones WHERE hash=?', (h,))
                return None
            if t + SESION_INACTIVIDAD - f['expira'] > 60:      # se renueva como mucho una vez por minuto (evita escribir en cada petición)
                almacen.DB.execute('UPDATE sesiones SET expira=? WHERE hash=?', (t + SESION_INACTIVIDAD, h))
        u = dict(f)
        u['_hash'] = h
        return u

    def exigir(self, roles=None, permitir_cambio=False):
        u = self.usuario_actual()
        if not u:
            raise Fallo(401, 'Inicia sesión para continuar.')
        if u['debe_cambiar'] and not permitir_cambio:
            raise Fallo(403, 'Debes cambiar tu contraseña antes de continuar.')
        if roles and u['rol'] not in roles:
            raise Fallo(403, 'No tienes permiso para hacer esto.')
        return u

    @staticmethod
    def datos_usuario(u):
        return {'id': u['id'], 'usuario': u['usuario'], 'nombre': u['nombre'], 'rol': u['rol'],
                'debeCambiar': bool(u['debe_cambiar']), 'dosPasos': bool(u['totp_activo']),
                'creaUsuarios': u['rol'] == 'lector' and bool(u['crea_usuarios'])}   # solo el jefe, y solo si el desarrollador se lo activó

    def iniciar_sesion(self, uid):
        token = secrets.token_urlsafe(32)
        t = time.time()
        with almacen.LOCK:
            almacen.DB.execute('DELETE FROM sesiones WHERE expira < ? OR ? - creada > ?', (t, t, SESION_MAXIMA))
            almacen.DB.execute('INSERT INTO sesiones(hash, usuario_id, expira, creada) VALUES(?,?,?,?)',
                               (hashlib.sha256(token.encode()).hexdigest(), uid, t + SESION_INACTIVIDAD, t))
        return {'Set-Cookie': self._cookie(token, SESION_MAXIMA)}

    # --- entrada ---
    def desde(self):
        return self.client_address[0]

    def leer_json(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            raise Fallo(400, 'Solicitud inválida.') from None
        if n < 0 or n > MAX_CUERPO:
            raise Fallo(413, 'El envío es demasiado grande.')
        try:
            d = json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            raise Fallo(400, 'Formato inválido.') from None
        if not isinstance(d, dict):
            raise Fallo(400, 'Formato inválido.')
        return d

    def host_valido(self):
        """Evita ataques de «DNS rebinding»: solo se atiende a direcciones IP o a los nombres de este servidor."""
        host = (self.headers.get('Host') or '').strip().lower()
        nombre = host[1:host.index(']')] if host.startswith('[') and ']' in host else host.rsplit(':', 1)[0] if host.count(':') == 1 else host
        try:
            ipaddress.ip_address(nombre.strip('[]'))
            return True
        except ValueError:
            return nombre in AJUSTES.hosts

    def verificar_origen(self):
        if self.headers.get('X-Red') != '1':
            raise Fallo(403, 'Solicitud no permitida.')
        origen = self.headers.get('Origin')
        if origen and urlparse(origen).netloc != self.headers.get('Host'):
            raise Fallo(403, 'Solicitud no permitida.')
        if self.headers.get('Sec-Fetch-Site') not in (None, 'same-origin', 'none'):
            raise Fallo(403, 'Solicitud no permitida.')

    def do_GET(self):
        self.despachar('GET')

    def do_POST(self):
        self.despachar('POST')

    def despachar(self, metodo):
        if not _CUPO.acquire(blocking=False):
            return self.json({'error': 'El servidor está muy ocupado. Intenta de nuevo en unos segundos.'}, 503)
        try:
            if not self.host_valido():
                raise Fallo(421, 'Dirección no reconocida. Entra usando la dirección que te dio el administrador.')
            ruta = urlparse(self.path)
            if ruta.path.startswith('/api/'):
                if metodo == 'POST':
                    self.verificar_origen()
                self.api(metodo, ruta.path[5:].strip('/'), parse_qs(ruta.query))
            elif metodo == 'GET':
                self.estatico(ruta.path)
            else:
                raise Fallo(405, 'Método no permitido.')
        except Fallo as e:
            self.json(dict({'error': e.mensaje}, **e.extra), e.codigo)
        except (BrokenPipeError, ConnectionResetError, TimeoutError, ssl.SSLError):
            pass
        except Exception:  # el log guarda el error completo (archivo y línea); el navegador no ve detalles internos
            log.exception('Error interno atendiendo %s', self.path[:80])
            self.json({'error': 'Algo falló en el servidor. Intenta de nuevo; si se repite, avisa al administrador.'}, 500)
        finally:
            _CUPO.release()

    def service_worker(self):
        """El «trabajador» que deja la página disponible sin conexión. Se arma al pedirlo: lleva la lista de archivos de web/ y una versión
        que cambia sola cuando cambia cualquiera de ellos (así los equipos en campo se actualizan al volver a la red)."""
        archivos = sorted(p for p in WEB.rglob('*') if p.is_file() and p.name != 'sw.js' and not p.name.startswith(('_', '.'))
                          and p.relative_to(WEB).parts[:2] not in (('lib', 'pdfjs'), ('lib', 'mammoth')))   # vistas previas de Documentos: necesitan el servidor
        huella = hashlib.sha256()
        for p in archivos:
            st = p.stat()
            huella.update(('%s|%d|%d;' % (p.relative_to(WEB), st.st_mtime_ns, st.st_size)).encode())
        lista = ['/'] + ['/' + str(p.relative_to(WEB)) for p in archivos]
        plantilla = (WEB / 'sw.js').read_text(encoding='utf-8')
        texto = plantilla.replace('/*VERSION*/', huella.hexdigest()[:16]).replace('/*ARCHIVOS*/', json.dumps(lista))
        self.responder(200, texto.encode(), 'text/javascript; charset=utf-8', {'Service-Worker-Allowed': '/'})

    def estatico(self, ruta):
        if ruta == '/sw.js':
            return self.service_worker()
        rel = 'index.html' if ruta in ('', '/') else ruta.lstrip('/')
        archivo = (WEB / rel).resolve()
        if WEB not in archivo.parents or not archivo.is_file():
            raise Fallo(404, 'No encontrado.')
        st = archivo.stat()
        c = _ESTATICOS.get(archivo)
        if not c or c[0] != st.st_mtime_ns or c[1] != st.st_size:
            cuerpo = archivo.read_bytes()
            tipo = mimetypes.guess_type(str(archivo))[0] or 'application/octet-stream'
            if tipo in ('text/javascript', 'application/javascript'):
                tipo = 'text/javascript; charset=utf-8'
            elif tipo.startswith('text/'):
                tipo += '; charset=utf-8'
            texto = tipo.startswith(('text/', 'image/svg'))
            c = (st.st_mtime_ns, st.st_size, tipo, cuerpo, gzip.compress(cuerpo, 6) if texto and len(cuerpo) > 1024 else None, '"%x-%x"' % (st.st_mtime_ns, st.st_size))
            _ESTATICOS[archivo] = c
        _, _, tipo, cuerpo, comprimido, etag = c
        if self.headers.get('If-None-Match') == etag:           # el navegador ya tiene esta versión: no se vuelve a enviar
            self.send_response(304)
            self.send_header('ETag', etag)
            self.send_header('Cache-Control', 'no-cache')
            self.cabeceras_seguras()
            self.end_headers()
            return
        extra = {'ETag': etag, 'Vary': 'Accept-Encoding'}
        if comprimido and self.acepta_gzip():
            cuerpo, extra['Content-Encoding'] = comprimido, 'gzip'
        self.responder(200, cuerpo, tipo, extra)

    # --- API ---
    def api(self, metodo, ruta, q):
        if metodo == 'GET':
            if ruta == 'estado':
                return self.json({'configurado': almacen.numero_usuarios() > 0, 'version': VERSION, 'https': AJUSTES.https, 'demo': AJUSTES.demo, 'plataforma': PLATAFORMA})
            if ruta == 'yo':
                return self.json(self.datos_usuario(self.exigir(permitir_cambio=True)))
            if ruta == 'datos':
                self.exigir()
                try:
                    desde = int(q.get('desde', ['0'])[0])
                except ValueError:
                    raise Fallo(400, 'Parámetro inválido.') from None
                return self.responder(200, datos.leer_datos(desde), 'application/json; charset=utf-8', comprimir=True)
            if ruta == 'historial':
                self.exigir()
                return self.json(datos.leer_historial(q))
            if ruta == 'usuarios':
                u = self.exigir(('admin', 'lector'))
                with almacen.LOCK:
                    if u['rol'] == 'admin':       # el desarrollador ve todo, incluida la bitácora de seguridad
                        f = almacen.DB.execute('SELECT id, usuario, nombre, rol, activo, debe_cambiar, creado, ultimo_ingreso, totp_activo, crea_usuarios FROM usuarios ORDER BY nombre').fetchall()
                        ev = almacen.DB.execute('SELECT t, actor, accion, objetivo, detalle, desde FROM eventos ORDER BY id DESC LIMIT 80').fetchall()
                    else:                         # el jefe ve quién forma el equipo y cuándo entró, pero nada de seguridad (dos pasos, accesos fallidos, IPs)
                        f = almacen.DB.execute('SELECT id, usuario, nombre, rol, activo, debe_cambiar, creado, ultimo_ingreso FROM usuarios ORDER BY nombre').fetchall()
                        ev = []
                extra = {'ultimoRespaldo': almacen.ultimo_respaldo()} if u['rol'] == 'admin' else {}
                return self.json({'usuarios': [dict(x) for x in f], 'eventos': [dict(x) for x in ev], **extra})
            if ruta == 'respaldo':
                u = self.exigir(('admin',))
                evento(u['usuario'], 'respaldo-descargado', '', '', self.desde())
                return self.json(datos.respaldo_completo(), extra={'Content-Disposition': 'attachment; filename="respaldo-mapa-de-red-%s.json"' % datetime.now().strftime('%Y-%m-%d')})
            if ruta == 'documentos' or ruta.startswith('documentos/'):
                return self.documentos_ver(ruta[11:], q)
            raise Fallo(404, 'No encontrado.')

        cuerpo = self.leer_json()
        if ruta == 'configurar':
            return self.configurar(cuerpo)
        if ruta == 'login':
            return self.login(cuerpo)
        if ruta == 'logout':
            u = self.usuario_actual()
            if u:
                with almacen.LOCK:
                    almacen.DB.execute('DELETE FROM sesiones WHERE hash=?', (u['_hash'],))
                evento(u['usuario'], 'sesion-cerrada', '', '', self.desde())
            return self.json({'ok': True}, extra={'Set-Cookie': self._cookie('', 0)})
        if ruta == 'cambiar-clave':
            return self.cambiar_clave(self.exigir(permitir_cambio=True), cuerpo)
        if ruta == 'verificar-clave':
            return self.verificar_clave(self.exigir(), cuerpo)
        if ruta == 'cambios':
            return self.json(datos.aplicar_cambios(self.exigir(), cuerpo))
        if ruta.startswith('2fa/'):
            return self.dos_pasos(self.exigir(), ruta[4:], cuerpo)
        if ruta == 'usuarios':
            return self.crear_usuario(self.exigir(('admin', 'lector')), cuerpo)
        m = re.fullmatch(r'usuarios/(\d+)', ruta)
        if m:
            return self.editar_usuario(self.exigir(('admin',)), int(m.group(1)), cuerpo)
        if ruta == 'documentos' or ruta.startswith('documentos/'):
            return self.documentos_cambiar(ruta[11:], cuerpo)
        raise Fallo(404, 'No encontrado.')

    # --- documentos (el almacén está en archivos.py, que también decide quién puede qué: dueño, compartido o desarrollador) ---
    # Toda cuenta tiene su espacio, como en la página original: sube, organiza en carpetas y comparte lo suyo. El desarrollador hace de
    # SuperAdmin (ve y administra lo de todos). Cada acción queda en la bitácora del módulo (no en la de seguridad, para no llenarla).
    @staticmethod
    def _quien(u):
        return {'id': u['id'], 'nombre': u['nombre'], 'admin': u['rol'] == 'admin'}

    @staticmethod
    def _version(q):
        v = q.get('version', [None])[0]
        if v is None:
            return None
        if not v.isdigit():
            raise Fallo(400, 'Versión inválida.')
        return int(v)

    @staticmethod
    def _contenido(c):
        try:
            return base64.b64decode(str(c.get('contenido', '')), validate=True)
        except ValueError:
            raise Fallo(400, 'El archivo llegó dañado. Vuelve a intentarlo.') from None

    @staticmethod
    def _id_carpeta(valor):
        """None o '' = la raíz («Mis documentos»); si no, un número."""
        if valor in (None, '', 0, '0'):
            return None
        if not str(valor).isdigit():
            raise Fallo(400, 'Carpeta inválida.')
        return int(valor)

    def documentos_ver(self, sub, q):
        u = self.exigir()
        yo, uno = self._quien(u), (lambda k: q.get(k, [''])[0])
        todos = uno('todos') == '1' and yo['admin']
        if not sub:
            if any(uno(k).strip() for k in ('q', 'tipo', 'desde', 'hasta')):
                datos_ = {'buscar': archivos.buscar(yo, uno('q'), todos, self._id_carpeta(uno('carpeta')), uno('tipo'), uno('desde'), uno('hasta'))}
            else:
                datos_ = archivos.listar(yo, self._id_carpeta(uno('carpeta')), todos)
            datos_.update(resumen=archivos.resumen(yo, todos), max=archivos.MAX_ARCHIVO, tipos=sorted(archivos.TIPOS), legible=archivos.LEGIBLE)
            return self.json(datos_)
        if sub == 'compartidos':
            return self.json({'archivos': archivos.compartidos_conmigo(yo), 'resumen': archivos.resumen(yo)})
        if sub == 'papelera':
            return self.json({'lotes': archivos.papelera(yo)})
        if sub == 'personas':
            return self.json({'personas': archivos.personas(yo)})
        if sub == 'carpetas':
            return self.json({'carpetas': archivos.todas_mis_carpetas(yo, self._id_carpeta(uno('dueno')))})
        if sub in ('actividad', 'actividad/pdf'):
            filtros = {k: uno(k) for k in ('u', 'a', 'desde', 'hasta', 'q')}
            if sub == 'actividad':
                try:
                    pagina = int(uno('p') or 1)
                except ValueError:
                    raise Fallo(400, 'Página inválida.') from None
                r = archivos.actividad(yo, filtros, pagina)
                r['acciones'] = archivos.ACCIONES
                if yo['admin']:
                    with almacen.LOCK:
                        r['usuarios'] = [dict(f) for f in almacen.DB.execute('SELECT id, nombre FROM usuarios ORDER BY nombre COLLATE NOCASE')]
                return self.json(r)
            return self.bitacora_pdf(yo, {} if uno('todo') == '1' else filtros, uno('todo') == '1')
        m = re.fullmatch(r'([0-9a-f]{32})(?:/(descargar|vista))?', sub)
        if not m:
            raise Fallo(404, 'No encontrado.')
        if not m.group(2):
            d = archivos.ver(yo, m.group(1))
            if uno('abrir') == '1':
                archivos.registrar(yo, 'ARCHIVO_VISTO', '«%s»' % d['nombre'], d['id'], self.desde())
            return self.json(d)
        version = self._version(q)
        contenido, nombre, _, v = archivos.abrir_para_descargar(yo, m.group(1), version)
        if m.group(2) == 'vista':
            return self.responder(200, contenido, 'application/octet-stream', archivos.cabeceras_vista())
        archivos.registrar(yo, 'ARCHIVO_DESCARGADO', '«%s»%s' % (nombre, ' (versión %d)' % v if version else ''), m.group(1), self.desde())
        return self.responder(200, contenido, 'application/octet-stream', archivos.cabeceras_descarga(nombre))

    def bitacora_pdf(self, yo, filtros, todo):
        from . import informe_pdf
        filas, cortado, desc = archivos.actividad_para_exportar(yo, filtros)
        hora = lambda t: datetime.strptime(t, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=comun.UTC).astimezone(comun.ZONA).strftime('%d/%m/%Y %H:%M')
        alcance = ('Todo el historial' + ('' if yo['admin'] else ' (solo tu actividad)')) if todo else 'Filtrado: ' + desc
        datos_ = informe_pdf.tabla(
            'Bitácora del Gestor de documentos',
            ['%s · %s · Generado por %s el %s' % (PLATAFORMA['nombre'], PLATAFORMA['area'], yo['nombre'], datetime.now(comun.ZONA).strftime('%d/%m/%Y %H:%M')),
             '%s · %d registro(s)%s' % (alcance, len(filas), ' (se muestran los 10 000 más recientes)' if cortado else '')],
            [('Fecha', 92), ('Persona', 120), ('Acción', 120), ('Detalle', 340), ('Desde (IP)', 90)],
            [[hora(f['t']), f['usuario'] or '-', archivos.ACCIONES.get(f['accion'], f['accion']), f['detalle'] or '', f['desde'] or ''] for f in filas],
            '%s · %s · Bitácora del Gestor de documentos' % (PLATAFORMA['nombre'], PLATAFORMA['area']), 'No hay registros para exportar.')
        archivos.registrar(yo, 'BITACORA_EXPORTADA', '%s: %d registro(s) en PDF' % ('Todo el historial' if todo else 'Filtrado', len(filas)), None, self.desde())
        return self.responder(200, datos_, 'application/pdf', {'Content-Disposition': 'attachment; filename="bitacora-documentos-%s.pdf"' % datetime.now(comun.ZONA).strftime('%Y-%m-%d_%H%M'),
                                                               'Cache-Control': 'no-store'})

    def documentos_cambiar(self, sub, c):
        u = self.exigir()
        yo, desde = self._quien(u), self.desde()
        anotar = lambda accion, detalle, aid=None: archivos.registrar(yo, accion, detalle, aid, desde)
        if sub == '':                                                 # subir un documento
            d = archivos.subir(yo, self._id_carpeta(c.get('carpetaId')), c.get('nombre'), self._contenido(c), c.get('nota', ''))
            anotar('ARCHIVO_SUBIDO', '«%s» (%s)' % (d['nombre'], _tam(d['versiones'][0]['tamano'])), d['id'])
            return self.json(d)
        if sub == 'carpetas':
            r = archivos.crear_carpeta(yo, c.get('nombre'), self._id_carpeta(c.get('padreId')))
            anotar('CARPETA_CREADA', '«%s»' % r['nombre'])
            return self.json(r)
        m = re.fullmatch(r'carpetas/(\d+)', sub)
        if m:
            cid, accion = int(m.group(1)), c.get('accion')
            if accion == 'renombrar':
                viejo, nuevo = archivos.renombrar_carpeta(yo, cid, c.get('nombre'))
                anotar('CARPETA_RENOMBRADA', '«%s» → «%s»' % (viejo, nuevo))
            elif accion == 'mover':
                anotar('CARPETA_MOVIDA', '«%s»' % archivos.mover_carpeta(yo, cid, self._id_carpeta(c.get('destinoId'))))
            elif accion == 'quitar':
                nombre, subc, docs = archivos.quitar_carpeta(yo, cid)
                anotar('CARPETA_ELIMINADA', '«%s» con %d subcarpeta(s) y %d documento(s)' % (nombre, subc, docs))
            else:
                raise Fallo(400, 'Acción inválida.')
            return self.json({'ok': True})
        m = re.fullmatch(r'papelera/(\d+)', sub)
        if m:
            nombre, tipo, a_raiz = archivos.restaurar(yo, int(m.group(1)))
            anotar('RESTAURADO', '%s «%s»%s' % ('Carpeta' if tipo == 'carpeta' else 'Archivo', nombre, ' (a «Mis documentos»: su carpeta ya no estaba)' if a_raiz else ''))
            return self.json({'ok': True, 'aRaiz': a_raiz})
        if not re.fullmatch(r'[0-9a-f]{32}', sub):
            raise Fallo(404, 'No encontrado.')
        aid, accion = sub, c.get('accion')
        if accion in ('reemplazar', 'texto'):
            try:
                version = int(c.get('version'))
            except (TypeError, ValueError):
                raise Fallo(400, 'Falta la versión que tenías en pantalla. Recarga la página.') from None
            if accion == 'reemplazar':
                d = archivos.reemplazar(yo, aid, version, c.get('nombre'), self._contenido(c), c.get('nota', ''))
                anotar('NUEVA_VERSION', '«%s» (versión %d)' % (d['nombre'], d['version']), aid)
            else:
                d = archivos.guardar_texto(yo, aid, version, c.get('texto'), c.get('nota', ''))
                anotar('TEXTO_EDITADO', '«%s» (versión %d)' % (d['nombre'], d['version']), aid)
            return self.json(d)
        if accion == 'renombrar':
            viejo, nuevo = archivos.renombrar(yo, aid, c.get('nombre'))
            anotar('ARCHIVO_RENOMBRADO', '«%s» → «%s»' % (viejo, nuevo), aid)
        elif accion == 'mover':
            anotar('ARCHIVO_MOVIDO', '«%s»' % archivos.mover(yo, aid, self._id_carpeta(c.get('carpetaId'))), aid)
        elif accion == 'quitar':
            anotar('ARCHIVO_ELIMINADO', '«%s»' % archivos.quitar(yo, aid), aid)
            return self.json({'ok': True})
        elif accion in ('compartir', 'dejar-de-compartir'):
            try:
                uid = int(c.get('usuarioId'))
            except (TypeError, ValueError):
                raise Fallo(400, 'Elige con quién.') from None
            if accion == 'compartir':
                nombre, con = archivos.compartir(yo, aid, uid, c.get('permiso'))
                anotar('COMPARTIDO', '«%s» con %s (%s)' % (nombre, con, 'puede editar' if c.get('permiso') == 'editar' else 'solo ver'), aid)
            else:
                nombre, con = archivos.dejar_de_compartir(yo, aid, uid)
                anotar('COMPARTIDO_QUITADO', '«%s» con %s' % (nombre, con), aid)
        else:
            raise Fallo(400, 'Acción inválida.')
        return self.json(archivos.ver(yo, aid))

    # --- cuentas ---
    @staticmethod
    def validar_usuario(usuario, nombre):
        if not re.fullmatch(r'[A-Za-z0-9._-]{3,30}', usuario):
            raise Fallo(400, 'El usuario debe tener de 3 a 30 letras, números, punto, guion o guion bajo (sin espacios).')
        if not (2 <= len(nombre) <= 80):
            raise Fallo(400, 'Escribe el nombre de la persona (de 2 a 80 caracteres).')

    def configurar(self, c):
        if almacen.numero_usuarios() > 0:
            raise Fallo(403, 'El sistema ya está configurado.')
        if self.desde() not in ('127.0.0.1', '::1'):
            raise Fallo(403, 'La primera configuración solo se puede hacer desde la PC donde corre el servidor.')
        usuario, nombre, clave = str(c.get('usuario', '')).strip(), str(c.get('nombre', '')).strip(), c.get('clave')
        self.validar_usuario(usuario, nombre)
        seguridad.validar_clave(clave, usuario, nombre)
        sal, h = seguridad.hash_clave(clave)
        with almacen.LOCK:
            cur = almacen.DB.execute('INSERT INTO usuarios(usuario, nombre, rol, sal, clave, debe_cambiar, creado) VALUES(?,?,?,?,?,0,?)',
                                     (usuario, nombre, 'admin', sal, h, ahora()))
        evento(usuario, 'administrador-creado', usuario, 'primera configuración', self.desde())
        return self.json({'ok': True}, extra=self.iniciar_sesion(cur.lastrowid))

    def login(self, c):
        usuario, clave, codigo = str(c.get('usuario', '')).strip()[:60], str(c.get('clave', '')), str(c.get('codigo', '')).strip()
        desde = self.desde()
        if LIMITADOR.bloqueado(desde, usuario):
            raise Fallo(429, 'Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.')
        with almacen.LOCK:
            f = almacen.DB.execute('SELECT * FROM usuarios WHERE usuario=?', (usuario,)).fetchone()
        sal, esperado = (f['sal'], f['clave']) if f else (seguridad.SAL_FALSA, seguridad.CLAVE_FALSA)
        ok = seguridad.clave_correcta(clave, sal, esperado) and f is not None and f['activo'] == 1
        if not ok:
            LIMITADOR.fallo(desde, usuario)
            evento(usuario, 'acceso-fallido', usuario, 'contraseña incorrecta o cuenta desactivada', desde)
            raise Fallo(401, 'Usuario o contraseña incorrectos.')
        if f['totp_activo']:
            if not codigo:
                raise Fallo(401, 'Escribe el código de 6 dígitos de tu aplicación de autenticación.', {'requiere2fa': True})
            paso = seguridad.verificar_totp(f['totp_secreto'], codigo, f['totp_ultimo'])
            if paso is None:
                LIMITADOR.fallo(desde, usuario)
                evento(usuario, 'acceso-fallido', usuario, 'código de dos pasos incorrecto', desde)
                raise Fallo(401, 'El código no es correcto o ya se usó. Espera al siguiente código e inténtalo de nuevo.', {'requiere2fa': True})
            with almacen.LOCK:
                almacen.DB.execute('UPDATE usuarios SET totp_ultimo=? WHERE id=?', (paso, f['id']))
        LIMITADOR.exito(desde, usuario)
        with almacen.LOCK:
            almacen.DB.execute('UPDATE usuarios SET ultimo_ingreso=? WHERE id=?', (ahora(), f['id']))
        evento(usuario, 'acceso-correcto', usuario, 'con dos pasos' if f['totp_activo'] else '', desde)
        return self.json({'usuario': self.datos_usuario(f)}, extra=self.iniciar_sesion(f['id']))

    def verificar_clave(self, u, c):
        """Comprueba la contraseña de quien ya tiene sesión (sirve para preparar una laptop para campo: la copia local se cifra con ella)."""
        if LIMITADOR.bloqueado(self.desde(), u['usuario']):
            raise Fallo(429, 'Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.')
        if not seguridad.clave_correcta(str(c.get('clave', '')), u['sal'], u['clave']):
            LIMITADOR.fallo(self.desde(), u['usuario'])
            evento(u['usuario'], 'verificacion-clave-fallida', u['usuario'], 'al preparar el modo campo', self.desde())
            raise Fallo(401, 'La contraseña no es correcta.')
        LIMITADOR.exito(self.desde(), u['usuario'])
        if c.get('motivo') == 'preparar':
            evento(u['usuario'], 'copia-campo-preparada', u['usuario'], 'copia cifrada en una laptop', self.desde())
        return self.json({'ok': True})

    def cambiar_clave(self, u, c):
        actual, nueva = str(c.get('actual', '')), c.get('nueva')
        if LIMITADOR.bloqueado(self.desde(), u['usuario']):
            raise Fallo(429, 'Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.')
        if not seguridad.clave_correcta(actual, u['sal'], u['clave']):
            LIMITADOR.fallo(self.desde(), u['usuario'])
            evento(u['usuario'], 'cambio-clave-fallido', u['usuario'], 'contraseña actual incorrecta', self.desde())
            raise Fallo(401, 'La contraseña actual no es correcta.')
        seguridad.validar_clave(nueva, u['usuario'], u['nombre'])
        if seguridad.clave_correcta(nueva, u['sal'], u['clave']):
            raise Fallo(400, 'La contraseña nueva debe ser distinta de la actual.')
        sal, h = seguridad.hash_clave(nueva)
        with almacen.LOCK:
            almacen.DB.execute('UPDATE usuarios SET sal=?, clave=?, debe_cambiar=0 WHERE id=?', (sal, h, u['id']))
            almacen.DB.execute('DELETE FROM sesiones WHERE usuario_id=? AND hash<>?', (u['id'], u['_hash']))
        evento(u['usuario'], 'clave-cambiada', u['usuario'], '', self.desde())
        return self.json({'ok': True})

    def dos_pasos(self, u, accion, c):
        if accion == 'iniciar':
            if u['totp_activo']:
                raise Fallo(409, 'La verificación en dos pasos ya está activa.')
            secreto = seguridad.generar_secreto()
            with almacen.LOCK:
                almacen.DB.execute('UPDATE usuarios SET totp_secreto=?, totp_activo=0, totp_ultimo=0 WHERE id=?', (secreto, u['id']))
            return self.json({'secreto': secreto, 'uri': seguridad.uri_totp(secreto, u['usuario'])})
        if accion == 'activar':
            if u['totp_activo'] or not u['totp_secreto']:
                raise Fallo(409, 'Primero inicia la configuración.')
            paso = seguridad.verificar_totp(u['totp_secreto'], c.get('codigo'))
            if paso is None:
                raise Fallo(400, 'El código no es correcto. Revisa que la hora del teléfono sea la correcta e inténtalo de nuevo.')
            with almacen.LOCK:
                almacen.DB.execute('UPDATE usuarios SET totp_activo=1, totp_ultimo=? WHERE id=?', (paso, u['id']))
                almacen.DB.execute('DELETE FROM sesiones WHERE usuario_id=? AND hash<>?', (u['id'], u['_hash']))
            evento(u['usuario'], '2fa-activado', u['usuario'], '', self.desde())
            return self.json({'ok': True})
        if accion == 'desactivar':
            if not u['totp_activo']:
                raise Fallo(409, 'La verificación en dos pasos no está activa.')
            if not seguridad.clave_correcta(str(c.get('clave', '')), u['sal'], u['clave']):
                LIMITADOR.fallo(self.desde(), u['usuario'])
                raise Fallo(401, 'La contraseña no es correcta.')
            if seguridad.verificar_totp(u['totp_secreto'], c.get('codigo'), u['totp_ultimo']) is None:
                raise Fallo(400, 'El código no es correcto.')
            with almacen.LOCK:
                almacen.DB.execute('UPDATE usuarios SET totp_activo=0, totp_secreto=NULL, totp_ultimo=0 WHERE id=?', (u['id'],))
            evento(u['usuario'], '2fa-desactivado', u['usuario'], '', self.desde())
            return self.json({'ok': True})
        raise Fallo(404, 'No encontrado.')

    def crear_usuario(self, admin, c):
        """El desarrollador crea cuentas de cualquier tipo. El jefe, solo si el desarrollador se lo activó, y solo de tipo Usuario."""
        usuario, nombre, rol = str(c.get('usuario', '')).strip(), str(c.get('nombre', '')).strip(), c.get('rol')
        if admin['rol'] != 'admin':
            if not admin['crea_usuarios']:
                raise Fallo(403, 'Tu cuenta no tiene permiso para crear usuarios. Pídeselo al desarrollador.')
            if rol != 'tecnico':
                raise Fallo(403, 'Solo puedes crear usuarios normales. Las cuentas de jefe o de desarrollador las crea el desarrollador.')
        self.validar_usuario(usuario, nombre)
        if rol not in ROLES:
            raise Fallo(400, 'Rol inválido.')
        codigo = seguridad.codigo_temporal()
        sal, h = seguridad.hash_clave(codigo)
        try:
            with almacen.LOCK:
                almacen.DB.execute('INSERT INTO usuarios(usuario, nombre, rol, sal, clave, debe_cambiar, creado) VALUES(?,?,?,?,?,1,?)',
                                   (usuario, nombre, rol, sal, h, ahora()))
        except sqlite3.IntegrityError:
            raise Fallo(409, 'Ya existe un usuario con ese nombre de acceso.') from None
        evento(admin['usuario'], 'usuario-creado', usuario, 'rol %s%s' % (rol, '' if admin['rol'] == 'admin' else ' (creado por el jefe)'), self.desde())
        return self.json({'codigo': codigo})

    def editar_usuario(self, admin, uid, c):
        accion = c.get('accion')
        with almacen.LOCK:
            db = almacen.DB
            f = db.execute('SELECT * FROM usuarios WHERE id=?', (uid,)).fetchone()
            if not f:
                raise Fallo(404, 'No existe ese usuario.')
            admins = db.execute("SELECT COUNT(*) FROM usuarios WHERE rol='admin' AND activo=1").fetchone()[0]
            es_ultimo = f['rol'] == 'admin' and f['activo'] == 1 and admins <= 1
            if accion == 'reiniciar':
                codigo = seguridad.codigo_temporal()
                sal, h = seguridad.hash_clave(codigo)
                db.execute('UPDATE usuarios SET sal=?, clave=?, debe_cambiar=1 WHERE id=?', (sal, h, uid))
                db.execute('DELETE FROM sesiones WHERE usuario_id=?', (uid,))
                evento(admin['usuario'], 'clave-reiniciada', f['usuario'], '', self.desde())
                return self.json({'codigo': codigo})
            if accion in ('desactivar', 'activar'):
                if accion == 'desactivar' and (uid == admin['id'] or es_ultimo):
                    raise Fallo(400, 'No puedes desactivar tu propia cuenta ni al último administrador.')
                db.execute('UPDATE usuarios SET activo=? WHERE id=?', (1 if accion == 'activar' else 0, uid))
                db.execute('DELETE FROM sesiones WHERE usuario_id=?', (uid,))
                evento(admin['usuario'], 'usuario-' + ('activado' if accion == 'activar' else 'desactivado'), f['usuario'], '', self.desde())
                return self.json({'ok': True})
            if accion == 'rol':
                rol = c.get('rol')
                if rol not in ROLES:
                    raise Fallo(400, 'Rol inválido.')
                if rol != 'admin' and (uid == admin['id'] or es_ultimo):
                    raise Fallo(400, 'No puedes quitarte el rol de administrador ni al último administrador.')
                db.execute('UPDATE usuarios SET rol=?, crea_usuarios=0 WHERE id=?', (rol, uid))   # al cambiar de rol se pierde el permiso de crear usuarios
                db.execute('DELETE FROM sesiones WHERE usuario_id=?', (uid,))
                evento(admin['usuario'], 'rol-cambiado', f['usuario'], '%s → %s' % (f['rol'], rol), self.desde())
                return self.json({'ok': True})
            if accion == 'crea-usuarios':
                if f['rol'] != 'lector':
                    raise Fallo(400, 'Ese permiso solo se le puede dar a una cuenta de jefe.')
                valor = 1 if c.get('valor') is True else 0
                db.execute('UPDATE usuarios SET crea_usuarios=? WHERE id=?', (valor, uid))
                evento(admin['usuario'], 'permiso-crear-usuarios', f['usuario'], 'activado' if valor else 'quitado', self.desde())
                return self.json({'ok': True})
            if accion == 'reiniciar-2fa':
                db.execute('UPDATE usuarios SET totp_activo=0, totp_secreto=NULL, totp_ultimo=0 WHERE id=?', (uid,))
                db.execute('DELETE FROM sesiones WHERE usuario_id=?', (uid,))
                evento(admin['usuario'], '2fa-reiniciado', f['usuario'], '', self.desde())
                return self.json({'ok': True})
        raise Fallo(400, 'Acción inválida.')


def _tam(n):
    return '%.1f MB' % (n / 1048576) if n >= 1048576 else '%d KB' % round(n / 1024) if n >= 1024 else '%d B' % n


def crear_servidor(host, puerto, https=False, contexto_tls=None, redes=(), nombres=(), demo=None):
    """Prepara el servidor con sus protecciones. Devuelve el objeto listo para serve_forever()."""
    AJUSTES.https = bool(https)
    AJUSTES.demo = demo
    AJUSTES.cookie = '__Host-sesion' if https else 'sesion'      # __Host- obliga al navegador a aceptarla solo por HTTPS y del mismo sitio
    AJUSTES.redes = list(redes)
    AJUSTES.hosts = {'localhost', socket.gethostname().lower()} | {str(n).lower() for n in nombres}
    srv = Servidor((host, puerto), Manejador)
    if https:
        srv.socket = contexto_tls.wrap_socket(srv.socket, server_side=True, do_handshake_on_connect=False)
    return srv
