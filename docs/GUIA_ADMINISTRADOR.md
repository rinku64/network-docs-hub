# Guía del administrador

Para quien instala y cuida el servidor de la plataforma de Redes y Seguridad Informática (la plataforma donde vive el Mapa de red). No hace falta ser programador: son pasos con comandos que se copian y pegan.

## 0. Por dónde empezar (fases recomendadas)
1. **Demostración (sin riesgo):** `python3 servidor.py demo` en tu PC. Usa datos inventados y solo se puede entrar desde esa misma PC. Úsala para enseñar la plataforma.
2. **Piloto con visto bueno:** instalar en un **equipo de la empresa** (no personal) con las opciones de las secciones 3 a 6, y cargar los datos reales.
3. **Uso estable:** respaldos verificados, revisión de seguridad (`docs/SEGURIDAD.md`) y cuentas para todo el equipo.

**Importante:** no abras a la red un equipo personal ni guardes en él datos reales de la empresa sin permiso. Los datos reales viven en `datos/`; la demostración usa otra carpeta (`datos-demo/`) y nunca los toca. `--datos CARPETA` permite elegir otra ubicación para los datos.

## 1. Qué se necesita
- Una PC (o servidor) que quede encendida en horario de trabajo y a la que los demás puedan llegar por la red interna.
- **Python 3.9 o más nuevo** (python.org en Windows; en Linux casi siempre ya viene instalado).
- Para el cifrado (HTTPS): el programa **openssl** solo para *crear* el certificado una vez. En Linux viene incluido; en Windows viene con «Git for Windows». Si no lo tienes, puedes usar certificados que ya emita la empresa (ver sección 5).
- Los demás usuarios solo necesitan un navegador (Chrome, Edge o Firefox actuales). No instalan nada.

No se descarga ni instala ningún programa adicional: el servidor usa solo lo que trae Python.

## 2. Encender el servidor por primera vez (prueba en tu PC)
En una terminal, dentro de la carpeta del proyecto:

```
python3 servidor.py
```
(en Windows: `python servidor.py`)

Abre en el navegador **http://localhost:8080**. La primera vez pide crear la cuenta del **administrador** (nombre, usuario y una contraseña de 12 o más caracteres). Eso solo se puede hacer desde esta misma PC, nunca desde otra.

Para apagarlo: `Ctrl + C`. Los datos quedan guardados.

## 3. Qué significa `--lan` (abrirlo a la red)
Por defecto el servidor **solo atiende a la PC donde está encendido**: nadie más puede entrar, aunque conozca la dirección. Eso es lo más seguro y sirve para probar.

`--lan` (de *Local Area Network*, red local) le dice al servidor que **también atienda a otras PCs de la red interna**. Es lo que se necesita para que tus compañeros entren desde sus equipos. Como entonces las contraseñas viajarían por la red, el programa **se niega a arrancar con `--lan` sin cifrado**, salvo que lo fuerces con `--sin-cifrado` (no se recomienda).

La forma recomendada para el departamento es:

```
python3 servidor.py --lan --https --permitir 10.20.100.0/24
```

- `--lan`: acepta PCs de la red.
- `--https`: cifra todo lo que viaja (contraseñas y datos).
- `--permitir`: **solo** responde a esas PCs o redes. Cualquier otra ni siquiera recibe respuesta. Puedes poner varias separadas por coma: `--permitir 10.20.100.0/24,10.20.101.15`. Si no lo pones, acepta cualquier red privada y te lo avisa.

Tus compañeros entran escribiendo `https://IP-DE-ESTA-PC:8443` (la IP aparece al arrancar el servidor, en la línea «En la red»). Si el equipo tiene nombre en la red, también sirve el nombre.

**Cuál es mi red:** pregunta a quien administre la red cuál es el rango de las PCs del departamento. Cuanto más pequeño el rango, mejor. Una sola PC se escribe con su IP (`10.20.101.15`) y un rango con barra (`10.20.100.0/24` son las 254 direcciones de 10.20.100.1 a 10.20.100.254).

## 4. Cortafuegos (firewall) de la PC servidora
`--permitir` ya limita quién recibe respuesta, pero conviene reforzarlo con el cortafuegos del sistema (doble candado):

