/* arranque.js — enciende la plataforma cuando ya se cargaron todos los módulos. */
// Deja la página disponible sin conexión (modo campo). Solo funciona con HTTPS o en la propia PC; si no se puede, todo sigue igual.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
window.Plataforma.iniciar();
