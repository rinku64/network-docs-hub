# Arquitectura (para quien mantiene el programa)

## Vista general
```
 Navegador (web/)  ──HTTPS──▶  servidor.py  ──▶  datos/red.db (SQLite)
  HTML + JS sin                  (Python,           datos/respaldos/
  dependencias                    solo librería      datos/certificado/
                                  estándar)          datos/servidor.log
```
- **Sin instalaciones:** el servidor usa solo la librería estándar de Python; la página usa dos librerías incluidas en `web/lib/` (SheetJS para Excel y qrcode-generator para el QR), por lo que funciona sin internet. Esas librerías son pesadas (casi 1 MB) y **se cargan solo cuando se usan** (al importar o exportar a Excel, o al activar los dos pasos), así que la página inicial pesa unos 120 KB.
- **Una sola base de datos** SQLite. Todo acceso pasa por un cerrojo (`almacen.LOCK`).

## Carpetas
| Ruta | Contenido |
|---|---|
| `servidor.py` | Punto de entrada. |
| `mapa_red/comun.py` | Constantes, configuración, registro de mensajes, `Fallo` (errores para el usuario). |
| `mapa_red/almacen.py` | Esquema SQLite, migraciones, respaldos. |
| `mapa_red/seguridad.py` | Contraseñas (scrypt), TOTP, límite de intentos, redes permitidas, bitácora. |
| `mapa_red/datos.py` | Guardar y leer sedes/VLANs/switches/IPs, historial, respaldo completo. |
| `mapa_red/tls.py` | Autoridad y certificado propios, contexto TLS. |
| `mapa_red/web.py` | Servidor HTTP: rutas de la API, sesiones, cabeceras, protecciones. |
| `mapa_red/cli.py` | Opciones de arranque y comandos de administración. |
| `web/index.html`, `web/css/` | Estructura y estilos (el logo es un icono de red en SVG dentro del HTML: `.logo-red`). |
| `web/lib/fuentes/` | Tipografías Inter y JetBrains Mono, incluidas para que funcione sin internet. |
| `web/js/db.js` | Reglas de los datos (sin guardar nada). |
| `web/js/parser.js` | Lee los Excel «Direccionamiento IP» y los traduce. |
| `web/js/api.js` | Comunicación con el servidor y **sincronización**. |
| `web/js/plataforma.js` | La plataforma: entrada, menú lateral, barra superior, inicio, ajustes, usuarios, rutas y acciones compartidas (`window.Plataforma`). |
| `web/js/mapa.js` | Módulo Mapa de red: sus pantallas y acciones, bajo las rutas `#/mapa/…`. |
| `web/js/subredes.js` | Módulo Calculadora de subredes (`#/herramientas/subredes`). |
| `web/js/comandos-datos.js` | Catálogo de la guía de comandos (solo datos: secciones, bloques, avisos). Para otra marca o modelo se agrega otro catálogo con la misma forma. |
| `web/js/comandos-gen.js` | Generador de configuración y comandos de puerto, sin pantalla (por eso se prueba aparte): análisis y avisos, bloques cortos, datos del Mapa. |
| `web/js/comandos.js` | Pantallas del módulo Comandos de switches (`#/comandos`, `#/comandos/configurar[/<switch>]`). Todo se calcula en el navegador; las contraseñas viven solo en memoria y se borran al cerrar sesión (`detener`). |
| `web/js/tema.js`, `web/js/arranque.js` | Modo claro/oscuro antes de pintar; encender la plataforma cuando todo cargó. |
| `pruebas/` | Pruebas automáticas (`python3 pruebas/ejecutar.py`) y medición de rendimiento (`python3 pruebas/rendimiento.py`). |
| `despliegue/` | Archivos para arranque automático. |
| `docs/` | Esta documentación. |
| `datos/` | Se crea sola. **No se sube a ningún repositorio.** |

## Modelo de datos
Cuatro colecciones, cada registro es un JSON con `id`:

- `sedes` — `{id, nombre}`
- `vlans` — `{id: "<sede>-<número>", sedeId, numero, nombre, subred}`
- `switches` — `{id: "<sede>--<nombre>", sedeId, nombre, descripcion, ubicacion, tipoPuertos (Fa|Gi|mixto|""), cantidad, modelo, ipGestion}`
- `ips` — `{id: "<sede>|<ip>", ip, vlanId, sedeId, estado, tipo, nombre, inventario, departamento, ubicacion, estacion, responsable, switchId, puerto, puertoCrudo, ipAnterior, fecha, nota, updatedAt}`

La IP se identifica por **sede + dirección** porque cada sede es una red aparte y las mismas direcciones pueden repetirse entre sedes. Dentro de una sede no hay repetidas.

Tablas SQLite: `registros(col, id, datos, rev, borrado)`, `usuarios`, `sesiones`, `historial`, `eventos` (bitácora de seguridad), `meta`.

## Sincronización entre usuarios (`web/js/api.js`)
- Cada cambio incrementa un contador global `rev`; cada registro guarda la `rev` con que se escribió (`_rev`).
- La página trabaja sobre una copia local. Al guardar, compara con la última versión conocida y envía **solo lo que cambió**, con la `_rev` que conocía (`base`).
- Si el registro cambió en el servidor desde entonces, **no se sobrescribe**: el servidor lo devuelve como conflicto y la página muestra la versión guardada.
- Cada 8 segundos la página pide los cambios con `rev` mayor al último que vio (y los borrados llegan como marcas). Si el usuario está escribiendo o tiene una ventana abierta, el repintado espera.
- Si no hay conexión, los cambios quedan pendientes y se reintentan.