- **Linux (ufw):** `sudo ufw allow from 10.20.100.0/24 to any port 8443 proto tcp`
- **Windows:** Firewall de Windows Defender → Reglas de entrada → Nueva regla → Puerto → TCP 8443 → «Permitir la conexión» → en *Ámbito*, agrega solo las IPs remotas del departamento.

## 5. Cifrado (HTTPS): instalar el certificado en cada PC
La primera vez con `--https` el programa crea solo, dentro de `datos/certificado/`:

| Archivo | Para qué sirve | ¿Se comparte? |
|---|---|---|
| `ca.crt` | La «autoridad» del departamento. **Se instala en cada PC una vez.** | Sí |
| `servidor.crt` | El certificado del servidor, firmado por la autoridad. | No hace falta |
| `ca.key`, `servidor.key` | Llaves privadas. | **Nunca.** Solo las lee quien administra el servidor. |

Si las PCs no tienen instalado `ca.crt`, el navegador muestra una advertencia roja. **No la aceptes a ciegas**: instala el certificado una vez y no vuelve a aparecer.

1. Copia `ca.crt` a cada PC (memoria USB o carpeta compartida interna).
2. Comprueba que es el correcto comparando la **huella SHA-256**. El servidor la imprime al arrancar; en una PC la puedes calcular con `certutil -hashfile ca.crt SHA256` (Windows) o `sha256sum ca.crt` (Linux). Deben coincidir (ignorando los dos puntos y las mayúsculas).
3. Instálalo:
   - **Windows (Edge/Chrome):** doble clic en `ca.crt` → *Instalar certificado* → *Equipo local* (o *Usuario actual*) → *Colocar todos los certificados en el siguiente almacén* → **Entidades de certificación raíz de confianza** → Finalizar.
   - **Firefox:** Configuración → Privacidad y seguridad → *Ver certificados* → pestaña *Autoridades* → *Importar* → marca «Confiar en esta CA para identificar sitios web».
   - **Chrome en Linux:** Configuración → Privacidad y seguridad → Seguridad → *Administrar certificados* → *Autoridades* → Importar.
4. Cierra y abre el navegador. Al entrar a `https://IP-DEL-SERVIDOR:8443` debe aparecer el candado, sin advertencias.

**Si cambia la IP o el nombre del servidor** (por ejemplo, una laptop que pasa de una red a otra): al arrancar con `--https` el programa lo detecta y emite solo un certificado nuevo; las PCs no hay que tocarlas porque la autoridad es la misma. También se renueva solo si le quedan menos de 30 días. Para hacerlo a mano o añadir otro nombre:
```
python3 servidor.py generar-certificado --nombre mapa.local --nombre 10.20.100.5
```
y reinicia el servidor. `--renovar-autoridad` crea una autoridad nueva; solo úsalo si `ca.key` se filtró, porque obliga a reinstalar `ca.crt` en todas las PCs.

**Usar certificados de la empresa:** si TI ya emite certificados, arranca con `--cert archivo.crt --llave archivo.key` y no hace falta openssl.

El certificado del servidor dura 825 días y la autoridad 10 años. Anota la fecha para renovarlo.

## 6. Dejarlo funcionando solo
Para que se encienda con la PC y se reinicie si falla:
- **Linux:** usa `despliegue/mapa-de-red.service` (los pasos están en el propio archivo). Las opciones (`lan`, `https`, `permitir`…) se guardan en `datos/config.json`; hay un ejemplo en `despliegue/config.ejemplo.json`.
- **Windows:** `despliegue/iniciar-windows.bat` lo enciende con un doble clic; para que arranque con la PC, créalo como tarea programada («Al iniciar el sistema») en el Programador de tareas.

## 7. Usuarios, roles y verificación en dos pasos
Menú lateral → **Usuarios y seguridad** (solo el desarrollador lo ve) → **Añadir usuario**.

