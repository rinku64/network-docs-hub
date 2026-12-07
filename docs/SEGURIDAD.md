# Seguridad

Este documento explica **qué protege Mapa de red, cómo, y qué no cubre**. Está pensado para que el departamento y su jefe puedan revisarlo.

## 1. Qué hay que proteger
- **Datos de la red:** direcciones IP, switches, puertos y ubicaciones. Un mapa así facilita un ataque si cae en manos equivocadas.
- **Datos de personas:** nombres de empleados asociados a equipos y departamentos.
- **Las cuentas** de quienes usan la herramienta, en especial la del administrador.
- **La integridad:** que nadie cambie datos sin que quede rastro, y que nada se pierda.

## 2. Quién puede usarlo (resumen)
Solo personas con una cuenta creada por el desarrollador (o por el jefe, si el desarrollador le dio ese permiso, y solo de usuario normal), y solo desde PCs de las redes que él permita. No existe registro público ni cuentas compartidas. Un rol de solo lectura permite al jefe ver todo sin poder cambiar nada.

## 3. Controles incluidos

| Riesgo | Control |
|---|---|
| Alguien de otra red intenta conectarse | **Lista de redes permitidas** (`--permitir`): las PCs que no están en ella no reciben ni respuesta. El servidor además nace cerrado: solo atiende a su propia PC hasta que se active `--lan`. |
| Espiar contraseñas o datos en la red | **HTTPS** (TLS 1.2 o superior) con certificado de una autoridad propia. Con `--lan` el programa **se niega a arrancar sin cifrado**. Las cookies son `Secure` y se usan con prefijo `__Host-`. Cabecera HSTS. |
| Adivinar contraseñas | Contraseña mínima de 12 caracteres, sin el usuario y sin claves comunes. **Bloqueo temporal** tras varios intentos fallidos (por usuario+PC, por PC y por usuario). Guardadas con **scrypt** (resistente a ataques masivos); nunca en texto legible. |
| Robo de una contraseña | **Verificación en dos pasos (TOTP, RFC 6238)** opcional por cuenta, con código QR; cada código sirve una sola vez (anti-repetición). Recomendada para el administrador. |
| El administrador conoce las contraseñas de otros | No: al crear una cuenta solo se da un **código temporal** y la persona elige la suya al entrar. |
| Sesiones robadas o abandonadas | Cookie `HttpOnly` y `SameSite=Strict`; cierre por **2 horas sin uso** y a las **12 horas** en todo caso; al desactivar una cuenta, cambiar su rol o su contraseña se cierran sus sesiones. |
| Cambiar datos sin permiso | **Roles revisados en el servidor** (no solo ocultando botones). Solo el administrador elimina sedes, VLANs e IPs, gestiona usuarios y descarga respaldos. |
| Pedidos falsos desde otra página (CSRF) | Cabecera obligatoria propia, verificación de `Origin` y de `Sec-Fetch-Site`, cookie `SameSite=Strict`. |
| «DNS rebinding» (una página maliciosa que apunta a tu servidor) | El servidor rechaza peticiones dirigidas a nombres que no son suyos (error 421). |
| Inyección de código en la página (XSS) | Todo dato se escapa antes de mostrarse, y una política de contenido (CSP) impide ejecutar scripts que no sean los del programa. |
| Inyección SQL | Todas las consultas usan parámetros, nunca texto armado a mano. |
| Archivos del servidor expuestos | Solo se sirve la carpeta `web/`; se probó contra intentos de salir de ella (`../`). |
| Servidor saturado | Máximo de conexiones simultáneas, tiempos límite por conexión, tamaño máximo de cada petición. |
| Falsificar quién hizo qué | El historial usa la **cuenta autenticada**; el servidor ignora el nombre que envíe la página. |
| Dos personas editando lo mismo | Control de versiones por registro: el segundo recibe aviso y ve lo que se guardó antes (no se pisa en silencio). |
| Robo o pérdida de una laptop con la copia de campo | La copia del Mapa de red guardada en la laptop (modo campo, ver `docs/MODO_CAMPO.md`) va **cifrada con la contraseña de su dueño** (PBKDF2-SHA256 de 600 000 vueltas + AES-256-GCM): sin la contraseña no se lee. Se prepara solo a petición (con la contraseña comprobada en el servidor), es de una sola persona por laptop, se bloquea tras 14 días sin conectarse y se borra al «Quitar la copia». La llave no se guarda en disco: solo en memoria y, mientras dure la pestaña, en la sesión del navegador. |
| Enviar cambios hechos sin conexión a nombre de otra persona | Antes de enviarlos se comprueba que la sesión abierta sea de quien los hizo; el servidor valida igual que siempre (rol, versiones). En el historial quedan con «hecho sin conexión el …». |
| Ver documentos ajenos | Cada documento tiene dueño. Solo lo ven su dueño, las personas con quienes lo compartió (*Solo ver* o *Puede editar*) y el desarrollador. Mover, compartir y eliminar es solo del dueño. Se comprueba en el servidor; lo que alguien no puede ver responde «no existe». En la papelera, lo compartido deja de verse. |
| Subir un archivo dañino a Documentos | Solo se aceptan PDF, Word, Excel, PowerPoint, imágenes, TXT, CSV, ZIP y RAR, y se comprueba que **el contenido sea de verdad de ese tipo** (un programa renombrado a `.pdf` se rechaza). Se guarda con un código al azar, nunca con el nombre que trae. La descarga va siempre como archivo. La vista previa la dibuja la propia página (pdf.js sin ejecutar código del PDF, SheetJS, mammoth): los bytes llegan como datos «encerrados» (sandbox) y lo que sale del Word se limpia (solo texto, tablas, enlaces web e imágenes propias). Todas las librerías van incluidas, no se cargan de internet. Si un ZIP trae programas, se avisa. Máximo 20 MB. |
| Perder o pisar documentos | Reemplazar crea una versión nueva y conserva las anteriores; si dos personas guardan a la vez, la segunda recibe aviso. Eliminar es «a la papelera» y se restaura. Cada archivo lleva su huella SHA-256: si se daña en el disco, no se entrega y se avisa. Todo queda en la bitácora del módulo (quién subió, abrió, descargó, compartió, editó o eliminó, y desde qué IP), exportable a PDF. |
| Perder datos | Respaldo automático diario (30 copias), copia horaria de los documentos nuevos, respaldo manual y restauración documentada. |
| No enterarse de un problema | **Bitácora de seguridad**: accesos correctos y fallidos, PCs rechazadas, altas y cambios de cuentas, dos pasos, respaldos. Visible solo para el administrador. Más `datos/servidor.log`. |
| Perder el acceso de administrador | Comandos de recuperación que solo funcionan desde la PC servidora. |
| Archivos con permisos laxos | `datos/` y sus archivos se crean solo legibles por su dueño (700/600). |