## API (todas bajo `/api/`, JSON; las que escriben exigen la cabecera `X-Red: 1`)
| Método y ruta | Quién | Para qué |
|---|---|---|
| `GET estado` | cualquiera | ¿configurado?, versión, ¿HTTPS? |
| `POST configurar` | solo desde la PC servidora, solo si no hay usuarios | crear el primer administrador |
| `POST login`, `POST logout`, `GET yo` | — | sesión |
| `POST cambiar-clave` | sesión | cambiar contraseña |
| `POST 2fa/iniciar`, `2fa/activar`, `2fa/desactivar` | sesión | verificación en dos pasos |
| `GET datos?desde=N` | sesión | registros con `rev` > N y borrados |
| `POST cambios` | admin, técnico | `{upserts, deletes, historial}` |
| `GET historial?q&ip&sede&por&limite` | sesión | actividad y resumen por persona |
| `GET usuarios`, `POST usuarios`, `POST usuarios/<id>` | admin | cuentas, bitácora, reinicios |
| `GET respaldo` | admin | copia completa en JSON |

Los permisos se verifican en `web.py` y `datos.py`; la página solo oculta botones por comodidad.

## Rendimiento (por qué es rápido con muchos datos)
- **Servidor:** cada registro se guarda como texto JSON y se envía tal cual, solo añadiéndole su revisión (no se procesa dos veces). Las respuestas grandes y los archivos de la página viajan **comprimidos (gzip)** y con **ETag**: si el navegador ya tiene el archivo, el servidor contesta «304 No modificado» sin reenviarlo. La sesión se renueva como mucho una vez por minuto, no en cada petición.
- **Página:** al mostrar una pantalla se arman **índices en memoria** (IPs por VLAN, por sede y por switch, ya ordenadas) en vez de recorrer todas las IPs una y otra vez. El texto de búsqueda de cada IP se guarda en caché y se reutiliza. Al escribir en un filtro se espera 100 ms a que termines antes de repintar. La consulta de fondo (cada 8 s) solo calcula algo si hay cambios sin guardar.
- **Con 8 000 IPs** (unas diez veces los datos reales) la pantalla de sedes se arma en unas decenas de milisegundos y cargar todos los datos pesa unos 230 KB comprimidos. `pruebas/rendimiento.py` repite la medición.

## Estilo de la página
Menú lateral, barra superior y tarjetas con una línea de color arriba, con la letra (Inter y JetBrains Mono, detalles en «letra de código») y los colores de mi página web: grises cálidos y violeta como acento, en claro y en oscuro. El color fuerte se reserva para el acento, el estado de cada IP (un punto) y lo que falta llenar (rojo). Los colores están como variables al inicio de `web/css/app.css`; cada persona elige claro, oscuro o «sistema» en Ajustes (se sincroniza entre pestañas).

**Fluidez:** nada de `backdrop-filter`, `background-attachment: fixed` ni cajas con desplazamiento vertical propio (traban el desplazamiento en equipos modestos). Las tablas anchas se desplazan hacia el lado en su caja y, si su final no está a la vista, aparece la barra flotante de `plataforma.js` (`revisarBarraH`), que trabaja como mucho una vez por cuadro.

**Datos uniformes:** `db.js` concentra las reglas de escritura que usan el importador y los formularios: `nombreSwitch` (SW-01), `normalizarPuerto` (0/4), `normalizarCrt` (mayúsculas), `idSwitch` (nombre + CRT) y `escritura` (mayúsculas y minúsculas; la lista `SIGLAS` dice qué palabras van siempre en mayúsculas).

## Cómo añadir algo
- **Un módulo nuevo de la plataforma:** crear `web/js/<modulo>.js` que se registre con `Plataforma.modulo({ id, nombre, preparar, detener, render, titulo, contadores })` (o, si es una pantalla sencilla como la calculadora, añadirla a `VISTAS` en `plataforma.js`), cargarlo en `index.html` antes de `arranque.js` y ponerlo en el menú (`menu()` en `plataforma.js`). Las acciones de clic se añaden a `Plataforma.acciones` y los formularios a `Plataforma.formularios`.
- **Un campo nuevo en las IPs o switches:** añadirlo en `db.js` (valores por defecto), en el formulario de `mapa.js`, en la exportación, y en la búsqueda si hace falta. El servidor guarda cualquier campo (JSON) sin cambios.
- **Una colección nueva:** agregarla a `COLECCIONES` (`comun.py`) y a `COLS` (`api.js`).
- **Un rol o permiso nuevo:** `ROLES` en `comun.py` y las comprobaciones en `web.py`/`datos.py`.
- **Cambios en el esquema:** añadir una migración en `almacen.abrir()` (`_asegurar_columna` o una función como `migrar_ids_ips`) y una prueba en `pruebas/test_migracion.py`.

## Pruebas
`python3 pruebas/ejecutar.py` — servidor y permisos, seguridad (dos pasos, HTTPS real, sesiones, redes), migración, y la página completa en un navegador simulado (jsdom, requiere `npm install` en `pruebas/`). Usan datos inventados (`pruebas/e2e/fixtures.js`) y una carpeta temporal.