| Tipo de cuenta | Puede |
|---|---|
| **Desarrollador** | Todo: crea cuentas de cualquier tipo, ve la bitácora de seguridad, descarga y restaura respaldos, elimina sedes, VLANs e IPs. Es el único que ve lo que aún no está aplicado («Próximamente», novedades, versión). Borrar una sede se lleva sus VLANs, IPs y switches: si tiene datos, se confirma escribiendo su nombre (hay respaldos diarios por si acaso). |
| **Jefe (master)** | Ve todo lo aplicado (Mapa de red, switches, historial, comandos, exportar) **sin poder cambiar nada**, y ve el **Equipo** (quién usa la plataforma y cuándo entró). No ve la bitácora de seguridad ni datos de seguridad de las cuentas. Si el desarrollador le activa **«Puede crear usuarios»**, podrá crear *solo usuarios normales*: nunca otro jefe ni otro desarrollador. |
| **Usuario** | Añade y edita la información de sedes, VLANs, IPs y switches, importa Excel nuevos y usa los comandos. No elimina sedes, VLANs ni IPs, y no ve ni crea usuarios. |

**«Ver la plataforma como…»** (menú de tu cuenta, arriba a la derecha): el desarrollador puede ver la pantalla como la verían un Usuario o el Jefe, sin crear cuentas de prueba. Es solo la pantalla: el servidor sigue tratándote como desarrollador, así que **al mirar como Usuario lo que cambies sí se guarda**. «Volver a mi vista» (o recargar la página) lo deshace.

**Permiso de crear usuarios del jefe:** en *Usuarios y seguridad*, columna «Crear usuarios», marca la casilla de su fila. Nace apagado; si cambias el rol de esa cuenta, el permiso se pierde. Cada creación queda en la bitácora con la nota «creado por el jefe».

Al crear la cuenta la página muestra un **código temporal**, una sola vez. Se lo das a la persona; al entrar por primera vez elige su propia contraseña. **Tú nunca la conoces.** Si alguien la olvida: «Nueva contraseña» genera otro código temporal.

Buenas prácticas:
- Una cuenta por persona. Nunca compartidas.
- Desactiva la cuenta de quien se va del departamento (el botón «Desactivar» cierra su sesión al instante; el historial de lo que hizo se conserva).
- **Activa la verificación en dos pasos en tu cuenta** (menú de tu nombre, arriba a la derecha). Usa una app como Microsoft Authenticator, Google Authenticator o FreeOTP. Es lo más importante para proteger la cuenta de administrador. La página te lo recuerda mientras no esté activa.
- Si alguien pierde su teléfono: en **Usuarios**, «Quitar dos pasos» y que lo vuelva a activar.
- Revisa la **Bitácora de seguridad** (en Usuarios) de vez en cuando. Los intentos fallidos y los accesos desde PCs no permitidas aparecen en naranja.

## 8. Respaldos y recuperación
- **Automático:** cada día se guarda una copia en `datos/respaldos/red-AAAA-MM-DD.db` (se conservan las últimas 30).
- **Documentos:** los archivos de la página Documentos están en `datos/documentos/`. Cada hora se copian los nuevos a `datos/respaldos/documentos/` (nunca se borra nada de ahí). Lo que dice qué es cada archivo (nombre, categoría, versiones) va dentro de `red.db`, así que para recuperar documentos hacen falta **las dos cosas**: el respaldo de `red.db` y la carpeta `respaldos/documentos/`.
- **Manual:** `python3 servidor.py respaldar` (también copia los documentos nuevos), o en la página: *Datos → Descargar respaldo* (archivo `.json`, solo administrador).
- **Copia fuera de la PC:** una vez por semana copia `datos/respaldos/` a otro lugar seguro (otro equipo o disco). Si la PC falla, esa copia es lo que salva el trabajo. Los respaldos contienen nombres de personas: guárdalos con el mismo cuidado que la base de datos.

**Restaurar una copia:**
1. Detén el servidor (`Ctrl + C`).
2. Copia el respaldo elegido sobre `datos/red.db` (por ejemplo `cp datos/respaldos/red-2026-10-20.db datos/red.db`).
3. Enciende el servidor.

Para volver a cargar un respaldo `.json` sin detener nada: *Datos → Restaurar o combinar un respaldo*. Combina: añade lo que falte y deja el cambio más reciente de cada IP; no borra nada.

## 9. Si pierdes el acceso
Estos comandos solo funcionan **desde la PC servidora** (hay que tener acceso a sus archivos), por eso son seguros:

