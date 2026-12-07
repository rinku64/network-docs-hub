/* campo.js — modo campo: seguir trabajando en el Mapa de red sin conexión con el servidor y enviar los cambios al volver.
   Cómo funciona, en sencillo:
   · En una laptop «preparada» se guarda una copia del Mapa de red DENTRO del navegador, cifrada con la contraseña de la persona
     (PBKDF2 + AES-GCM). Sin la contraseña, la copia no se puede leer. Esa misma contraseña es la que abre la copia sin conexión.
   · Cada cambio se guarda también en esa copia, así que no se pierde aunque se cierre el navegador o se apague la laptop.
   · Al volver a la red de la empresa, la persona inicia sesión (con sus dos pasos) y los cambios se envían con el control de versiones
     de siempre: si alguien más tocó lo mismo, no se pisa (se avisa y se conserva lo tuyo para que lo revises).
   Este archivo solo guarda y cifra; las pantallas están en plataforma.js. */
(function (root) {
  'use strict';
  const ITERACIONES = 600000;     // vueltas de PBKDF2: hacen lento adivinar la contraseña si roban la laptop
  const DIAS_MAXIMOS = 14;        // sin tocar el servidor más de este tiempo, la copia se bloquea hasta reconectarse
  const CLAVE_SESION = 'campo-llave';
  const codificar = t => new root.TextEncoder().encode(t), decodificar = b => new root.TextDecoder().decode(b);   // se crean al usarlos (no todos los entornos de prueba los traen)

  /* ---------- dónde se guarda (IndexedDB; las pruebas pueden poner otro con window.__CAMPO_ALMACEN__) ---------- */
  function abrirIDB() {
    return new Promise((ok, mal) => {
      const r = root.indexedDB.open('plataforma-redes-campo', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('k');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
    });
  }
  const pedir = (modo, hacer) => abrirIDB().then(db => new Promise((ok, mal) => {
    const t = db.transaction('k', modo), q = hacer(t.objectStore('k'));
    t.oncomplete = () => { db.close(); ok(q && q.result); };
    t.onerror = t.onabort = () => { db.close(); mal(t.error); };
  }));
  const idb = { get: k => pedir('readonly', s => s.get(k)), set: (k, v) => pedir('readwrite', s => s.put(v, k)), del: k => pedir('readwrite', s => s.delete(k)) };
  const almacen = () => root.__CAMPO_ALMACEN__ || (root.indexedDB ? idb : null);

  /* ---------- cifrado ---------- */
  const alfa = u8 => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return root.btoa(s); };
  const deAlfa = t => Uint8Array.from(root.atob(t), c => c.charCodeAt(0));
  async function derivar(clave, sal, iter) {
    const base = await root.crypto.subtle.importKey('raw', codificar(clave), 'PBKDF2', false, ['deriveKey']);
    return root.crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  async function cifrar(llave, obj) {
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const datos = await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, llave, codificar(JSON.stringify(obj)));
    return { iv, datos };
  }
  async function descifrar(llave, reg) {
    try { return JSON.parse(decodificar(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: reg.iv }, llave, reg.datos))); }
    catch (e) { const err = new Error('La contraseña no abre la copia de este equipo.'); err.codigo = 'clave'; throw err; }
  }

  /* ---------- estado en memoria ---------- */
  const Campo = {
    llave: null,            // la llave de esta visita (solo en memoria y, mientras dure esta pestaña, en sessionStorage)
    meta: null,             // quién es la dueña de la copia y cuándo se hizo
    pendiente: null,        // cambios sin enviar que se encontraron al iniciar sesión (los toma el Mapa)
    ajena: null,            // la copia de este equipo es de otra persona (con cambios sin enviar, no se toca)
    sinServidor: false,     // true mientras se trabaja desde la copia, sin haber hablado con el servidor
    noAplicados: [],        // cambios míos que el servidor no aceptó, guardados para revisarlos
    DIAS_MAXIMOS, ITERACIONES
  };

  Campo.soporta = () => !!(root.crypto && root.crypto.subtle && almacen());
  Campo.leerMeta = async () => { if (!Campo.soporta()) return null; try { return (await almacen().get('meta')) || null; } catch (e) { return null; } };
  Campo.tieneLlave = () => !!Campo.llave;

  const ahoraISO = () => new Date().toISOString();
  Campo.diasSinContacto = meta => (meta && meta.ultimoContacto ? (Date.now() - Date.parse(meta.ultimoContacto)) / 86400000 : Infinity);

  async function guardarLlaveSesion() {
    try { root.sessionStorage.setItem(CLAVE_SESION, alfa(new Uint8Array(await root.crypto.subtle.exportKey('raw', Campo.llave)))); } catch (e) { /* solo dura esta visita */ }
  }
  Campo.recuperarLlaveSesion = async () => {      // al recargar la página en la misma pestaña no se vuelve a pedir la contraseña
    if (Campo.llave) return true;
    try {
      const t = root.sessionStorage.getItem(CLAVE_SESION);
      if (!t) return false;
      Campo.llave = await root.crypto.subtle.importKey('raw', deAlfa(t), 'AES-GCM', true, ['encrypt', 'decrypt']);
      return true;
    } catch (e) { return false; }
  };
  Campo.bloquear = () => { Campo.llave = null; Campo.pendiente = null; try { root.sessionStorage.removeItem(CLAVE_SESION); } catch (e) { /* nada */ } };

  /* ---------- guardar la copia ---------- */
  let espera = null, escribiendo = Promise.resolve();
  async function escribirCopia() {
    const Sync = root.RedSync;
    if (!Campo.llave || !Campo.meta || !Sync) return;
    const carga = { estado: Sync.exportar(), noAplicados: Campo.noAplicados };
    const reg = await cifrar(Campo.llave, carga);
    reg.copia = ahoraISO();
    const meta = Object.assign({}, Campo.meta, { ultimaCopia: reg.copia });
    if (Sync.estado === 'ok' && !Campo.sinServidor) meta.ultimoContacto = reg.copia;   // hubo conversación reciente con el servidor
    await almacen().set('bov', reg);
    await almacen().set('meta', meta);
    Campo.meta = meta;
  }
  // Se guarda un instante después del último cambio (así escribir varias cosas seguidas no repite el trabajo) y siempre en orden.
  Campo.guardarCopia = () => { escribiendo = escribiendo.then(escribirCopia).catch(e => console.error('Copia de campo:', e)); return escribiendo; };
  Campo.programar = () => {
    if (!Campo.llave || !Campo.meta) return;
    clearTimeout(espera); espera = setTimeout(Campo.guardarCopia, 400);
  };
  Campo.guardarYa = () => { clearTimeout(espera); return Campo.llave && Campo.meta ? Campo.guardarCopia() : Promise.resolve(); };
  if (root.RedSync) root.RedSync.observadores.push(() => Campo.programar());
  if (root.addEventListener) {
    root.addEventListener('pagehide', () => { Campo.guardarYa(); });
    if (root.document) root.document.addEventListener('visibilitychange', () => { if (root.document.hidden) Campo.guardarYa(); });
  }

  /* ---------- preparar, abrir, cambiar de contraseña, quitar ---------- */
  // Prepara este equipo para la persona que ya inició sesión (la contraseña ya se comprobó con el servidor).
  Campo.preparar = async (usuario, clave, plataforma) => {
    const sal = root.crypto.getRandomValues(new Uint8Array(16));
    Campo.llave = await derivar(clave, sal, ITERACIONES);
    Campo.meta = { usuario: usuario.usuario, nombre: usuario.nombre, rol: usuario.rol, sal, iter: ITERACIONES, preparada: ahoraISO(), ultimaCopia: null, ultimoContacto: ahoraISO(), plataforma: plataforma || {} };
    Campo.noAplicados = []; Campo.ajena = null;
    await almacen().set('meta', Campo.meta);
    await guardarLlaveSesion();
    await Campo.guardarYa();
  };

  // Al iniciar sesión con contraseña: si este equipo ya está preparado para esta persona, se abre su copia y se ve si quedó algo sin enviar.
  Campo.alEntrar = async (clave, usuario) => {
    Campo.pendiente = null; Campo.ajena = null; Campo.noAplicados = [];
    const meta = await Campo.leerMeta();
    Campo.meta = meta;
    if (!meta) return { estado: 'sin-copia' };
    const reg = await almacen().get('bov');
    if (meta.usuario !== usuario.usuario) {
      Campo.llave = null;                  // de otra persona: no se puede leer ni se toca (podría tener cambios sin enviar)
      Campo.ajena = { usuario: meta.usuario, nombre: meta.nombre };
      return { estado: 'ajena' };
    }
    const llave = await derivar(clave, meta.sal, meta.iter || ITERACIONES);
    if (reg) {
      let carga;
      try { carga = await descifrar(llave, reg); }
      catch (e) { Campo.llave = null; return { estado: 'clave-distinta' }; }   // la contraseña cambió en otro equipo: la copia vieja se conserva sin tocar
      Campo.noAplicados = carga.noAplicados || [];
      const e = carga.estado;
      if (e && (e.sucio || (e.pendHist || []).length || Object.values(e.cambios || {}).some(c => Object.keys(c).length))) Campo.pendiente = e;
    }
    Campo.llave = llave;
    await guardarLlaveSesion();
    return { estado: 'abierta', pendiente: !!Campo.pendiente };
  };

  // Sin conexión: abre la copia con la contraseña. Devuelve lo guardado o lanza un error con codigo 'clave' o 'caducada'.
  Campo.desbloquear = async clave => {
    const meta = await Campo.leerMeta(); if (!meta) { const e = new Error('Este equipo no tiene copia de campo.'); e.codigo = 'sin-copia'; throw e; }
    Campo.meta = meta;
    if (Campo.diasSinContacto(meta) > DIAS_MAXIMOS) { const e = new Error('La copia de este equipo tiene más de ' + DIAS_MAXIMOS + ' días sin conectarse a la empresa. Conéctate a la red de la empresa e inicia sesión para renovarla.'); e.codigo = 'caducada'; throw e; }
    const reg = await almacen().get('bov'); if (!reg) { const e = new Error('La copia de este equipo está vacía.'); e.codigo = 'sin-copia'; throw e; }
    let llave;
    if (clave == null) { if (!(await Campo.recuperarLlaveSesion())) { const e = new Error('Escribe tu contraseña.'); e.codigo = 'clave'; throw e; } llave = Campo.llave; }
    else llave = await derivar(clave, meta.sal, meta.iter || ITERACIONES);
    const carga = await descifrar(llave, reg);
    Campo.llave = llave; await guardarLlaveSesion();
    Campo.noAplicados = carga.noAplicados || [];
    return carga.estado;
  };

  // Cambió la contraseña en este equipo: la copia se vuelve a cifrar con la nueva.
  Campo.cambiarClave = async nueva => {
    if (!Campo.llave || !Campo.meta) return;
    const sal = root.crypto.getRandomValues(new Uint8Array(16));
    Campo.llave = await derivar(nueva, sal, ITERACIONES);
    Campo.meta = Object.assign({}, Campo.meta, { sal, iter: ITERACIONES });
    await almacen().set('meta', Campo.meta);
    await guardarLlaveSesion();
    await Campo.guardarYa();
  };

  // Lo que el Mapa debe cargar en lugar de pedirlo al servidor: la copia (sin conexión) o los cambios que quedaron sin enviar.
  Campo.tomarPrevio = () => {
    let r = null;
    if (Campo.sinServidor && Campo.estadoInicial) r = { estado: Campo.estadoInicial, enviar: false };
    else if (Campo.pendiente) r = { estado: Campo.pendiente, enviar: true };
    Campo.estadoInicial = null; Campo.pendiente = null;
    return r;
  };

  Campo.quitar = async () => {
    clearTimeout(espera);
    Campo.bloquear(); Campo.meta = null; Campo.ajena = null; Campo.noAplicados = [];
    if (almacen()) { await almacen().del('bov'); await almacen().del('meta'); }
  };

  // Cambios que el servidor no aceptó: se guardan junto a la copia hasta que la persona los revise.
  Campo.recogerNoAplicados = () => {
    const nuevos = root.RedSync.tomarNoAplicados();
    if (nuevos.length) { Campo.noAplicados = Campo.noAplicados.concat(nuevos); Campo.programar(); }
    return nuevos;
  };
  Campo.descartarNoAplicados = () => { Campo.noAplicados = []; Campo.programar(); };

  root.RedCampo = Campo;
  if (typeof module !== 'undefined') module.exports = Campo;
})(typeof window !== 'undefined' ? window : globalThis);
