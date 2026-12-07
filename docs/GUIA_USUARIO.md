# Guía de uso

Para quienes usan la plataforma de Redes y Seguridad Informática y su Mapa de red en el día a día. No necesitas instalar nada: solo un navegador.

## Cómo se mueve uno por la plataforma
- **Menú lateral (izquierda):** *Inicio*, el *Mapa de red* con sus partes (Sedes, Pendientes, Por completar, Switches, Historial, Importar y exportar), los *Comandos de switches*, la *Calculadora de subredes*, el *Gestor de documentos* y *Ajustes*. Los números junto a Pendientes y Por completar dicen cuánto falta. En pantallas angostas o en el celular, el menú se abre con el botón ☰.
- **Regresar y avanzar (‹ ›, arriba a la izquierda):** te llevan a la pantalla anterior o a la siguiente, en cualquier módulo: igual que los botones del navegador, pero dentro de la página. Se apagan cuando no hay a dónde ir. También pasan por las secciones de la guía de comandos y por las pestañas «Datos» y «Resultado» al configurar un switch.
- **Inicio:** el resumen de la red (cuántas IPs hay, cuántas en uso, qué falta) y los últimos cambios del equipo.
- **Buscador (arriba):** presiona la tecla `/` para escribir sin usar el ratón.
- **Ajustes:** cambiar tu contraseña, activar los dos pasos y elegir modo claro u oscuro. También están en el menú de tu nombre (arriba a la derecha).
- **Por completar:** las IPs que ya están en uso pero a las que les falta un dato (switch, puerto, departamento o equipo). Lo que falta se ve en rojo; no hace falta cambiar el estado, solo llenar el dato cuando se pueda.
- **Comandos de switches:** la guía de comandos de los Catalyst 2950 y 2960 (con buscador y botón «Copiar» en cada bloque) y «Configurar un switch», que arma la configuración completa en bloques para pegar por la consola. Se puede partir de un switch del Mapa de red desde el botón «Generar configuración» de su página. En la ventana de cada IP hay «Comandos de este puerto».
- **Calculadora de subredes:** escribe una red como `10.20.17.0/24` y te dice su rango, su máscara y cuántos equipos caben, y si ya hay una VLAN del Mapa con esa red.

## 1. Entrar
1. Abre la dirección que te dio el administrador (algo como `https://10.20.100.5:8443`).
2. Escribe tu **usuario** y tu **contraseña**.
3. **Primera vez:** usa el código temporal que te dio el administrador como contraseña. La página te pedirá que elijas la tuya (mínimo 12 caracteres, que no contenga tu usuario). Nadie más la conoce, ni el administrador.
4. Si activaste la **verificación en dos pasos**, después de la contraseña te pide el código de 6 dígitos de tu app. Cada código sirve una sola vez.

Si el navegador muestra una advertencia roja, **no continúes**: avisa al administrador.

Tu sesión se cierra sola tras 2 horas sin usarla. Al terminar tu trabajo, cierra sesión (tu nombre arriba a la derecha → *Cerrar sesión*).

## 2. Activar la verificación en dos pasos (recomendado)
1. Instala en tu teléfono una app como *Microsoft Authenticator*, *Google Authenticator* o *FreeOTP*.
2. Tu nombre (arriba a la derecha) → *Activar dos pasos* (o *Ajustes* → *Verificación en dos pasos*).
3. Escanea el código QR con la app y escribe el código de 6 dígitos que muestra.
Desde entonces, entrar requiere tu contraseña **y** el código del teléfono. Si pierdes el teléfono, pídele al administrador que te quite los dos pasos.

## 3. Cómo está organizada la información
- **Sede:** un lugar o edificio (por ejemplo, Norte).
- **VLAN:** una red dentro de la sede, normalmente un área o departamento (por ejemplo, VLAN 119 · Documentación). Cada sede es una red aparte: la VLAN 119 de una sede no se mezcla con la de otra.
- **IP:** cada dirección de esa VLAN, con quién o qué la usa, y en qué switch y puerto está conectada.
- **Switch:** el equipo de red. Tiene un nombre (SW-07), **dónde está instalado** (su CRT) y qué áreas atiende (se calcula solo según las IPs conectadas). Un switch ubicado en «Documentación» puede atender también Tesorería.

El estado de cada IP se ve con un punto: **en uso** (negro), **libre** (verde; también los puntos que se dejan a propósito por si se conecta algo a futuro), **pendiente** (ámbar, hay un cambio por hacer) y **sin revisar** (círculo vacío, aún no se ha confirmado).