```
python3 servidor.py usuarios                       # ver las cuentas
python3 servidor.py reiniciar-clave USUARIO        # da un código temporal nuevo (también reactiva la cuenta)
python3 servidor.py reiniciar-2fa USUARIO          # quita los dos pasos de esa cuenta
```
Todo queda anotado en la bitácora.

## 10. Actualizar el programa
1. Haz un respaldo (`python3 servidor.py respaldar`).
2. Detén el servidor.
3. Reemplaza los archivos del programa por los nuevos, **sin tocar la carpeta `datos/`**.
4. Enciéndelo. Si hay cambios en la base de datos se actualiza sola al arrancar (sin perder nada).
5. Opcional: `python3 pruebas/ejecutar.py` para comprobar que todo funciona.

## 11. Problemas frecuentes
| Síntoma | Qué hacer |
|---|---|
| «No se puede conectar» desde otra PC | ¿El servidor arrancó con `--lan`? ¿El cortafuegos deja pasar el puerto? ¿La IP de esa PC está en `--permitir`? |
| Advertencia roja del navegador | Falta instalar `ca.crt` en esa PC (sección 5), o cambió la IP del servidor: vuelve a emitir el certificado. |
| «Dirección no reconocida» (error 421) | Se entró con un nombre que el servidor no conoce. Usa la IP, o agrega el nombre con `--nombre`. |
| «Demasiados intentos fallidos» | Se bloquea unos minutos al fallar varias veces. Espera, o revisa que el usuario y el código sean correctos. |
| El código de dos pasos «no es correcto» | Casi siempre es la hora del teléfono: actívale la hora automática. Cada código sirve una sola vez. |
| «Sin conexión» arriba a la derecha | La página perdió al servidor. Tus cambios se reintentan solos al volver. |
| «No se encontró openssl» | Instálalo, o usa certificados propios con `--cert` y `--llave`. |
| Quiero ver qué pasó | `datos/servidor.log` (errores) y la Bitácora de seguridad en la página. |
| «No se pudo cargar: …» con un botón **Reintentar** | El servidor no respondió a tiempo (se reinició o se cortó la red). Pulsa *Reintentar*; si sigue, mira la sección 12. |
| «Último respaldo» en rojo (*Usuarios y seguridad*) | Hace más de 2 días que el respaldo automático no funciona. Mira `datos/servidor.log` y haz uno a mano con `python3 servidor.py respaldar`. |

## 12. Cómo encontrar un error
Sigue estos pasos en orden. Casi siempre el primero ya dice qué pasó.

1. **Lee el mensaje completo.** Si algo falla en el servidor, `datos/servidor.log` guarda el error entero. Las últimas líneas se ven con:
   ```
   tail -n 40 datos/servidor.log
   ```
   Busca la palabra `Traceback`. Debajo vienen el **archivo**, la **línea** y, al final, el **tipo de error** (por ejemplo `ZeroDivisionError: division by zero`). Esos tres datos son lo primero que hay que mirar o pasarle a quien te ayude.
2. **Si el problema se ve solo en la página**, abre la consola del navegador con **F12 → Consola**. Los errores salen en rojo, también con archivo y línea.
3. **Comprueba si es un fallo del programa o de los datos**: `python3 pruebas/ejecutar.py` prueba todo con datos inventados y no toca los tuyos. Si dice «Todo en orden», el programa está bien y el problema está en los datos o en la red. Si algo falla, el resumen dice qué.
4. **Clasifícalo:**
   - **Sintaxis**: el programa ni arranca y el error lo dice al encender.
   - **Ejecución**: se cae o sale un error a mitad de algo (lo verás en el log).
   - **Lógica**: no hay ningún error, pero el resultado está mal (por ejemplo, una cuenta que no cuadra). Es el más difícil: compara lo que esperabas con lo que salió, paso a paso.
5. **Cuando lo arregles**, repite exactamente lo que fallaba para comprobar que ya no falla, y vuelve a pasar `python3 pruebas/ejecutar.py`.

Para pedir ayuda (a una persona o a una IA) lleva siempre tres cosas: **qué querías hacer, qué probaste y el mensaje de error exacto**.
