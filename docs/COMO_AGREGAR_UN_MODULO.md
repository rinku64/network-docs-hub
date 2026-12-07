# Cómo agregar una página nueva a la plataforma

Guía para quien vaya a hacer un módulo nuevo. **Ejemplo completo y ya en uso:** la página de Documentos (`web/js/documentos.js`, rutas `documentos_ver` y `documentos_cambiar` en `mapa_red/web.py`, pruebas en `pruebas/test_documentos.py` y `pruebas/e2e/documentos.test.js`). Está escrita en lenguaje sencillo. Léela completa antes de empezar: casi todos los errores que ya corregimos en el resto de la plataforma están aquí, para que no se repitan.

## 1. Lo que ya está hecho para ti

| Qué | Dónde | Para qué sirve |
|---|---|---|
| Plantilla de módulo | `web/js/_plantilla-modulo.js` | Se copia y se renombra. Ya trae el menú, la ruta, el permiso, el título y el aviso si algo falla. |
| Almacén seguro de archivos | `mapa_red/archivos.py` | Categorías, subir, reemplazar (con versiones), descargar, papelera. **Úsalo siempre que haya archivos.** |
| Pruebas del almacén | `pruebas/test_archivos.py` | 43 comprobaciones. Si cambias `archivos.py`, deben seguir en verde. |
| Registro automático en el menú | `web/js/plataforma.js` | Un módulo con `seccion` y `menu` aparece solo en el menú. **No hace falta tocar `plataforma.js`.** |

**Menú plegable:** «Mapa de red» y «Comandos de switches» se despliegan con una flecha. Tu módulo puede hacer lo mismo: agrega `sub` dentro de `menu` (hay un ejemplo comentado en la plantilla). La plataforma recuerda en ese navegador qué está abierto, abre sola la sección en la que entras y, si está recogida, marca el título para que no te pierdas. Sin `sub`, el módulo es un enlace simple.

Tocar poco los archivos de otros es lo que evita que dos personas se pisen el trabajo.

## 2. Pasos para crear la página

1. Copia `web/js/_plantilla-modulo.js` como `web/js/documentos.js` y cambia `ejemplo` por `documentos` (id, sección, rutas, nombres de botones y formularios).
2. En `web/index.html`, antes de `js/arranque.js`, agrega: `<script src="js/documentos.js"></script>`.
3. Para los datos, agrega las rutas en `mapa_red/web.py` (ver el punto 4).
4. Si necesitas estilos, escríbelos en `web/css/app.css` en una sección propia (`/* ===== documentos ===== */`) usando las variables de color que ya existen (`var(--texto)`, `var(--linea)`, `var(--acento)`…). Nunca colores fijos: se verían mal en modo claro u oscuro.
5. Cuando termine, quita «Documentos» de la lista «Próximamente» en `plataforma.js` (si estaba) y anota el cambio en `CHANGELOG.md`.

**Modo campo (sin conexión):** las laptops pueden trabajar sin servidor, pero **solo el Mapa de red** tiene copia local. Si tu módulo necesita el servidor (Documentos, por ejemplo), pregunta `Plat.sinConexion()` al pintar la vista y muestra un aviso en palabras sencillas («Esta sección necesita conexión con la red de la empresa») en lugar de dejar que falle. No guardes datos de tu módulo en `localStorage` pensando en el modo campo: los datos del campo se cifran en `campo.js`.

## 3. Reglas que no se negocian (todas salieron de errores reales)

**Seguridad**
- **Todo texto que venga de datos o de personas se escribe con `esc(...)`** antes de ponerlo en el HTML. Si no, alguien puede escribir un nombre de archivo con código dentro y ejecutarlo en la pantalla de otro.
- Nada de `onclick="..."` ni de `<script>` dentro del HTML: la plataforma lo bloquea a propósito. Los botones llevan `data-a="nombre"` y el código se registra en `Plataforma.acciones`.
- No agregues librerías ni letras desde internet. Todo va incluido en la carpeta (la red de la empresa puede no tener salida, y es más seguro).
- Nunca guardes contraseñas, códigos ni datos personales en `localStorage`. Si hay algo en memoria que no deba quedarse, bórralo en `detener()`, que se llama al cerrar sesión.
- **El permiso se comprueba SIEMPRE en el servidor** (`self.exigir(...)` en `web.py`). Esconder un botón en la pantalla no protege nada.

**Que no se pierda el lugar** (lo pidió el usuario y se corrigió varias veces)
- Al guardar, cerrar una ventana o borrar, la página se queda donde estaba. Usa `Plataforma.render()` sin parámetros; solo al cambiar de pantalla se sube arriba.
- Las ventanas se abren con `abrir(...)` y se cierran con `cerrar()`: ya bloquean el desplazamiento de atrás.
- Si tu pantalla pide datos al servidor, **guarda en memoria lo último que recibiste y pinta con eso** mientras llega lo nuevo (así lo hace `documentos.js`). Si en cada `render()` pones «Cargando…», la página se encoge un instante y salta hacia arriba.
- Para filtrar mientras se escribe, repinta **solo la lista**, no toda la pantalla: si no, el cuadro de búsqueda pierde el foco a cada letra.

**Fluidez**
- Prohibido `backdrop-filter`, `background-attachment: fixed` y cajas con barra de desplazamiento vertical propia (trababan la página).
- Las tablas largas se pintan por categoría o por páginas (máximo unos cientos de filas a la vez), no todo de golpe.
- La vista debe pintarse al instante con «Cargando…» y llenarse después (por eso existen `vista` y `alMostrar` separadas).