## 4. Llenar los datos
1. **Sedes** → clic en la sede → clic en la VLAN.
2. Clic en una IP: se abre una ventana con sus datos.
3. Llena lo que sepas:
   - **IP vieja** (la que tenía el equipo antes del cambio) y **Estado**. Si el estado es «pendiente» o «sin revisar», aparece una casilla para escribir **por qué** sigue así.
   - **Tipo de equipo** (PC, impresora, teléfono IP…).
   - **Usuario o descripción:** el nombre de la persona, o «Impresora HP». Si el equipo no está a nombre de nadie, deja eso vacío y escribe el **número de inventario** (por ejemplo `1190-1234`).
   - **Departamento.**
   - **Switch y puerto.** El switch se **escribe** como quieras (SW1, sw 01, S1…) y la página lo deja como **SW-01**; si no existe en la sede, pregunta y lo añade. Un switch es su nombre + su CRT: el SW-01 de un CRT no es el SW-01 de otro. Debajo va el **CRT**: el nombre del CRT donde está el switch, como está rotulado (por ejemplo `OFC-PB`); se guarda en el switch y vale para todas sus IPs. Elige el tipo de puerto: **Fa** = FastEthernet (100 Mb), **Gi** = GigabitEthernet (1 Gb). Escribe el número como está en el equipo: por ejemplo `0/9` para Fa, o `1/0/3` para Gi. Si solo pones el número (`9`), queda `0/9`. Si falta elegir Fa o Gi, se marca en rojo.
4. **Guardar** guarda y cierra. **Guardar y siguiente** guarda y abre la IP que sigue, para llenar muchas seguidas.
5. El botón **Siguiente IP** (en la VLAN) te lleva a la primera IP que falta.

Si pones un nombre o un inventario en una IP «libre» o «sin revisar», pasa sola a «en uso». **Liberar** borra sus datos (queda anotado en la actividad).

La página avisa si repites un número de inventario, si el puerto ya lo usa otra IP, o si el tipo de puerto (Fa/Gi) no coincide con el del switch. Puedes guardar igual si sabes que está bien.

## 5. Crear sedes, VLANs, IPs y switches *(técnicos y administrador)*
- **Añadir sede:** en la pantalla de Sedes. Solo pide el nombre.
- **Añadir VLAN:** dentro de la sede, botón **Añadir VLAN**. Pon el número (la red se sugiere sola, p. ej. VLAN 128 → 10.20.28), y desde qué IP hasta cuál. Por defecto va de la **.3 a la .254**; puedes empezar en la .1 o donde necesites. El nombre del área se puede poner después con *Editar* (menú «Más» de la VLAN).
- **Más IPs:** en la VLAN, **Añadir IPs** (por ejemplo `10.20.28.25` o `10.20.28.25-40`).
- **Switches:** no hay botón para crearlos: se añaden solos al escribir su nombre en la ficha de una IP (o al importar el Excel). Después, en **Switches → Editar**, anota su **CRT** (el nombre del CRT donde está, que puede ser distinto al área de las personas), si sus puertos son Fa o Gi, cuántos puertos tiene, el modelo y su IP de gestión.
- Dentro de una **misma sede** una IP no puede estar en dos VLANs. En **sedes distintas** sí se pueden repetir las mismas direcciones.

## 6. Buscar y revisar
- **Buscador** (arriba): por IP, nombre, inventario, departamento, switch o puerto. Si una IP existe en varias sedes, aparecen todas.
- **Pendientes:** todo lo que falta resolver, en una sola pantalla. Filtra por sede y por *Falta cambiar IP* (IP vieja → IP nueva, con casilla «hecho» y hoja de trabajo en Excel), *Falta revisar* o *Ya cambiadas* (con filtro por fecha).
- **Switches:** cada switch con su **mapa de puertos** (ocupados, libres, o con más de una IP).
- **Historial:** qué se hizo y quién lo hizo, con cuántos cambios por persona.

## 7. Exportar
**Exportar** (Excel o PDF) en cada VLAN, en cada sede y en *Importar y exportar* (todo).
- **Excel:** para trabajar con los datos (hoja general, hoja de switches y puertos, y una hoja por VLAN).
- **PDF:** un informe limpio. Se abre el cuadro de impresión del navegador: elige **Guardar como PDF**.
Por defecto el PDF no incluye IPs libres ni vacías (se puede marcar la casilla para incluirlas).

Los archivos exportados traen nombres de personas y datos de la red: guárdalos en lugares internos y no los envíes fuera de la empresa.

