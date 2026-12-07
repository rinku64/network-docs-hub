/* tema.js — aplica el modo claro u oscuro elegido antes de pintar la página (así no parpadea al cargar). */
try { var t = localStorage.getItem('tema'); if (t === 'claro' || t === 'oscuro') document.documentElement.setAttribute('data-tema', t); } catch (e) { /* sin almacenamiento: se usa el del sistema */ }