**Que se vea bien**
- Probar en modo claro y oscuro, y con la ventana angosta (celular). Nada debe salirse de la pantalla.
- Mensajes de error en palabras sencillas, que digan **qué hacer** («Recarga la página»), no códigos.
- Datos que faltan se muestran en rojo (`class="falta"`), como en el resto de la plataforma.

**Que no se dañen los datos**
- Borrar = «a la papelera», nunca borrado definitivo desde la pantalla.
- Antes de cualquier acción destructiva, pedir confirmación con el nombre de lo que se va a borrar.
- Si dos personas cambian lo mismo a la vez, la segunda recibe un aviso (error 409), no pisa a la primera. `archivos.reemplazar` ya lo hace con la «versión que viste».

## 4. Cómo conectar los documentos en `web.py`

> **Ya está hecho** (2026-10-27): ver `documentos_ver` y `documentos_cambiar` en `web.py`. Lo de abajo queda como explicación de cómo se pensó al principio (con categorías del área). El módulo final sigue la página original: cada persona con sus carpetas, compartir por documento y el desarrollador como SuperAdmin; los permisos los decide `archivos.py` según el dueño y lo compartido.

`archivos.py` no revisa permisos ni habla con el navegador; eso lo haces en `web.py`. Ejemplo de cómo quedarían las rutas (en `api()`, junto a las demás). Los archivos viajan dentro del JSON en base64 (así pasan por todas las protecciones que ya tiene la plataforma):

```python
from . import archivos   # arriba, con los otros imports
import base64

# --- dentro de api(), en la parte GET ---
if ruta == 'documentos':
    self.exigir()                                        # cualquiera con sesión puede ver
    cat = q.get('categoria', [None])[0]
    return self.json({'categorias': archivos.listar_categorias(),
                      'documentos': archivos.listar(int(cat) if cat else None, papelera=q.get('papelera') == ['1'])})
m = re.fullmatch(r'documentos/([0-9a-f]{32})', ruta)
if m:
    self.exigir()
    return self.json(archivos.ver(m.group(1)))
m = re.fullmatch(r'documentos/([0-9a-f]{32})/descargar', ruta)
if m:
    u = self.exigir()
    v = q.get('version', [None])[0]
    datos_, nombre, _ = archivos.abrir_para_descargar(m.group(1), v)
    evento(u['usuario'], 'documento-descargado', m.group(1), nombre, self.desde())
    return self.responder(200, datos_, 'application/octet-stream', archivos.cabeceras_descarga(nombre))

# --- dentro de api(), en la parte POST (después de leer el cuerpo) ---
if ruta == 'documentos':                                 # subir
    u = self.exigir(('admin', 'tecnico'))                # el lector (el jefe) no sube
    try:
        contenido = base64.b64decode(cuerpo.get('contenido', ''), validate=True)
    except ValueError:
        raise Fallo(400, 'El archivo llegó dañado. Vuelve a intentarlo.') from None
    d = archivos.subir(int(cuerpo.get('categoriaId', 0)), cuerpo.get('nombre'), contenido, u['usuario'], cuerpo.get('nota', ''))
    evento(u['usuario'], 'documento-subido', d['id'], d['nombre'], self.desde())
    return self.json(d)
```

Haz lo mismo para reemplazar, mover, renombrar, quitar, restaurar y las categorías. Puntos que no se deben olvidar:
- **Permisos:** subir, reemplazar, mover y quitar solo `admin` y `tecnico`. Eliminar categorías, solo `admin`. Ver y descargar: todos.
- **`evento(...)` en cada acción** (subir, reemplazar, descargar, quitar): así queda en la bitácora de seguridad quién hizo qué.
- **No uses el nombre que trae el archivo para nada del disco**: `archivos.py` ya guarda con un código al azar.
- **En la pantalla**, para subir: lee el archivo con `FileReader.readAsDataURL`, quita el prefijo `data:...;base64,` y envía el resto. Muestra una barra o un texto de «Subiendo…» y desactiva el botón para que no se envíe dos veces. Para descargar, usa un enlace normal a `/api/documentos/<id>/descargar` (la cookie de sesión viaja sola).
- El límite es **20 MB por archivo** (`MAX_ARCHIVO`). Si hace falta más, hay que subir también `MAX_CUERPO` en `comun.py` y probar la memoria del servidor.
- **Respaldos:** la carpeta `datos/documentos/` guarda los archivos. Desde 2026-10-27 se copia cada hora a `datos/respaldos/documentos/` (`almacen.respaldo_documentos`). Igual hay que copiar `datos/respaldos/` a otro equipo: un disco dañado se lleva las dos.

## 5. Antes de decir «ya está»

- [ ] `python3 pruebas/ejecutar.py` termina con «Todo en orden».
- [ ] Probado como **administrador, técnico y lector** (el lector no debe ver botones de editar y, si entra por la dirección directa, el servidor debe rechazarlo).
- [ ] Probado en modo claro, modo oscuro y ventana angosta.
- [ ] Probado con un archivo de nombre raro (tildes, comillas, nombre larguísimo), uno vacío, uno de 25 MB y uno con extensión cambiada.
- [ ] Probado con dos personas a la vez (dos pestañas): la segunda recibe aviso, no se pierde nada.
- [ ] Se recarga la página (Ctrl+Shift+R) en medio de una subida y no queda nada a medias.
- [ ] Hay pruebas nuevas en `pruebas/` para las rutas de `web.py` (copia el estilo de `test_servidor.py`).
- [ ] `CHANGELOG.md` actualizado y esta guía corregida si descubriste algo que faltaba.