## 4. Qué NO cubre (riesgos que quedan)
Ser honestos con esto es parte de la seguridad:

1. **Acceso físico o de administrador a la PC servidora.** Quien pueda leer la carpeta `datos/` lee todo (la base y los respaldos no están cifrados, y la llave secreta de los dos pasos debe guardarse legible para poder verificar). **Mitigación:** cifrado de disco, contraseña y bloqueo de pantalla en esa PC, y que no la use cualquiera.
2. **Una laptop de campo comprometida o con contraseña débil.** La copia cifrada es tan fuerte como la contraseña de su dueño: una frase larga hace inútil adivinarla aunque roben el disco. Si alguien conoce la contraseña y tiene la laptop, puede abrirla. **Mitigación:** disco cifrado en las laptops, avisar de inmediato si se pierde una (se desactiva la cuenta y se cambia la contraseña; la copia que ya esté en esa laptop no se puede borrar a distancia).
2b. **Una PC de un usuario con virus.** Si el equipo de un técnico está infectado, el atacante puede usar su sesión. **Mitigación:** antivirus, dos pasos, cerrar sesión al terminar, y desactivar cuentas de quien sospeche.
3. **Contraseñas débiles o compartidas** de las personas, pese a las reglas. **Mitigación:** capacitar y activar dos pasos a todos, no solo al administrador.
4. **Respaldos y Excel en otros lugares.** Una vez descargados, ya no los protege este programa. No subirlos a nubes públicas ni a GitHub.
5. **El certificado de la autoridad (`ca.key`).** Si se filtra, alguien podría emitir certificados falsos que las PCs aceptarían. **Mitigación:** solo en la PC servidora, permisos 600, respaldarla en un lugar seguro y, si hay duda, renovar la autoridad.
6. **Denegación de servicio masiva.** Las defensas básicas no detienen un ataque deliberado desde dentro de la red permitida.
7. **Es una herramienta interna**, no está pensada para publicarse en internet. No la expongas fuera de la red interna.
8. **No hay revisión externa.** Está probado de forma automática (ver `pruebas/`), pero no ha pasado por una auditoría independiente. Si va a guardar información sensible de toda la empresa, conviene pedir una revisión a quien dirija seguridad informática.

