# Modo campo: trabajar sin conexión

Para quien sale con la laptop a tomar datos donde no hay conexión con el servidor. Lo que anotes en el **Mapa de red** se guarda en la laptop y se envía solo al volver a la red de la empresa.

## Antes de salir (una sola vez por laptop)

1. Con la laptop **en la red de la empresa**, entra a la plataforma y abre **Ajustes → Trabajar sin conexión (campo)**.
2. Pulsa **Preparar esta laptop** y escribe tu contraseña. Se comprueba con el servidor y con ella se cifra una copia del Mapa de red dentro del navegador.
3. Comprueba que dice **«Preparada para …»** y **«abierta»**.

Después no hay que hacer nada más: la copia se mantiene al día sola mientras trabajas conectado.

> Usa **siempre el mismo navegador** en esa laptop, con la dirección segura (`https://…`) que te dio el desarrollador. La copia vive dentro de ese navegador: si borras los datos del sitio, se borra.

## En campo, sin conexión

1. Abre la plataforma en el navegador (carga aunque no haya red).
2. Verás **«Sin conexión»**: escribe tu contraseña para abrir la copia.
3. Trabaja normal en el Mapa de red. Arriba verás **«Sin conexión · N cambios por enviar»**.
4. Puedes cerrar el navegador o apagar la laptop: **lo que anotaste no se pierde**. Al abrir de nuevo, escribes la contraseña y sigue ahí.

**Qué funciona sin conexión:** todo el Mapa de red (ver, buscar, anotar, editar), Comandos de switches, la calculadora de subredes y Exportar.
**Qué no:** crear usuarios, cambiar la contraseña, dos pasos, importar desde Excel y los respaldos. Eso espera a que vuelvas a la red.

## Al volver a la red de la empresa

- Si tu sesión sigue abierta, tus cambios se envían solos cuando vuelve la conexión.
- Si no, aparece **«Ya hay conexión con el servidor. Inicia sesión para enviar tus cambios»**: pulsa el botón, entra con tu usuario, contraseña y código de dos pasos, y se envían. La pantalla dirá cuántos cambios se enviaron.
- En el **Historial** quedan a tu nombre y con la nota «hecho sin conexión el …», con la fecha en que los hiciste (no la del envío).

### Si otra persona cambió lo mismo mientras estabas fuera
No se pisa nada en silencio. Gana lo que ya estaba en el servidor, y **tu versión se conserva** en una ventana «Cambios que no se pudieron aplicar», donde puedes revisarla, **descargarla** y repetir tu cambio si hace falta. También la encuentras después en Ajustes → Trabajar sin conexión.

## Seguridad: qué debes saber

- La copia está **cifrada con tu contraseña**. Sin ella no se puede leer, ni siquiera quitando el disco de la laptop. Por eso una contraseña larga es importante.
- Cada laptop guarda la copia **de una sola persona**. Si otra persona entra en esa laptop, no puede abrirla ni borrarla por accidente: tiene que quitarla el dueño (Ajustes → *Quitar la copia de este equipo*).
- Si pasan **más de 14 días** sin conectarte a la empresa, la copia se bloquea hasta que lo hagas (así no se trabaja con datos muy viejos).
- Cerrar sesión **cierra la copia**: hay que escribir la contraseña otra vez. En una laptop compartida, cierra sesión al terminar.
- **Si pierdes o te roban la laptop:** avisa de inmediato al desarrollador, que desactiva tu cuenta, y cambia tu contraseña. Conviene que las laptops tengan el disco cifrado (BitLocker en Windows, cifrado de disco en Linux).
- Si cambias tu contraseña **desde otro equipo**, la copia de esta laptop ya no se abre con la nueva. Quítala en Ajustes y vuelve a prepararla (antes asegúrate de que no tenga cambios sin enviar).

## Si algo falla

| Problema | Qué hacer |
|---|---|
| «Preparar esta laptop» no aparece o dice que el navegador no puede | Abre la plataforma con `https://…` (no `http://`) y con el certificado instalado (ver *Guía del administrador*, sección 5). |
| Sin conexión, la página no abre | La laptop nunca abrió la plataforma con conexión después de que el desarrollador la actualizó. Hay que abrirla una vez en la red de la empresa. |
| «Esa contraseña no abre la copia de esta laptop» | Es otra contraseña. Si la cambiaste en otro equipo: quita la copia y vuelve a prepararla estando conectada. |
| «Copia vencida» | Conéctate a la red de la empresa e inicia sesión. |
| «La sesión abierta en este navegador es de otra persona» | Otra persona entró en ese navegador. Pulsa «Iniciar sesión» y entra con tu cuenta. |
