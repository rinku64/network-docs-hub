/* api.js — comunicación con el servidor y sincronización de datos.
   La página trabaja sobre una copia local (Sync.db). Al guardar se envía solo lo que cambió;
   si otra persona modificó lo mismo antes, el servidor avisa y se muestra su versión. */
(function (root) {
  'use strict';
  const COLS = ['sedes', 'vlans', 'switches', 'ips'];
  const SIN_EXPIRAR = ['login', 'yo', 'estado', 'configurar', 'cambiar-clave', 'verificar-clave'];

  class ErrorApi extends Error {
    constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
  }

  const Api = { alExpirar: null, tiempoMax: 25000 };   // tiempoMax: ms que se espera una respuesta antes de dar el servidor por caído (en campo se acorta)

  Api.llamar = async function (metodo, ruta, cuerpo, tiempo) {
    const control = typeof AbortController === 'function' ? new AbortController() : null;
    const reloj = control && setTimeout(() => control.abort(), tiempo || Api.tiempoMax);
    let r;
    try {
      r = await fetch('/api/' + ruta, {
        method: metodo, credentials: 'same-origin', signal: control ? control.signal : undefined,
        headers: metodo === 'POST' ? { 'Content-Type': 'application/json', 'X-Red': '1' } : {},
        body: metodo === 'POST' ? JSON.stringify(cuerpo || {}) : undefined
      });
    } catch (e) {
      throw new ErrorApi(0, 'Sin conexión con el servidor.');
    } finally { clearTimeout(reloj); }
    let data = {};
    try { data = await r.json(); } catch (e) { /* respuesta sin cuerpo */ }
    if (!r.ok) {
      const err = new ErrorApi(r.status, data.error || 'Error del servidor.');
      err.datos = data;
      if (r.status === 401 && Api.alExpirar && !SIN_EXPIRAR.includes(ruta.split('?')[0])) Api.alExpirar();
      throw err;
    }
    return data;
  };

  // Carga una librería pesada solo cuando hace falta (Excel, código QR). Devuelve lo que `obtener` extraiga de la ventana.
  const cargadas = {};
  Api.cargarScript = function (src, obtener) {
    if (!cargadas[src]) {
      cargadas[src] = new Promise((resolver, rechazar) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolver();
        s.onerror = () => { delete cargadas[src]; rechazar(new Error('No se pudo cargar ' + src)); };
        document.head.appendChild(s);
      });
    }
    return cargadas[src].then(obtener);
  };

  // Texto estable de un registro (claves ordenadas, sin _rev) para saber si cambió.
  const estable = o => JSON.stringify(o, (k, v) => {
    if (k === '_rev') return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v)) return Object.keys(v).sort().reduce((a, key) => { a[key] = v[key]; return a; }, {});
    return v;
  });
  const vaciar = o => { Object.keys(o).forEach(k => { delete o[k]; }); };

  const Sync = {
    db: { sedes: {}, vlans: {}, switches: {}, ips: {} }, // objeto fijo: se vacía y se llena, nunca se reemplaza
    snap: { sedes: {}, vlans: {}, switches: {}, ips: {} },
    rev: 0, pendHist: [], enviando: false, otraVez: false, sucio: false, intentos: 0, estado: 'ok', temporizador: null,
    onEstado: null, onRemoto: null,
    observadores: [],          // funciones(evento) que quieren enterarse de 'estado', 'cargado' y 'remoto' (el modo campo guarda su copia con esto)
    antesDeEnviar: null,       // función async opcional: si lanza un error, no se envía nada (el modo campo comprueba que sea la misma persona)
    noAplicados: [],           // cambios míos que el servidor no aceptó (conflicto o rechazo): se muestran para no perderlos en silencio

    avisar(ev) { this.observadores.forEach(f => { try { f(ev); } catch (e) { console.error(e); } }); },
    setEstado(e) { const cambio = e !== this.estado; this.estado = e; if (this.onEstado) this.onEstado(e); if (cambio) this.avisar('estado'); },

    // Cuántos cambios míos faltan por enviar.
    pendientes() { const { upserts, deletes } = this.diff(); return upserts.length + deletes.length; },
    tomarNoAplicados() { return this.noAplicados.splice(0); },

    // La copia de trabajo, en un objeto sencillo para guardarla (campo.js la cifra). De lo que ya está en el servidor solo se anota lo que
    // cambió: lo demás se reconstruye al restaurar.
    exportar() {
      const cambios = {};
      COLS.forEach(c => {
        cambios[c] = {};
        for (const id in this.db[c]) { const antes = this.snap[c][id]; if (antes !== estable(this.db[c][id])) cambios[c][id] = antes === undefined ? null : antes; }
        for (const id in this.snap[c]) if (!(id in this.db[c])) cambios[c][id] = this.snap[c][id];
      });
      return { rev: this.rev, db: this.db, cambios, pendHist: this.pendHist, sucio: this.sucio };
    },
    // Lo contrario de exportar(): deja la copia de trabajo como estaba, con los cambios sin enviar marcados para enviarse después.
    restaurar(e) {
      COLS.forEach(c => { vaciar(this.db[c]); vaciar(this.snap[c]); });
      COLS.forEach(c => {
        for (const id in e.db[c]) { this.db[c][id] = e.db[c][id]; this.snap[c][id] = estable(e.db[c][id]); }
        for (const id in (e.cambios[c] || {})) { const v = e.cambios[c][id]; if (v === null) delete this.snap[c][id]; else this.snap[c][id] = v; }
      });
      this.rev = e.rev; this.pendHist = e.pendHist || []; this.sucio = this.pendientes() > 0 || this.pendHist.length > 0;
    },

    async cargar() {
      COLS.forEach(c => { vaciar(this.db[c]); vaciar(this.snap[c]); });
      this.pendHist = []; this.sucio = false;
      const r = await Api.llamar('GET', 'datos?desde=0');
      COLS.forEach(c => r.registros[c].forEach(x => { this.db[c][x.id] = x; this.snap[c][x.id] = estable(x); }));
      this.rev = r.rev;
      this.avisar('cargado');
    },

    // Qué cambió respecto a lo último que se sabe del servidor.
    diff() {
      const upserts = [], deletes = [];
      COLS.forEach(c => {
        const mios = this.db[c], viejos = this.snap[c];
        for (const id in mios) if (viejos[id] !== estable(mios[id])) upserts.push({ col: c, id, data: mios[id], base: mios[id]._rev || 0 });
        for (const id in viejos) if (!(id in mios)) deletes.push({ col: c, id });
      });
      return { upserts, deletes };
    },

    // Mezcla lo que trajo el servidor. Devuelve true si algo cambió por culpa de otra persona.
    aplicar(r) {
      let cambio = false;
      COLS.forEach(c => {
        r.registros[c].forEach(rec => {
          const id = rec.id, loc = this.db[c][id], remoto = estable(rec);
          if (loc) {
            const local = estable(loc);
            if (local === remoto || local !== this.snap[c][id]) { loc._rev = rec._rev; this.snap[c][id] = remoto; return; } // igual, o tiene un cambio mío sin enviar: se conserva
          }
          this.db[c][id] = rec; this.snap[c][id] = remoto; cambio = true;
        });
      });
      r.borrados.forEach(b => {
        if (this.db[b.col][b.id]) { delete this.db[b.col][b.id]; cambio = true; }
        delete this.snap[b.col][b.id];
      });
      this.rev = r.rev;
      return cambio;
    },

    async guardar() {
      if (this.enviando) { this.otraVez = true; return { conflictos: [] }; }
      this.enviando = true; this.setEstado('guardando');
      const conflictos = [];
      try {
        do {
          this.otraVez = false; this.sucio = false;
          const { upserts, deletes } = this.diff(), historial = this.pendHist.splice(0);
          if (!upserts.length && !deletes.length && !historial.length) break;
          let r;
          try {
            if (this.antesDeEnviar) await this.antesDeEnviar();
            // lo que se hizo hace rato (sin conexión) lo dice en el historial, para que no parezca que se hizo al enviarlo
            const envio = historial.map(h => { const o = Object.assign({}, h); const t = Date.parse(o.hecho); delete o.hecho;
              if (t && Date.now() - t > 120000) o.detalle = ((o.detalle || '') + ' · hecho sin conexión el ' + new Date(t).toLocaleString('es-HN', { dateStyle: 'short', timeStyle: 'short' })).slice(0, 3000);
              return o; });
            r = await Api.llamar('POST', 'cambios', { upserts, deletes, historial: envio });
          }
          catch (e) { this.pendHist.unshift(...historial); this.ultimoDiff = { upserts, deletes }; throw e; }
          r.conflictos.forEach(c => {
            conflictos.push(c);
            const id = c.actual ? c.actual.id : c.id;
            if (this.db[c.col] && this.db[c.col][id]) this.noAplicados.push({ col: c.col, id, mio: JSON.parse(JSON.stringify(this.db[c.col][id])), actual: c.actual || null, motivo: 'Otra persona cambió lo mismo antes.' });
            if (c.actual) { this.db[c.col][c.actual.id] = c.actual; this.snap[c.col][c.actual.id] = estable(c.actual); }
            else { delete this.db[c.col][c.id]; delete this.snap[c.col][c.id]; }
          });
          this.aplicar(await Api.llamar('GET', 'datos?desde=' + this.rev)); // trae también lo mío, con su revisión nueva
        } while (this.otraVez);
        this.intentos = 0;
        this.setEstado('ok');
      } catch (e) {
        this.sucio = true;
        this.setEstado(e.codigo === 0 ? 'sinconexion' : 'ok');
        if (e.codigo === 0) { // sin conexión: se reintenta cada vez más despacio (5 s, 10 s... hasta 1 min)
          clearTimeout(this.reintento);
          this.reintento = setTimeout(() => this.guardar().catch(() => {}), Math.min(60000, 5000 * 2 ** this.intentos++));
        } else if (e.codigo >= 400 && e.codigo !== 401) {   // el servidor rechazó: volver a lo que él tiene (guardando antes lo mío para poder mostrarlo)
          ((this.ultimoDiff || {}).upserts || []).forEach(u => this.noAplicados.push({ col: u.col, id: u.id, mio: JSON.parse(JSON.stringify(u.data)), actual: null, motivo: e.message }));
          await this.cargar().catch(() => {});
        }
        throw e;
      } finally { this.enviando = false; }
      return { conflictos };
    },

    async sondear() {
      if (this.enviando || this.sucio || this.pendHist.length) return false; // hay algo mío por enviar: primero eso
      let r;
      try { r = await Api.llamar('GET', 'datos?desde=' + this.rev); }
      catch (e) { if (e.codigo === 0) this.setEstado('sinconexion'); return false; }
      if (this.estado === 'sinconexion') this.setEstado('ok');
      const cambio = this.aplicar(r);
      if (cambio) { if (this.onRemoto) this.onRemoto(); this.avisar('remoto'); }
      return cambio;
    },

    iniciarSondeo(ms) {
      this.detener();
      this.temporizador = setInterval(() => { if (!document.hidden) this.sondear(); }, ms);
      this.alVolver = () => { if (!document.hidden) this.sondear(); };
      document.addEventListener('visibilitychange', this.alVolver);
    },
    detener() {
      clearInterval(this.temporizador); clearTimeout(this.reintento);
      if (this.alVolver) document.removeEventListener('visibilitychange', this.alVolver);
    }
  };

  root.RedApi = Api;
  root.RedSync = Sync;
})(window);