## 8. Importar desde Excel *(técnicos y administrador)*
*Datos → Importar desde Excel*. Elige los archivos «Direccionamiento IP …xlsx»: el nombre del archivo da el nombre de la sede. Verás un resumen y avisos antes de guardar. «Importar» no toca lo que ya existe.

## 9. Gestor de documentos
En el menú: *Archivo → Gestor de documentos*. Cada persona tiene su propio espacio.
- **Mis documentos:** tus carpetas (puedes poner carpetas dentro de carpetas) y tus documentos. «Subir archivos» o **arrastra los archivos desde tu carpeta y suéltalos en la página**; se guardan en la carpeta donde estás. Si subes uno solo, puedes darle otro nombre. Se aceptan PDF, Word, Excel, PowerPoint, imágenes, TXT, CSV, ZIP y RAR de hasta 20 MB; la ventana marca en rojo los que no se aceptan antes de subir.
- **Buscar y filtrar:** el cuadro busca por el nombre del documento **o de la carpeta** (no importan tildes ni mayúsculas): si escribes «Norte» salen la carpeta «Contratos Norte» y todo lo que tiene dentro. En *Mis documentos* busca en todas tus carpetas; **dentro de una carpeta, solo en ella y sus subcarpetas**. Debajo están los filtros **Tipo** (PDF, Word, Excel, imágenes… o *Solo carpetas*) y **Actualizado desde / Hasta**; sirven también sin escribir nada (por ejemplo, «todos mis PDF de este mes»). Cada resultado dice dónde está. «Quitar búsqueda y filtros» vuelve a la carpeta. En *Todos los usuarios*, el desarrollador también puede buscar por el nombre del dueño.
- **Compartidos conmigo:** arriba de la lista puedes buscar por documento o persona y filtrar por quién lo compartió, el permiso y el tipo. La tabla dice también cuándo te lo compartieron.
- **Ver un documento:** haz clic en él. La vista previa se dibuja dentro de la página: PDF (con zoom), Word, Excel (con sus hojas), PowerPoint (el texto de cada diapositiva), imágenes, TXT y CSV, y la lista de lo que trae un ZIP. Los .doc y .ppt antiguos y los RAR se descargan para abrirlos.
- **Moverse sin los botones del navegador:** arriba de cada pantalla está **«Volver a …»**, que dice a dónde te lleva: a la pantalla de donde venías (una carpeta, los resultados de la búsqueda, la bitácora…), al mismo punto de la lista donde estabas. Si entraste directo con un enlace, te lleva a la carpeta del documento, y de ahí a la de arriba. En un documento, **‹ 3 de 7 ›** pasa al anterior o al siguiente de la lista de donde lo abriste (también con las flechas ← → del teclado); «Volver» te sigue llevando a la lista. El «atrás» y «adelante» del navegador también funcionan. Para abrir un documento en otra pestaña: Ctrl + clic en su nombre.
- **Editar un TXT o CSV:** «Editar aquí» en la vista previa; al guardar se crea una versión nueva.
- **Subir versión nueva:** la anterior **no se borra**: queda en *Versiones* y se puede ver o descargar. También puedes soltar el archivo encima del documento. Si otra persona guardó una versión mientras tanto, te avisa en vez de pisarla.
- **Compartir** *(solo el dueño)*: en la página del documento elige la persona y el permiso: *Solo ver* (abrir y descargar) o *Puede editar* (además renombrar, subir versiones y editar el texto). Puedes cambiar el permiso o quitarlo cuando quieras. Lo que otros te compartieron está en **Compartidos**.
- **Eliminar:** va a la **Papelera** (una carpeta, con todo lo que tiene). Nada se borra: «Restaurar» lo devuelve a su lugar. Mientras está en la papelera, nadie más lo ve.
- **Bitácora:** tu historial en el módulo, con filtros (acción, fechas, texto) y «Exportar PDF».
- El **desarrollador** ve también *Todos los usuarios* (las carpetas de todas las cuentas) y la bitácora de todos.
- Sin conexión (modo campo) esta sección no está disponible: necesita el servidor.

## 10. Si algo falla
- **«Sin conexión»** arriba: la página perdió al servidor; tus cambios se reintentan solos al volver.
- **«Otra persona cambió N registros al mismo tiempo»:** dos personas editaron lo mismo; se muestra lo que quedó guardado. Revisa y repite tu cambio si hace falta.
- **No puedes entrar:** espera unos minutos si fallaste varias veces; si sigue, pide al administrador una contraseña temporal nueva.
- Cualquier otra cosa: avisa al administrador con la hora aproximada.