## 5. Lista de verificación antes de usarlo con el equipo
- [ ] Arrancado con `--lan --https --permitir <redes del departamento>` (o `datos/config.json` equivalente).
- [ ] `ca.crt` instalado en cada PC y comprobada su huella SHA-256.
- [ ] Cortafuegos de la PC servidora limitado a esas redes.
- [ ] Cuenta de administrador con **dos pasos activados**.
- [ ] Cada persona con su propia cuenta; el jefe con cuenta *Jefe (master)* (solo ve).
- [ ] La PC servidora con disco cifrado, bloqueo de pantalla y actualizaciones al día.
- [ ] Respaldo semanal copiado fuera de esa PC (y probado al menos una vez que se puede restaurar).
- [ ] Alguien responsable de revisar la Bitácora de seguridad.
- [ ] Laptops de campo con el disco cifrado, y quienes las usan con una contraseña larga y dos pasos (ver `docs/MODO_CAMPO.md`).
- [ ] Anotada la fecha de vencimiento del certificado (825 días).
- [ ] Permiso por escrito del jefe / de seguridad informática para usar la herramienta.

## 6. Si pasa algo (respuesta a incidentes)
**Sospecha de una cuenta comprometida:** (1) desactívala en *Usuarios* (cierra su sesión de inmediato), (2) revisa la Bitácora y el *Historial* para ver qué hizo, (3) genera un código temporal nuevo cuando se aclare, (4) si era la del administrador, cambia su contraseña y revisa todas las demás cuentas.

**Intentos de acceso desde PCs no permitidas** (aparecen como «PC no permitida»): anota las IPs, avisa a seguridad de la red; no requiere acción en la herramienta, ya fueron rechazadas.

**Pérdida o robo de la PC servidora:** considera todo su contenido expuesto. Instala el programa en otra PC, restaura el último respaldo, crea la autoridad y las cuentas de nuevo (`--renovar-autoridad`), y cambia las contraseñas.

**Datos dañados o borrados por error:** detén el servidor y restaura el respaldo de un día anterior (ver Guía del administrador, sección 8).

## 7. Datos personales
La herramienta guarda nombres de empleados y los equipos que usan. Úsala solo para la documentación de la red, limita la cuenta de administrador a quien lo necesite, y borra o desactiva las cuentas de quien deja la empresa. El historial conserva *quién hizo qué* por transparencia; no registra nada más de las personas.

## 8. Cómo se probó
`python3 pruebas/ejecutar.py` ejecuta casi 200 comprobaciones automáticas, entre ellas: roles y permisos, intentos de saltarse la interfaz, bloqueo por intentos, dos pasos (con el vector oficial de la norma), anti-repetición de códigos, caducidad de sesiones, HTTPS real con certificado, rechazo sin certificado de confianza, cabeceras y cookies, redes permitidas, protección contra `../`, y migración de bases anteriores. Se recomienda ejecutarlas después de cada actualización.
