/* documentos.js — módulo «Gestor de documentos» (basado en una página de documentos hecha en colaboración, llevada a la plataforma con su misma forma de trabajar):
   cada persona guarda sus documentos en sus carpetas, los comparte con quien quiera (solo ver o también editar), ve lo que le
   compartieron, tiene su papelera y su bitácora con filtros y exportación a PDF. El desarrollador hace de SuperAdmin: ve lo de todos.
   Las vistas previas se dibujan dentro de la página con el diseño de la plataforma: PDF (pdf.js), Word (mammoth), Excel (SheetJS),
   PowerPoint (sus textos, diapositiva por diapositiva), imágenes, TXT y CSV (editables) y el contenido de un ZIP. Nada sale a internet.
   Quién puede qué lo decide el servidor (mapa_red/archivos.py); aquí solo se esconden los botones que no corresponden.
   Rutas: #/documentos  #/documentos/c/<carpeta>  #/documentos/d/<documento>  #/documentos/compartidos  #/documentos/papelera
          #/documentos/bitacora  #/documentos/todos (desarrollador) */
(function () {
  'use strict';
  const Plat = window.Plataforma, Api = window.RedApi;
  const { esc, num, toast, abrir, cerrar, fechaCorta, haceCuanto, ico } = Plat;

  const PREVIA_TEXTO = 1024 * 1024;    // lo que se puede ver y editar de un TXT o CSV
  const PREVIA_FILAS = 300;            // filas de una hoja de Excel o de un CSV
  const PREVIA_COLUMNAS = 40;
  const PREVIA_MAX = 20 * 1048576;
  const SUBIDA_ESPERA = 180000;        // ms: un archivo de 20 MB por una red lenta tarda
  const ZOOM = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  const cache = {};                    // ruta → últimos datos recibidos (se pinta con ellos mientras llegan los nuevos: la página no salta)
  const detalles = {};                 // id → documento con versiones y permiso
  let meta = { max: 20 * 1048576, tipos: [], legible: '' }, resumen = null;
  let busqueda = '', resultados = null, esperaBusqueda = null;
  let filtroBusq = { tipo: '', desde: '', hasta: '' };          // filtros de la búsqueda (traídos de la versión nueva de la página original)
  let filtroComp = { q: '', por: '', permiso: '', tipo: '' };   // filtros de «Compartidos conmigo» (se filtra en la página: la lista ya está)
  let previa = { id: null, version: null }, hoja = 0, editando = false;
  let pdf = { doc: null, escala: 'ancho', ancho: 0, observador: null, id: null };
  let elegidos = [], subiendo = false, archivoSoltado = null, destinoMover = null, personas = null;
  let filtros = { u: '', a: '', desde: '', hasta: '', q: '' }, paginaBitacora = 1;
  const abiertos = new Set();          // documentos ya anotados como «abiertos» en esta visita (la bitácora no se llena al repintar)
  let guardada = null;                 // la vista previa ya dibujada: si nada cambió, se reutiliza al repintar (sin parpadeo ni saltos)
  let busquedaEn = null;               // pantalla donde se escribió la búsqueda: se conserva al abrir un resultado y volver
  let contexto = null;                 // { ids, nombres, desde }: la lista desde la que se abrió un documento (para «Anterior / Siguiente»)
  let pila = [], salio = false;        // pantallas del módulo por las que se pasó en esta pestaña (para «Volver»)
  const posiciones = {};               // pantalla → hasta dónde se había bajado (al volver, se regresa al mismo punto)
  let enfocar = null;                  // botón de navegación que tenía el foco: se le devuelve al repintar
  let volvio = false;                  // la pantalla que se muestra es un regreso a la anterior

  /* ---------- utilidades ---------- */
  const yo = () => Plat.yo() || {}, dev = () => Plat.esAdmin();
  const tam = n => n >= 1048576 ? (n / 1048576).toLocaleString('es-HN', { maximumFractionDigits: 1 }) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : num(n) + ' B';
  // Carpetas: mismo formato que los documentos («hace 2 d»), pero dice «creada» porque es otra fecha.
  // Quién subió la última versión: solo si no fue el dueño (p. ej. alguien con permiso de editar); si no, se repite en cada fila.
  const quienSubio = a => (a.subio && a.subio !== a.dueno ? ` <span class="suave">· ${esc(a.subio)}</span>` : '');
  const fechaCarpeta = c => `<span title="Creada el ${esc(fechaCorta(c.creada))}">creada ${esc(haceCuanto(c.creada))}</span>`;
  const fecha = iso => (iso ? new Date(iso).toLocaleDateString('es-HN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const ext = n => { const i = String(n).lastIndexOf('.'); return i < 0 ? '' : String(n).slice(i + 1).toLowerCase(); };
  const base = n => { const i = String(n).lastIndexOf('.'); return i < 0 ? String(n) : String(n).slice(0, i); };
  const grupoTipo = e => ({ pdf: 'pdf', doc: 'word', docx: 'word', xls: 'excel', xlsx: 'excel', csv: 'excel', ppt: 'ppt', pptx: 'ppt', png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', zip: 'zip', rar: 'zip' }[e] || 'texto');
  const GRUPOS = { pdf: 'PDF', word: 'Word', excel: 'Excel / CSV', ppt: 'PowerPoint', img: 'Imágenes', texto: 'Texto', zip: 'Comprimidos' };   // claves = GRUPOS de archivos.py
  const opciones = (lista, elegido) => lista.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(elegido) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const plano = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();   // como plano() de archivos.py: sin tildes ni mayúsculas
  const buscando = () => !!(busqueda.trim() || filtroBusq.tipo || filtroBusq.desde || filtroBusq.hasta);
  const insignia = e => `<span class="doc-ext" data-tipo="${esc(grupoTipo(e))}">${esc(String(e || '?').toUpperCase())}</span>`;
  const icoCarpeta = '<span class="doc-ico-carpeta" aria-hidden="true">' + ico('archivos') + '</span>';
  const enDocs = () => Plat.ruta().seccion === 'documentos';
  const plural = (n, uno, varios) => num(n) + ' ' + (n === 1 ? uno : varios);
  const url = (id, que, v) => '/api/documentos/' + id + '/' + que + (v ? '?version=' + v : '');
  const PERMISO = { dueno: 'Propietario', editar: 'Puede editar', ver: 'Solo ver' };
  const VISTA = { pdf: 'pdf', docx: 'word', xlsx: 'excel', xls: 'excel', csv: 'csv', txt: 'texto', pptx: 'ppt', png: 'imagen', jpg: 'imagen', jpeg: 'imagen', gif: 'imagen', webp: 'imagen', zip: 'zip' };

  function leerRuta(resto) {
    const [a, b] = String(resto || '').split('/');
    if (a === 'd') return { tipo: 'detalle', id: b };
    if (a === 'c') return { tipo: 'carpeta', carpeta: Number(b) || null };
    if (['compartidos', 'papelera', 'bitacora', 'todos'].includes(a)) return { tipo: a };
    return { tipo: 'carpeta', carpeta: null };
  }
  const rutaActual = () => leerRuta(Plat.ruta().resto);
  const clave = r => r.tipo === 'carpeta' ? 'c' + (r.carpeta || '') : r.tipo === 'detalle' ? 'd' + r.id : r.tipo;
  const actual = () => detalles[rutaActual().id];
  const firma = d => [d.id, previa.id === d.id && previa.version ? previa.version : d.version, editando ? 'e' : '', hoja, d.versiones.length, d.permiso, d.borrado ? 'b' : ''].join(':');   // si cambia algo de esto, se vuelve a dibujar
  // Repinta la pantalla del módulo en su lugar; si la vista previa sigue siendo la misma, se vuelve a poner la que ya estaba dibujada.
  function ponerRaiz(resto) {
    const raiz = Plat.$('#doc-raiz'); if (!raiz) return false;
    const vieja = Plat.$('#doc-previa') || guardada;
    raiz.innerHTML = pintar(resto);
    guardada = null;
    const r = leerRuta(resto), d = r.tipo === 'detalle' && detalles[r.id], nueva = Plat.$('#doc-previa');
    if (d && nueva && vieja && vieja.dataset.de && vieja.dataset.de === firma(d)) { nueva.replaceWith(vieja); return true; }
    return false;
  }

  async function cargar(r) {
    const k = clave(r);
    if (r.tipo === 'carpeta' || r.tipo === 'todos') {
      const d = await Api.llamar('GET', 'documentos?' + (r.carpeta ? 'carpeta=' + r.carpeta : '') + (r.tipo === 'todos' ? 'todos=1' : ''));
      if (!Array.isArray(d.carpetas)) throw new Error('El servidor todavía tiene la versión anterior de esta página. Hay que reiniciarlo (en su terminal: Ctrl+C y luego python3 servidor.py) y después recargar con Ctrl+Shift+R.');
      meta = { max: d.max, tipos: d.tipos, legible: d.legible }; resumen = d.resumen; cache[k] = d;
    } else if (r.tipo === 'compartidos') { const d = await Api.llamar('GET', 'documentos/compartidos'); resumen = d.resumen; cache[k] = d; }
    else if (r.tipo === 'papelera') cache[k] = await Api.llamar('GET', 'documentos/papelera');
    else if (r.tipo === 'bitacora') cache[k] = await Api.llamar('GET', 'documentos/actividad?' + new URLSearchParams(Object.assign({ p: paginaBitacora }, filtros)));
    else if (r.tipo === 'detalle') {
      const primera = !abiertos.has(r.id);
      detalles[r.id] = await Api.llamar('GET', 'documentos/' + r.id + (primera ? '?abrir=1' : ''));
      abiertos.add(r.id);
      if (!meta.tipos.length) { const d = await Api.llamar('GET', 'documentos'); meta = { max: d.max, tipos: d.tipos, legible: d.legible }; resumen = d.resumen; cache.c = d; }
    }
  }

  /* ---------- volver atrás y pasar de un documento a otro, dentro de la página ----------
     «Volver» regresa a la pantalla anterior del módulo (lo mismo que «atrás» del navegador, que también sigue funcionando y queda
     al día). Si se entró directo (un enlace o al recargar) sube a donde está guardado: la carpeta del documento o la carpeta de arriba. */
  // Cada paso del historial del navegador guarda su propio camino (history.state): sirve igual con «atrás», «adelante», al recargar
  // y en una pestaña nueva (que empieza sin camino). Dice si fue un regreso, para dejar la lista donde estaba.
  function anotar(resto) {
    const guardado = history.state && Array.isArray(history.state.docPila) ? history.state.docPila : null;
    let atras = false;
    if (guardado && guardado[guardado.length - 1] === resto) { atras = !salio && guardado.length < pila.length; pila = guardado.slice(); }
    else if (salio || resto !== pila[pila.length - 1]) pila = salio ? [resto] : pila.concat(resto);   // desde otro módulo por el menú: camino nuevo
    salio = false; pila = pila.slice(-50);
    try { history.replaceState(Object.assign({}, history.state, { docPila: pila }), ''); } catch (e) { /* sin historial: «Volver» sube a la carpeta */ }
    return atras;
  }
  window.addEventListener('hashchange', () => { if (!/^#\/documentos(\/|$)/.test(location.hash)) salio = true; });
  // Ir a otra pantalla; «reemplazar» no deja la actual en el historial (pasar al siguiente documento, o salir de uno eliminado).
  function irA(resto, reemplazar) {
    if (reemplazar && resto === pila[pila.length - 2]) return history.back();
    if (reemplazar) { pila[Math.max(0, pila.length - 1)] = resto; location.replace('#/documentos' + (resto ? '/' + resto : '')); }
    else location.hash = '#/documentos' + (resto ? '/' + resto : '');
  }
  function padreDe(resto) {
    const r = leerRuta(resto);
    if (r.tipo === 'detalle') { const d = detalles[r.id]; return !d ? null : d.permiso !== 'dueno' ? 'compartidos' : d.carpetaId ? 'c/' + d.carpetaId : d.mio ? '' : 'todos'; }
    if (r.tipo === 'carpeta' && r.carpeta) { const d = cache[clave(r)]; if (!d || !d.carpeta) return null; const m = d.migas; return m.length > 1 ? 'c/' + m[m.length - 2].id : d.carpeta.duenoId !== yo().id ? 'todos' : ''; }
    return null;
  }
  function nombreDe(resto) {
    const r = leerRuta(resto);
    if ((r.tipo === 'carpeta' || r.tipo === 'todos') && buscando() && resto === busquedaEn) return 'los resultados';
    if (r.tipo === 'detalle') return detalles[r.id] ? '«' + detalles[r.id].nombre + '»' : 'el documento';
    if (r.tipo === 'carpeta') {
      if (!r.carpeta) return 'Mis documentos';
      const d = cache[clave(r)]; if (d && d.carpeta) return '«' + d.carpeta.nombre + '»';
      const m = [...Object.values(detalles), ...Object.values(cache)].map(x => (x.migas || []).find(c => c.id === r.carpeta)).find(Boolean);   // su nombre en el camino de otra pantalla
      return m ? '«' + m.nombre + '»' : 'la carpeta';
    }
    return { papelera: 'la papelera', bitacora: 'la bitácora' }[r.tipo] || titulo(r);
  }
  function destinoVolver(resto) {
    if (pila.length >= 2 && pila[pila.length - 1] === resto) return { atras: true, resto: pila[pila.length - 2] };
    const p = padreDe(resto);
    return p === null ? null : { atras: false, resto: p };
  }
  const FLECHA = { izq: '<path d="m12 4.5-5.5 5.5 5.5 5.5"/>', der: '<path d="m8 4.5 5.5 5.5-5.5 5.5"/>' };
  const flecha = l => `<svg viewBox="0 0 20 20" aria-hidden="true">${FLECHA[l]}</svg>`;
  // La fila de arriba de cada pantalla: «Volver», el camino (migas) y, en un documento, «anterior / siguiente» de la lista de donde se abrió.
  function navegacion(resto, migas, extra) {
    const v = destinoVolver(resto), n = v && nombreDe(v.resto);
    const boton = v ? Plat.botonVolver(n, 'doc-volver') : '';
    if (!boton && !migas && !extra) return '';
    return `<nav class="doc-nav" aria-label="Navegación">${boton}${migas ? `<div class="migas">${migas}</div>` : ''}${extra || ''}</nav>`;
  }
  function hermanos(d) {
    const l = contexto && contexto.ids, i = l ? l.indexOf(d.id) : -1;
    if (i < 0 || l.length < 2) return '';
    const b = (k, paso, texto) => `<button data-a="doc-hermano" data-paso="${paso}"${k < 0 || k >= l.length ? ' disabled' : ` title="${texto}: ${esc(contexto.nombres[k])} (tecla ${paso < 0 ? '←' : '→'})"`} aria-label="${texto}">${flecha(paso < 0 ? 'izq' : 'der')}</button>`;
    return `<div class="doc-hermanos" role="group" aria-label="Otros documentos de la lista">${b(i - 1, -1, 'Anterior')}<span class="mono">${num(i + 1)} de ${num(l.length)}</span>${b(i + 1, 1, 'Siguiente')}</div>`;
  }
  function pasar(paso) {
    const d = actual(), l = contexto && contexto.ids, i = d && l ? l.indexOf(d.id) : -1;
    if (i < 0 || !l[i + paso]) return;
    irA('d/' + l[i + paso], true);                     // «Volver» sigue llevando a la lista, no a cada documento que se vio
  }

  /* ---------- pantallas ---------- */
  const titulo = r => ({ compartidos: 'Compartidos conmigo', papelera: 'Papelera', bitacora: 'Bitácora', todos: 'Todos los usuarios' }[r.tipo] || '');
  let pintando = '';                    // la pantalla que se está dibujando (para su fila de navegación)
  function pintar(resto) {
    const r = leerRuta(resto), d = r.tipo === 'detalle' ? detalles[r.id] : cache[clave(r)];
    pintando = resto;
    if (!d) return `${navegacion(resto, '')}<h1>${esc(titulo(r) || (r.tipo === 'detalle' ? 'Documento' : 'Mis documentos'))}</h1><div class="tabla-caja"><p class="vacio">Cargando…</p></div>`;
    if (r.tipo === 'detalle') return pantallaDocumento(d);
    if (r.tipo === 'compartidos') return navegacion(resto, '') + pantallaCompartidos(d);
    if (r.tipo === 'papelera') return navegacion(resto, '') + pantallaPapelera(d);
    if (r.tipo === 'bitacora') return navegacion(resto, '') + pantallaBitacora(d);
    return pantallaCarpeta(d, r);
  }

  function cifras() {
    if (!resumen) return '';
    return `<p class="cifras"><span><b>${num(resumen.archivos)}</b> ${resumen.archivos === 1 ? 'documento' : 'documentos'}</span><span><b>${num(resumen.carpetas)}</b> ${resumen.carpetas === 1 ? 'carpeta' : 'carpetas'}</span>
      <span title="Con todas sus versiones anteriores: ${esc(tam(resumen.bytesConVersiones))}"><b>${tam(resumen.bytes)}</b> en uso</span>
      <a href="#/documentos/compartidos"><b>${num(resumen.compartidosConmigo)}</b> ${resumen.compartidosConmigo === 1 ? 'compartido' : 'compartidos'} conmigo</a></p>`;
  }

  function pantallaCarpeta(d, r) {
    const c = d.carpeta, ajena = c ? c.duenoId !== yo().id : false;
    const migas = c ? `${ajena ? '<a href="#/documentos/todos">Todos los usuarios</a> › ' + esc(c.dueno) : '<a href="#/documentos">Mis documentos</a>'}${d.migas.slice(0, -1).map(m => ` › <a href="#/documentos/c/${m.id}">${esc(m.nombre)}</a>`).join('')}` : '';
    const h1 = c ? esc(c.nombre) : r.tipo === 'todos' ? 'Todos los usuarios' : 'Mis documentos';
    const sub = c ? (ajena ? `Carpeta de <b>${esc(c.dueno)}</b>. Como desarrollador puedes verla y administrarla.` : 'Sube archivos aquí o arrástralos a la página.')
      : r.tipo === 'todos' ? 'Las carpetas y documentos de todas las cuentas (solo lo ve el desarrollador). Lo que subas aquí queda en tus documentos.'
        : 'Tus documentos: organízalos en carpetas, compártelos con quien quieras y recupera cualquier versión anterior.';
    const vistaDev = dev() && !c ? `<div class="chips doc-vista-dev" role="group" aria-label="Qué ver"><a class="chip" href="#/documentos" aria-pressed="${r.tipo !== 'todos'}">Mis documentos</a><a class="chip" href="#/documentos/todos" aria-pressed="${r.tipo === 'todos'}">Todos los usuarios</a></div>` : '';
    return `${navegacion(pintando, migas)}<h1 class="doc-h1">${c ? icoCarpeta : ''}<span>${h1}</span></h1><p class="sub">${sub}</p>
      ${c ? '' : cifras()}
      <div class="herr doc-herr">
        <label class="buscar doc-buscar"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg>
          <input type="search" id="doc-buscar" placeholder="${c ? 'Buscar en esta carpeta' : r.tipo === 'todos' ? 'Buscar documento o dueño' : 'Buscar en mis documentos'}…"
            title="${c ? 'Busca en «' + esc(c.nombre) + '» y sus subcarpetas' : r.tipo === 'todos' ? 'Busca en todos los documentos, también por dueño' : 'Busca en todas tus carpetas'}" value="${esc(busqueda)}" aria-label="Buscar documentos o carpetas por nombre" autocomplete="off"></label>
        <button class="primario" data-a="doc-subir">Subir archivos</button><button data-a="doc-nueva-carpeta">Nueva carpeta</button>${vistaDev}
      </div>
      <div class="doc-filtros-busq" role="group" aria-label="Filtrar la búsqueda">
        <label>Tipo<select id="doc-f-tipo">${opciones([['', 'Todos'], ['carpeta', 'Solo carpetas'], ...Object.entries(GRUPOS)], filtroBusq.tipo)}</select></label>
        <label>Actualizado desde<input type="date" id="doc-f-desde" value="${esc(filtroBusq.desde)}"></label>
        <label>Hasta<input type="date" id="doc-f-hasta" value="${esc(filtroBusq.hasta)}"></label>
      </div>
      <div id="doc-lista">${buscando() && resultados ? tablaResultados(resultados) : tablaCarpeta(d, r)}</div>
      <p class="suave doc-pista">${ico('archivos')}<span>Consejo: arrastra archivos desde tu carpeta y suéltalos aquí para subirlos${c ? ' a «' + esc(c.nombre) + '»' : ''}.</span></p>`;
  }

  function tablaCarpeta(d, r) {
    const conDueno = r.tipo === 'todos';
    if (!d.carpetas.length && !d.archivos.length) {
      return `<div class="tabla-caja"><div class="vacio doc-vacio">${ico('archivos')}<p><b>${d.carpeta ? 'Esta carpeta está vacía.' : 'Aún no hay documentos aquí.'}</b><br>Usa «Subir archivos», crea una carpeta o arrastra archivos a la página.</p></div></div>`;
    }
    const filasC = d.carpetas.map(c => `<tr class="fila" data-a="doc-ir" data-href="#/documentos/c/${c.id}">
        <td class="ancho"><span class="doc-nombre">${icoCarpeta}<b><a class="doc-enlace" href="#/documentos/c/${c.id}">${esc(c.nombre)}</a></b></span></td>
        <td class="suave">${c.documentos || c.subcarpetas ? [c.subcarpetas ? plural(c.subcarpetas, 'carpeta', 'carpetas') : '', c.documentos ? plural(c.documentos, 'documento', 'documentos') : ''].filter(Boolean).join(' · ') : 'vacía'}</td>
        ${conDueno ? `<td>${esc(c.dueno)}</td>` : ''}<td class="suave">${fechaCarpeta(c)}</td>
        <td class="num doc-acciones"><button class="enlace" data-a="doc-renombrar-carpeta" data-id="${c.id}" data-nombre="${esc(c.nombre)}">Renombrar</button><button class="enlace" data-a="doc-mover-carpeta" data-id="${c.id}" data-dueno="${c.duenoId}">Mover</button><button class="enlace peligro" data-a="doc-quitar-carpeta" data-id="${c.id}" data-nombre="${esc(c.nombre)}" data-n="${c.documentos + c.subcarpetas}">Eliminar</button></td></tr>`).join('');
    const filasA = d.archivos.map(a => filaArchivo(a, conDueno)).join('');
    return `<div class="tabla-caja"><table><thead><tr><th>Nombre</th><th>Tamaño</th>${conDueno ? '<th>Dueño</th>' : ''}<th>Actualizado</th><th></th></tr></thead><tbody>${filasC}${filasA}</tbody></table></div>`;
  }
  const filaArchivo = (a, conDueno, extra) => `<tr class="fila" data-a="doc-ir" data-href="#/documentos/d/${esc(a.id)}" data-nombre="${esc(a.nombre)}">
      <td class="ancho"><span class="doc-nombre">${insignia(a.ext)}<span><a class="doc-enlace" href="#/documentos/d/${esc(a.id)}">${esc(a.nombre)}</a>${a.compartido ? ` <span class="etiqueta doc-comp" title="Compartido con ${plural(a.compartido, 'persona', 'personas')}">compartido · ${num(a.compartido)}</span>` : ''}${a.version > 1 ? ` <span class="etiqueta" title="Tiene versiones anteriores">v${num(a.version)}</span>` : ''}${extra || ''}</span></span></td>
      <td class="suave">${tam(a.tamano)}</td>${conDueno ? `<td>${esc(a.dueno)}</td>` : ''}
      <td><span title="${esc(fechaCorta(a.subido))}">${esc(haceCuanto(a.subido))}</span>${quienSubio(a)}</td>
      <td class="num doc-acciones"><button class="enlace" data-a="doc-descargar" data-id="${esc(a.id)}" data-nombre="${esc(a.nombre)}">Descargar</button>${a.duenoId === yo().id || dev() ? `<button class="enlace peligro" data-a="doc-quitar" data-id="${esc(a.id)}" data-nombre="${esc(a.nombre)}">Eliminar</button>` : ''}</td></tr>`;
  function tablaResultados(res) {
    const todos = rutaActual().tipo === 'todos', n = res.carpetas.length + res.archivos.length, q = busqueda.trim();
    const donde = r => `<span class="suave doc-ruta">${r ? 'en ' + esc(r) : 'en la raíz'}</span>`;
    const cuenta = `<p class="suave doc-cuenta">${plural(n, 'resultado', 'resultados')}${q ? ` para «${esc(q)}»` : ' con esos filtros'}${res.mas ? ' (se muestran los primeros 300 documentos)' : ''}
      <button class="enlace" data-a="doc-limpiar-busqueda">Quitar búsqueda y filtros</button></p>`;
    if (!n) return cuenta + `<div class="tabla-caja"><p class="vacio">No se encontró nada${q ? ' con ese nombre' : ''}${filtroBusq.tipo || filtroBusq.desde || filtroBusq.hasta ? ' con esos filtros' : ''}.</p></div>`;
    const filasC = res.carpetas.map(c => `<tr class="fila" data-a="doc-ir" data-href="#/documentos/c/${c.id}">
        <td class="ancho"><span class="doc-nombre">${icoCarpeta}<span><b><a class="doc-enlace" href="#/documentos/c/${c.id}">${esc(c.nombre)}</a></b>${donde(c.ruta)}</span></span></td>
        <td class="suave">carpeta</td>${todos ? `<td>${esc(c.dueno)}</td>` : ''}<td class="suave">${fechaCarpeta(c)}</td><td></td></tr>`).join('');
    return cuenta + `<div class="tabla-caja"><table><thead><tr><th>Nombre</th><th>Tamaño</th>${todos ? '<th>Dueño</th>' : ''}<th>Actualizado</th><th></th></tr></thead><tbody>
      ${filasC}${res.archivos.map(a => filaArchivo(a, todos, donde(a.ruta))).join('')}</tbody></table></div>`;
  }

  function pantallaCompartidos(d) {
    const f = filtroComp, personasC = [...new Map(d.archivos.map(a => [a.duenoId, a.dueno])).entries()].sort((x, y) => x[1].localeCompare(y[1], 'es'));
    const filtrosC = d.archivos.length ? `<div class="doc-filtros-busq" role="group" aria-label="Filtrar compartidos">
        <label class="buscar doc-buscar"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg>
          <input type="search" id="doc-c-q" placeholder="Documento o persona…" value="${esc(f.q)}" aria-label="Buscar en compartidos conmigo" autocomplete="off"></label>
        <label>Compartido por<select id="doc-c-por">${opciones([['', 'Todos'], ...personasC], f.por)}</select></label>
        <label>Permiso<select id="doc-c-permiso">${opciones([['', 'Todos'], ['ver', 'Solo ver'], ['editar', 'Puede editar']], f.permiso)}</select></label>
        <label>Tipo<select id="doc-c-tipo">${opciones([['', 'Todos'], ...Object.entries(GRUPOS)], f.tipo)}</select></label></div>` : '';
    return `<h1>Compartidos conmigo</h1><p class="sub">Documentos que otras personas compartieron contigo. Con «Puede editar» también puedes renombrarlos, editarlos y subir versiones nuevas; el dueño ve quién hizo cada cambio.</p>
      ${filtrosC}<div id="doc-comp-lista">${tablaCompartidos(d)}</div>`;
  }
  function tablaCompartidos(d) {
    const f = filtroComp, q = plano(f.q.trim());
    const l = d.archivos.filter(a => (!q || plano(a.nombre + ' ' + a.dueno).includes(q)) && (!f.por || String(a.duenoId) === f.por) && (!f.permiso || a.permiso === f.permiso) && (!f.tipo || grupoTipo(a.ext) === f.tipo));
    if (d.archivos.length && !l.length) return '<div class="tabla-caja"><p class="vacio">No se encontró nada con esos filtros.</p></div>';
    const filas = l.map(a => `<tr class="fila" data-a="doc-ir" data-href="#/documentos/d/${esc(a.id)}" data-nombre="${esc(a.nombre)}">
        <td class="ancho"><span class="doc-nombre">${insignia(a.ext)}<span><a class="doc-enlace" href="#/documentos/d/${esc(a.id)}">${esc(a.nombre)}</a></span></span></td><td>${esc(a.dueno)}</td>
        <td><span class="etiqueta${a.permiso === 'editar' ? ' doc-edita' : ''}">${PERMISO[a.permiso]}</span></td><td class="num">${tam(a.tamano)}</td>
        <td class="suave">${esc(fecha(a.compartidoEl))}</td><td><span title="${esc(fechaCorta(a.subido))}">${esc(haceCuanto(a.subido))}</span></td>
        <td class="num"><button class="enlace" data-a="doc-descargar" data-id="${esc(a.id)}" data-nombre="${esc(a.nombre)}">Descargar</button></td></tr>`).join('');
    return `<div class="tabla-caja">${filas ? `<table><thead><tr><th>Nombre</th><th>Compartido por</th><th>Permiso</th><th>Tamaño</th><th>Compartido el</th><th>Actualizado</th><th></th></tr></thead><tbody>${filas}</tbody></table>`
        : `<div class="vacio doc-vacio">${ico('usuarios')}<p><b>Aún no te han compartido documentos.</b><br>Cuando alguien comparta uno contigo, aparecerá aquí.</p></div>`}</div>`;
  }

  function pantallaPapelera(d) {
    const filas = d.lotes.map(l => `<tr>
        <td class="ancho"><span class="doc-nombre">${l.tipo === 'carpeta' ? icoCarpeta : insignia(l.ext)}<span>${l.tipo === 'archivo' ? `<a href="#/documentos/d/${esc(l.id)}">${esc(l.nombre)}</a>` : `<b>${esc(l.nombre)}</b>`}
          <span class="suave doc-ruta">${l.tipo === 'carpeta' ? 'Carpeta con ' + [l.carpetas ? plural(l.carpetas, 'subcarpeta', 'subcarpetas') : '', plural(l.documentos, 'documento', 'documentos')].filter(Boolean).join(' y ') + ' · ' : ''}estaba en ${l.estaba ? esc(l.estaba) : 'la raíz'}</span></span></span></td>
        <td class="num">${tam(l.bytes)}</td>${dev() ? `<td>${esc(l.dueno)}</td>` : ''}<td><span title="${esc(fechaCorta(l.t))}">${esc(haceCuanto(l.t))}</span> <span class="suave">· ${esc(l.por)}</span></td>
        <td class="num"><button data-a="doc-restaurar" data-lote="${l.lote}" data-nombre="${esc(l.nombre)}">Restaurar</button></td></tr>`).join('');
    return `<h1>Papelera</h1><p class="sub">Lo que se elimina viene aquí: <b>no se borra nada</b>. «Restaurar» lo devuelve a su lugar con todas sus versiones (una carpeta vuelve con todo lo que tenía). Mientras está aquí, nadie más lo ve.</p>
      <div class="tabla-caja">${filas ? `<table><thead><tr><th>Nombre</th><th>Tamaño</th>${dev() ? '<th>Dueño</th>' : ''}<th>Eliminado</th><th></th></tr></thead><tbody>${filas}</tbody></table>`
        : `<div class="vacio doc-vacio">${ico('respaldos')}<p><b>La papelera está vacía.</b></p></div>`}</div>`;
  }

  const TONO = { ARCHIVO_SUBIDO: 'ok', CARPETA_CREADA: 'ok', NUEVA_VERSION: 'ok', TEXTO_EDITADO: 'ok', RESTAURADO: 'ok', COMPARTIDO: 'acento',
    ARCHIVO_ELIMINADO: 'aviso', CARPETA_ELIMINADA: 'aviso', COMPARTIDO_QUITADO: 'aviso' };
  function pantallaBitacora(d) {
    const op = (v, t, actualV) => `<option value="${esc(v)}"${String(v) === String(actualV) ? ' selected' : ''}>${esc(t)}</option>`;
    const filas = d.filas.map(f => `<tr><td class="mono doc-fecha">${esc(fechaCorta(f.t))}</td><td>${esc(f.usuario || '—')}</td>
        <td><span class="doc-accion" data-tono="${TONO[f.accion] || ''}">${esc(d.acciones[f.accion] || f.accion)}</span></td>
        <td class="ancho">${f.archivo_id && f.accion !== 'ARCHIVO_ELIMINADO' ? `<a class="doc-enlace" href="#/documentos/d/${esc(f.archivo_id)}">${esc(f.detalle)}</a>` : esc(f.detalle)}</td><td class="mono suave">${esc(f.desde)}</td></tr>`).join('');
    return `<h1>Bitácora</h1><p class="sub">${dev() ? 'Todo lo que se hizo en el Gestor de documentos, de todas las cuentas.' : 'Tu historial en el Gestor de documentos: lo que subiste, abriste, descargaste, compartiste o eliminaste.'} <b>${num(d.total)}</b> ${d.total === 1 ? 'registro' : 'registros'}${d.total !== d.totalSinFiltros ? ' con estos filtros (de ' + num(d.totalSinFiltros) + ')' : ''}.</p>
      <form id="form-doc-filtros" class="caja doc-filtros">
        ${dev() ? `<label>Persona<select name="u">${op('', 'Todas')}${(d.usuarios || []).map(u => op(u.id, u.nombre, filtros.u)).join('')}</select></label>` : ''}
        <label>Acción<select name="a">${op('', 'Todas')}${Object.entries(d.acciones).filter(([k]) => k !== 'MIGRACION' || dev()).map(([k, t]) => op(k, t, filtros.a)).join('')}</select></label>
        <label>Desde<input type="date" name="desde" value="${esc(filtros.desde)}"></label>
        <label>Hasta<input type="date" name="hasta" value="${esc(filtros.hasta)}"></label>
        <label class="doc-filtro-texto">Buscar<input type="search" name="q" value="${esc(filtros.q)}" placeholder="Nombre de archivo, persona…"></label>
        <div class="doc-filtro-botones"><button class="primario" type="submit">Filtrar</button><button type="button" data-a="doc-limpiar-filtros">Limpiar</button>
          <details class="mas"><summary>Exportar PDF</summary><div class="menu-mas">
            <button type="button" data-a="doc-exportar" data-todo="0">Solo lo filtrado <span class="suave">· ${num(d.total)}</span></button>
            <button type="button" data-a="doc-exportar" data-todo="1">Todo el historial <span class="suave">· ${num(d.totalSinFiltros)}</span></button></div></details></div>
      </form>
      <div class="tabla-caja">${filas ? `<table><thead><tr><th>Fecha</th><th>Persona</th><th>Acción</th><th>Detalle</th><th>Desde (IP)</th></tr></thead><tbody>${filas}</tbody></table>` : '<p class="vacio">No hay registros con esos filtros.</p>'}</div>
      ${d.paginas > 1 ? `<div class="fila-botones doc-paginas-nav"><button data-a="doc-pagina" data-p="${d.pagina - 1}"${d.pagina > 1 ? '' : ' disabled'}>← Anterior</button><span class="suave mono">Página ${num(d.pagina)} de ${num(d.paginas)}</span><button data-a="doc-pagina" data-p="${d.pagina + 1}"${d.pagina < d.paginas ? '' : ' disabled'}>Siguiente →</button></div>` : ''}`;
  }

  function pantallaDocumento(d) {
    const v = d.versiones[0] || {}, edita = d.permiso !== 'ver', dueno = d.permiso === 'dueno';
    const viendo = previa.id === d.id && previa.version ? previa.version : d.version;
    const migas = dueno ? `<a href="${d.mio ? '#/documentos' : '#/documentos/todos'}">${d.mio ? 'Mis documentos' : 'Todos los usuarios'}</a>${d.mio ? '' : ' › ' + esc(d.dueno)}${d.migas.map(m => ` › <a href="#/documentos/c/${m.id}">${esc(m.nombre)}</a>`).join('')}`
      : '<a href="#/documentos/compartidos">Compartidos conmigo</a>';
    const versiones = d.versiones.map(x => `<li${x.version === viendo ? ' class="doc-viendo"' : ''}><span class="cuando mono">v${num(x.version)}</span>
        <span class="que"><b>${esc(x.nombre)}</b>${x.version === d.version ? ' <span class="etiqueta">actual</span>' : ''}<br><span>${esc(fechaCorta(x.subido))} · ${esc(x.por || '')} · ${tam(x.tamano)}</span>${x.nota ? `<br><span class="doc-nota-v">«${esc(x.nota)}»</span>` : ''}</span>
        <span class="doc-v-botones">${VISTA[d.ext] && x.version !== viendo ? `<button class="enlace" data-a="doc-ver-version" data-v="${x.version}">Ver</button>` : ''}<button class="enlace" data-a="doc-descargar" data-id="${esc(d.id)}" data-v="${x.version}" data-nombre="${esc(x.nombre)}">Descargar</button></span></li>`).join('');
    const compartir = dueno ? `<section class="tarj"><div class="cab-t"><span class="ico">${ico('usuarios')}</span><div><h3>Compartir</h3><small>${d.compartido.length ? 'con ' + plural(d.compartido.length, 'persona', 'personas') : (d.mio ? 'solo lo ves tú' : 'solo lo ve ' + esc(d.dueno))}</small></div></div>
        <form id="form-doc-compartir" class="doc-compartir"><select name="usuarioId" id="doc-personas" aria-label="Persona"><option value="">Elegir persona…</option></select>
          <select name="permiso" aria-label="Permiso"><option value="ver">Solo ver</option><option value="editar">Puede editar</option></select>
          <button class="primario" type="submit">Compartir</button><div class="error-form" id="error-form" role="alert"></div></form>
        <ul class="lista-simple doc-comp-lista">${d.compartido.map(s => `<li><span class="que"><b>${esc(s.nombre)}</b><br><span>desde ${esc(fecha(s.desde))}</span></span>
          <select data-doc-permiso="${s.usuarioId}" aria-label="Permiso de ${esc(s.nombre)}"><option value="ver"${s.permiso === 'ver' ? ' selected' : ''}>Solo ver</option><option value="editar"${s.permiso === 'editar' ? ' selected' : ''}>Puede editar</option></select>
          <button class="enlace peligro" data-a="doc-descompartir" data-u="${s.usuarioId}" data-nombre="${esc(s.nombre)}">Quitar</button></li>`).join('') || '<li class="suave">No está compartido con nadie.</li>'}</ul></section>` : '';
    return `${navegacion(pintando, migas, hermanos(d))}
      <h1 class="doc-h1">${insignia(d.ext)}<span>${esc(d.nombre)}</span></h1>
      <p class="sub doc-sub">${tam(v.tamano || 0)} · Propietario: <b>${d.mio ? 'tú' : esc(d.dueno)}</b>${d.mio ? '' : ` · <span class="etiqueta${d.permiso !== 'ver' ? ' doc-edita' : ''}">${d.permiso === 'dueno' ? 'Acceso de desarrollador' : PERMISO[d.permiso]}</span>`}${d.borrado ? ' · <span class="etiqueta">en la papelera</span>' : ''}<br>
        Versión ${num(d.version)}, actualizada ${esc(haceCuanto(v.subido))} por ${esc(v.por || '')}</p>
      <div class="fila-botones">
        <button class="primario" data-a="doc-descargar" data-id="${esc(d.id)}" data-nombre="${esc(d.nombre)}">Descargar</button>
        ${edita && !d.borrado ? `<button data-a="doc-reemplazar">Subir versión nueva</button><button data-a="doc-renombrar">Renombrar</button>` : ''}
        ${dueno && !d.borrado ? '<button data-a="doc-mover">Mover a otra carpeta</button>' : ''}
      </div>
      ${d.borrado ? `<div class="banda doc-banda"><span>Este documento está en la <b>papelera</b>. Restáuralo desde ahí para volver a usarlo.</span><button data-a="doc-ir" data-href="#/documentos/papelera">Ir a la papelera</button></div>` : ''}
      <div class="doc-layout">
        <section class="doc-previa" id="doc-previa" aria-label="Vista previa"><div class="doc-cargando">Preparando la vista previa…</div></section>
        <div class="doc-lado">${compartir}
          <section class="tarj"><div class="cab-t"><span class="ico">${ico('historial')}</span><div><h3>Versiones</h3><small>${plural(d.versiones.length, 'versión', 'versiones')} · nada se pierde</small></div></div>
            <ul class="lista-simple doc-versiones">${versiones}</ul></section>
        </div>
      </div>
      ${dueno && !d.borrado ? `<div class="zona-peligro"><div><h3>Eliminar</h3><p>Va a la <b>papelera</b> ${d.versiones.length === 1 ? 'con su versión' : 'con sus ' + plural(d.versiones.length, 'versión', 'versiones')}${d.compartido.length ? ' y deja de verse para ' + plural(d.compartido.length, 'la persona', 'las personas') + ' con quien está compartido' : ''}. No se borra nada: se puede restaurar.</p></div>
        <button class="peligro" data-a="doc-quitar" data-id="${esc(d.id)}" data-nombre="${esc(d.nombre)}">Enviar a la papelera</button></div>` : ''}`;
  }

  /* ---------- vistas previas (dentro de la página, con el diseño de la plataforma) ---------- */
  function decodificar(buf) {
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('windows-1252').decode(buf); }   // los CSV de Excel en Windows
    return t.replace(/^﻿/, '');
  }
  function separador(texto) {
    const linea = texto.slice(0, texto.indexOf('\n') + 1 || undefined), cuenta = c => linea.split(c).length - 1;
    return cuenta(';') > cuenta(',') ? ';' : cuenta('\t') > cuenta(',') ? '\t' : ',';
  }
  function leerCsv(texto) {
    const sep = separador(texto), filas = []; let fila = [], campo = '', comillas = false;
    for (let i = 0; i < texto.length && filas.length <= PREVIA_FILAS; i++) {
      const ch = texto[i];
      if (comillas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false; } else campo += ch; }
      else if (ch === '"') comillas = true;
      else if (ch === sep) { fila.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; fila.push(campo); filas.push(fila); fila = []; campo = ''; }
      else campo += ch;
    }
    if (campo || fila.length) { fila.push(campo); filas.push(fila); }
    return filas;
  }
  function tablaDe(filas, nota) {
    filas = filas.filter(f => f.some(c => String(c).trim() !== ''));
    if (!filas.length) return '<div class="doc-vacio-previa">No tiene datos.</div>';
    const mas = filas.length > PREVIA_FILAS, ancho = Math.min(PREVIA_COLUMNAS, Math.max(...filas.map(f => f.length)));
    const letra = i => { let s = ''; i++; while (i) { s = String.fromCharCode(65 + (i - 1) % 26) + s; i = Math.floor((i - 1) / 26); } return s; };
    const cab = '<thead><tr><th class="doc-n"></th>' + Array.from({ length: ancho }, (_, i) => `<th>${letra(i)}</th>`).join('') + '</tr></thead>';
    const cuerpo = filas.slice(0, PREVIA_FILAS).map((f, n) => `<tr><td class="doc-n">${n + 1}</td>` + Array.from({ length: ancho }, (_, i) => `<td>${esc(f[i] == null ? '' : f[i])}</td>`).join('') + '</tr>').join('');
    return `<div class="tabla-caja doc-tabla doc-celdas"><table>${cab}<tbody>${cuerpo}</tbody></table></div>${mas || nota ? `<p class="suave doc-nota">${mas ? 'Se muestran las primeras ' + PREVIA_FILAS + ' filas. ' : ''}${nota || ''}</p>` : ''}`;
  }
  const PERMITIDAS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'SUB', 'SUP', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BR', 'A', 'IMG', 'BLOCKQUOTE', 'PRE', 'CODE']);
  // Lo que convierte mammoth se limpia antes de mostrarse: solo etiquetas de texto, enlaces web y las imágenes que trae el propio Word.
  function limpiarHtml(html) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html'), raiz = doc.body.firstChild;
    (function recorrer(n) {
      [...n.children].forEach(el => {
        recorrer(el);
        if (!PERMITIDAS.has(el.tagName) || (el.tagName === 'A' && !/^(https?:|mailto:)/i.test(el.getAttribute('href') || ''))) { el.replaceWith(...el.childNodes); return; }
        [...el.attributes].forEach(a => {
          const k = a.name.toLowerCase(), v = a.value;
          const vale = (k === 'href' && el.tagName === 'A') || (k === 'src' && el.tagName === 'IMG' && /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(v)) || (['colspan', 'rowspan'].includes(k) && /^\d{1,3}$/.test(v)) || (k === 'alt' && el.tagName === 'IMG');
          if (!vale) el.removeAttribute(a.name);
        });
        if (el.tagName === 'IMG' && !el.getAttribute('src')) el.remove();
        if (el.tagName === 'A') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
      });
    })(raiz);
    return raiz.innerHTML;
  }
  function leerZip(u8, XLSX) {
    const cfb = XLSX.CFB.read(u8, { type: 'array' });
    return cfb.FullPaths.map((p, i) => ({ ruta: p.replace(/^Root Entry\//, ''), f: cfb.FileIndex[i] })).filter(x => x.f.type === 2 && !/^\u0001/.test(x.f.name));
  }
  async function bytesDe(d, v) {
    const r = await fetch(url(d.id, 'vista', v), { credentials: 'same-origin' });
    if (!r.ok) { let m = 'No se pudo abrir la vista previa.'; try { m = (await r.json()).error || m; } catch (e) { /* sin detalle */ } const err = new Error(m); err.codigo = r.status; throw err; }
    return new Uint8Array(await r.arrayBuffer());
  }
  function cerrarPdf() {
    if (pdf.observador) pdf.observador.disconnect();
    if (pdf.doc) { try { pdf.doc.destroy(); } catch (e) { /* ya cerrado */ } }
    pdf = { doc: null, escala: pdf.escala, ancho: 0, observador: null, id: null };
  }

  async function pintarPrevia(d) {
    const caja = Plat.$('#doc-previa'); if (!caja) return;
    const v = previa.id === d.id && previa.version ? previa.version : d.version, tipo = VISTA[d.ext], datosV = d.versiones.find(x => x.version === v) || {};
    const anterior = v !== d.version, edita = d.permiso !== 'ver' && !d.borrado && !anterior;
    const barra = (izq, der) => `<div class="doc-barra"><div class="doc-barra-izq">${anterior ? `<span class="doc-aviso-version">Versión ${num(v)} · anterior</span><button class="enlace" data-a="doc-ver-version" data-v="${d.version}">Volver a la actual</button>` : izq || ''}</div><div class="doc-barra-der">${der || ''}</div></div>`;
    const sigue = () => Plat.$('#doc-previa') === caja && (previa.id === d.id && previa.version ? previa.version : d.version) === v;
    const poner = html => { if (sigue()) { caja.innerHTML = html; caja.dataset.de = firma(d); } };
    const sinVista = texto => poner(barra() + `<div class="doc-sin-vista">${insignia(d.ext)}<p><b>${texto}</b><br>Descárgalo para abrirlo en su programa.</p><button class="primario" data-a="doc-descargar" data-id="${esc(d.id)}" data-v="${v}" data-nombre="${esc(d.nombre)}">Descargar</button></div>`);
    if (pdf.id !== d.id + ':' + v) cerrarPdf();
    if (!tipo) return sinVista(d.ext === 'rar' ? 'Los archivos RAR no tienen vista previa.' : d.ext === 'doc' || d.ext === 'ppt' ? 'Los archivos .' + d.ext + ' (formato antiguo de Office) no tienen vista previa.' : 'Este tipo de archivo no tiene vista previa.');
    if (datosV.tamano > PREVIA_MAX) return sinVista('Es muy grande para verlo aquí.');
    caja.innerHTML = '<div class="doc-cargando">Preparando la vista previa…</div>'; caja.dataset.de = '';
    try {
      const bytes = await bytesDe(d, v);
      if (!sigue()) return;
      if (tipo === 'pdf') return await verPdf(caja, d, v, bytes, barra);
      if (tipo === 'imagen') {
        const src = await new Promise((ok, mal) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = mal; l.readAsDataURL(new Blob([bytes], { type: 'image/' + (d.ext === 'jpg' ? 'jpeg' : d.ext) })); });
        return poner(barra('', '<button class="enlace" data-a="doc-img-tamano">Tamaño real</button>') + `<div class="doc-lienzo doc-img-caja"><img class="doc-img" src="${src}" alt="${esc(d.nombre)}"></div>`);
      }
      if (tipo === 'word') {
        const mammoth = await Api.cargarScript('lib/mammoth/mammoth.browser.min.js', () => window.mammoth);
        const r = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
        return poner(barra(r.messages.some(m => m.type === 'warning') ? '<span class="suave">Algunos detalles de formato (columnas, encabezados de página, colores) no se muestran.</span>' : '<span class="suave">Vista para leer · descárgalo para editarlo en Word</span>') +
          `<div class="doc-lienzo"><article class="doc-hoja doc-word">${limpiarHtml(r.value) || '<p class="suave">El documento no tiene texto.</p>'}</article></div>`);
      }
      const XLSX = ['excel', 'ppt', 'zip'].includes(tipo) ? await Api.cargarScript('lib/xlsx.full.min.js', () => window.XLSX) : null;
      if (tipo === 'excel') {
        const libro = XLSX.read(bytes, { type: 'array', cellDates: true, sheetRows: PREVIA_FILAS + 1 });
        if (hoja >= libro.SheetNames.length) hoja = 0;
        const pestañas = libro.SheetNames.length > 1 ? `<div class="chips doc-hojas">${libro.SheetNames.map((n, i) => `<button class="chip" data-a="doc-hoja" data-i="${i}" aria-pressed="${i === hoja}">${esc(n)}</button>`).join('')}</div>` : `<span class="suave mono">${esc(libro.SheetNames[0] || '')}</span>`;
        const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[hoja]], { header: 1, defval: '', raw: false, blankrows: false });
        return poner(barra(pestañas) + tablaDe(filas, 'Es una vista para consultar (sin fórmulas ni colores); descárgalo para trabajar en Excel.'));
      }
      if (tipo === 'ppt') {
        const partes = leerZip(bytes, XLSX).filter(x => /^ppt\/slides\/slide\d+\.xml$/.test(x.ruta)).sort((a, b) => Number(a.ruta.match(/\d+/)[0]) - Number(b.ruta.match(/\d+/)[0]));
        const diapos = partes.map(x => {
          const dom = new DOMParser().parseFromString(new TextDecoder('utf-8').decode(x.f.content), 'application/xml');
          return [...dom.getElementsByTagNameNS('*', 'p')].map(p => [...p.getElementsByTagNameNS('*', 't')].map(t => t.textContent).join('')).filter(t => t.trim());
        });
        return poner(barra(`<span class="suave">${plural(diapos.length, 'diapositiva', 'diapositivas')} · se muestra solo el texto</span>`) + `<div class="doc-lienzo doc-diapos">${diapos.map((l, i) => `<article class="doc-diapo"><span class="doc-diapo-n mono">${i + 1}</span>
          ${l.length ? `<h3>${esc(l[0])}</h3>${l.length > 1 ? '<ul>' + l.slice(1).map(t => `<li>${esc(t)}</li>`).join('') + '</ul>' : ''}` : '<p class="suave">Sin texto (solo imágenes o formas).</p>'}</article>`).join('') || '<div class="doc-vacio-previa">No tiene diapositivas.</div>'}</div>`);
      }
      if (tipo === 'zip') {
        const l = leerZip(bytes, XLSX).sort((a, b) => a.ruta.localeCompare(b.ruta, 'es'));
        const programas = l.some(x => /\.(exe|bat|cmd|msi|ps1|vbs|js|jar|scr|com|lnk)$/i.test(x.ruta));
        return poner(barra(`<span class="suave">${plural(l.length, 'archivo', 'archivos')} dentro · ${tam(l.reduce((s, x) => s + (x.f.size || 0), 0))} sin comprimir</span>`) +
          `<div class="tabla-caja doc-tabla"><table><thead><tr><th>Archivo</th><th class="num">Tamaño</th></tr></thead><tbody>${l.slice(0, 1000).map(x => `<tr><td class="ancho"><span class="doc-nombre">${insignia(ext(x.ruta))}<span>${esc(x.ruta)}</span></span></td><td class="num">${tam(x.f.size || 0)}</td></tr>`).join('')}</tbody></table></div>
          <p class="suave doc-nota">Solo se muestra la lista. Descárgalo para abrir lo que contiene.${programas ? ' <b class="doc-ojo">Ojo: trae programas; ábrelos solo si confías en quien lo subió.</b>' : ''}</p>`);
      }
      const texto = decodificar(bytes.subarray(0, PREVIA_TEXTO)), completo = bytes.length <= PREVIA_TEXTO;
      if (editando && edita && completo) {
        poner(barra('<span class="suave">Editando · al guardar se crea una versión nueva</span>') + `<form id="form-doc-texto" class="doc-editor"><textarea name="texto" id="doc-texto" spellcheck="false" aria-label="Contenido del archivo">${esc(texto)}</textarea>
          <div class="doc-editor-pie"><input name="nota" maxlength="300" placeholder="Nota para el historial (opcional): qué cambiaste" aria-label="Nota para el historial"><button type="button" data-a="doc-editar-cancelar">Cancelar</button><button class="primario" type="submit">Guardar versión nueva</button></div>
          <div class="error-form" id="error-form" role="alert"></div></form>`);
        return ajustarEditor();
      }
      const der = edita && completo ? '<button class="enlace" data-a="doc-editar">Editar aquí</button>' : '';
      if (tipo === 'csv') return poner(barra(`<span class="suave">Separado por «${separador(texto) === '\t' ? 'tabulador' : separador(texto)}»</span>`, der) + tablaDe(leerCsv(texto), completo ? '' : 'El archivo es grande: solo se leyó el comienzo. '));
      const lineas = texto.split('\n');
      poner(barra(`<span class="suave">${plural(lineas.length, 'línea', 'líneas')}${completo ? '' : ' (se muestra el comienzo)'}</span>`, der) +
        `<div class="doc-lienzo"><ol class="doc-texto">${lineas.map(l => `<li>${esc(l) || ' '}</li>`).join('')}</ol></div>`);
    } catch (e) {
      console.warn('Vista previa:', e);
      sinVista(e && e.codigo ? esc(e.message) : 'No se pudo mostrar la vista previa.');
    }
  }
  function ajustarEditor() {
    const t = Plat.$('#doc-texto'); if (!t) return;
    const ajustar = () => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 4) + 'px'; };   // crece con el texto: sin barra propia
    ajustar(); t.addEventListener('input', ajustar);
  }

  // PDF: cada página se dibuja en la página (no con el visor del navegador), con zoom, y solo cuando se acerca a la vista.
  async function verPdf(caja, d, v, bytes, barra) {
    const pdfjs = await import('/lib/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/lib/pdfjs/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, standardFontDataUrl: '/lib/pdfjs/standard_fonts/', useSystemFonts: false }).promise;
    if (Plat.$('#doc-previa') !== caja) { doc.destroy(); return; }
    cerrarPdf(); pdf.doc = doc; pdf.id = d.id + ':' + v; caja.dataset.de = firma(d);
    const n = doc.numPages, vp = (await doc.getPage(1)).getViewport({ scale: 1 });
    caja.innerHTML = barra(`<span class="suave">${plural(n, 'página', 'páginas')}</span>`,
      `<div class="doc-zoom"><button class="icono-t" data-a="doc-zoom" data-z="-" title="Alejar" aria-label="Alejar">−</button><button class="enlace mono" data-a="doc-zoom" data-z="ancho" id="doc-zoom-txt" title="Ajustar al ancho">Ajustado</button><button class="icono-t" data-a="doc-zoom" data-z="+" title="Acercar" aria-label="Acercar">+</button></div>`) +
      `<div class="doc-lienzo doc-pdf">${Array.from({ length: n }, (_, i) => `<figure class="doc-pagina" data-n="${i + 1}" data-w="${vp.width}" style="aspect-ratio:${vp.width} / ${vp.height}"><canvas></canvas><figcaption class="mono">${i + 1} / ${n}</figcaption></figure>`).join('')}</div>`;
    dibujarPdf();
  }
  function dibujarPdf() {
    const lienzo = Plat.$('.doc-pdf'); if (!lienzo || !pdf.doc) return;
    const disponible = Math.max(200, lienzo.clientWidth - 48), doc = pdf.doc;
    pdf.ancho = disponible;
    const texto = Plat.$('#doc-zoom-txt'); if (texto) texto.textContent = pdf.escala === 'ancho' ? 'Ajustado' : Math.round(pdf.escala * 100) + ' %';
    if (pdf.observador) pdf.observador.disconnect();
    const paginas = [...lienzo.querySelectorAll('.doc-pagina')];
    paginas.forEach(f => { f.dataset.hecho = ''; f.style.width = Math.floor(pdf.escala === 'ancho' ? disponible : Number(f.dataset.w) * pdf.escala * 96 / 72) + 'px'; });
    const dibujar = async f => {
      if (f.dataset.hecho || pdf.doc !== doc) return;
      f.dataset.hecho = '1';
      const p = await doc.getPage(Number(f.dataset.n)), v1 = p.getViewport({ scale: 1 });
      const vp = p.getViewport({ scale: pdf.escala === 'ancho' ? disponible / v1.width : pdf.escala * 96 / 72 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2), lim = Math.min(dpr, 4096 / vp.width);
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width * lim); c.height = Math.floor(vp.height * lim);
      await p.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: lim !== 1 ? [lim, 0, 0, lim, 0, 0] : null }).promise;
      if (pdf.doc === doc && f.isConnected) f.querySelector('canvas').replaceWith(c);
    };
    if ('IntersectionObserver' in window) {
      pdf.observador = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) dibujar(e.target).catch(err => console.warn(err)); }), { rootMargin: '800px 0px' });
      paginas.forEach(f => pdf.observador.observe(f));
    } else paginas.slice(0, 20).forEach(f => dibujar(f).catch(err => console.warn(err)));
  }
  let esperaAncho;
  window.addEventListener('resize', () => { clearTimeout(esperaAncho); esperaAncho = setTimeout(() => { const l = Plat.$('.doc-pdf'); if (l && pdf.doc && pdf.escala === 'ancho' && Math.abs(Math.max(200, l.clientWidth - 48) - pdf.ancho) > 8) dibujarPdf(); }, 200); }, { passive: true });

  /* ---------- descargar ---------- */
  async function bajarArchivo(ruta, nombre) {
    const r = await fetch(ruta, { credentials: 'same-origin' });
    if (!r.ok) {
      let m = 'No se pudo descargar.'; try { m = (await r.json()).error || m; } catch (e) { /* sin detalle */ }
      if (r.status === 401 && Api.alExpirar) Api.alExpirar();
      throw new Error(m);
    }
    const blob = await r.blob();
    const cd = r.headers.get('Content-Disposition') || '', m = cd.match(/filename\*=UTF-8''([^;]+)/) || cd.match(/filename="([^"]+)"/);
    if (m) { try { nombre = decodeURIComponent(m[1]); } catch (e) { /* se queda el nombre conocido */ } }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nombre || 'documento'; a.hidden = true;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  /* ---------- subir ---------- */
  const leerBase64 = archivo => new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onload = () => ok(String(lector.result).replace(/^data:[^,]*,/, ''));
    lector.onerror = () => mal(new Error('No se pudo leer «' + archivo.name + '» de tu equipo.'));
    lector.readAsDataURL(archivo);
  });
  function problemaDe(a) {
    const e = ext(a.name);
    if (!e || (meta.tipos.length && !meta.tipos.includes(e))) return 'tipo no permitido (.' + (e || '?') + ')';
    if (!a.size) return 'está vacío';
    if (a.size > meta.max) return 'pesa más de ' + Math.round(meta.max / 1048576) + ' MB';
    return '';
  }
  function pintarElegidos() {
    const ul = Plat.$('#doc-elegidos'); if (!ul) return;
    ul.innerHTML = elegidos.map((x, i) => `<li><span class="que">${insignia(ext(x.archivo.name))}${esc(x.archivo.name)} <span class="suave">${tam(x.archivo.size)}</span></span>
      <span class="doc-estado${x.error ? ' mal' : x.listo ? ' ok' : ''}">${x.error ? esc(x.error) : x.listo ? 'Subido ✓' : x.subiendo ? 'Subiendo…' : ''}</span>
      ${subiendo || x.listo ? '' : `<button type="button" class="enlace" data-a="doc-quitar-elegido" data-i="${i}">Quitar</button>`}</li>`).join('');
    const uno = Plat.$('#doc-sub-nombre'); if (uno) uno.hidden = elegidos.length !== 1;
    const b = Plat.$('#form-doc-subir button[type=submit]');
    if (b && !subiendo) b.textContent = elegidos.length > 1 ? 'Subir ' + elegidos.length + ' archivos' : 'Subir';
  }
  function agregarElegidos(lista) {
    [...lista].forEach(a => { if (!elegidos.some(x => x.archivo.name === a.name && x.archivo.size === a.size)) elegidos.push({ archivo: a, error: problemaDe(a) }); });
    pintarElegidos();
  }
  function destinoActual() {
    const r = rutaActual(), d = cache[clave(r)];
    if (r.tipo === 'carpeta' && r.carpeta && d && d.carpeta) return { id: r.carpeta, texto: (d.carpeta.duenoId !== yo().id ? d.carpeta.dueno + ' › ' : 'Mis documentos › ') + d.migas.map(m => m.nombre).join(' › ') };
    return { id: null, texto: 'Mis documentos' };
  }
  function modalSubir(archivos) {
    elegidos = [];
    const dest = destinoActual();
    abrir(`<h2>Subir archivos</h2><p class="suave doc-destino">${ico('archivos')}<span>Se guardarán en <b>${esc(dest.texto)}</b></span></p>
      <form id="form-doc-subir" data-carpeta="${dest.id || ''}">
        <label class="doc-soltar">${ico('archivos')}<span><b>Elige archivos</b> o arrástralos aquí</span><input type="file" id="doc-archivos" multiple accept="${esc(meta.tipos.map(t => '.' + t).join(','))}"></label>
        <ul class="lista-simple doc-elegidos" id="doc-elegidos"></ul>
        <label id="doc-sub-nombre" hidden>Nombre (opcional)<input name="titulo" maxlength="120" placeholder="Si lo dejas vacío, se usa el nombre del archivo"></label>
        <label>Nota para el historial (opcional)<input name="nota" maxlength="300" placeholder="Ej.: acta firmada, versión enviada a OFICINA…"></label>
        <p class="suave doc-ayuda">Se aceptan ${esc(meta.legible)}, hasta ${Math.round(meta.max / 1048576)} MB cada uno. Si el mismo archivo ya está en la carpeta, se avisa y no se repite.</p>
        <div class="error-form" id="error-form" role="alert"></div>
        <div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Subir</button></div>
      </form>`);
    if (archivos && archivos.length) agregarElegidos(archivos);
  }
  async function subirElegidos(form, f) {
    if (subiendo) return;
    const pendientes = elegidos.filter(x => !x.listo && !x.error);
    if (!elegidos.length) throw new Error('Elige uno o más archivos.');
    if (!pendientes.length) throw new Error('Quita los archivos marcados en rojo o elige otros.');
    const boton = form.querySelector('button[type=submit]'), err = form.querySelector('#error-form'), carpeta = form.dataset.carpeta || null;
    subiendo = true; boton.disabled = true; err.textContent = '';
    window.addEventListener('beforeunload', avisoSalida);
    let hechos = 0;
    try {
      for (let i = 0; i < pendientes.length; i++) {
        const x = pendientes[i];
        boton.textContent = pendientes.length > 1 ? `Subiendo ${i + 1} de ${pendientes.length}…` : 'Subiendo…'; x.subiendo = true; pintarElegidos();
        const propio = elegidos.length === 1 && String(f.titulo || '').trim();
        const nombre = propio ? propio.replace(/\.[a-z0-9]{1,5}$/i, '') + '.' + ext(x.archivo.name) : x.archivo.name;
        try {
          await Api.llamar('POST', 'documentos', { carpetaId: carpeta ? Number(carpeta) : null, nombre, contenido: await leerBase64(x.archivo), nota: f.nota || '' }, SUBIDA_ESPERA);
          x.listo = true; hechos++;
        } catch (e) { x.error = e.message; if (e.codigo === 401) break; }
        x.subiendo = false; pintarElegidos();
      }
    } finally { subiendo = false; boton.disabled = false; window.removeEventListener('beforeunload', avisoSalida); }
    if (hechos && enDocs()) await refrescar();
    const fallas = elegidos.filter(x => x.error).length;
    if (!fallas) { cerrar(); toast(hechos === 1 ? 'Archivo subido.' : hechos + ' archivos subidos.'); elegidos = []; return; }
    elegidos = elegidos.filter(x => !x.listo); pintarElegidos();
    err.textContent = (hechos ? 'Se subieron ' + hechos + '. ' : '') + (fallas === 1 ? 'Un archivo no se pudo subir' : fallas + ' archivos no se pudieron subir') + ': revisa el motivo en rojo, quítalos o elige otros.';
  }
  function avisoSalida(e) { e.preventDefault(); e.returnValue = ''; }

  /* ---------- registro del módulo ---------- */
  Plat.modulo({
    id: 'documentos',
    nombre: 'Gestor de documentos',
    seccion: 'documentos',
    menu: { grupo: 'Archivo', texto: 'Gestor de documentos', icono: 'archivos',
      sub: r => {
        const ru = r.seccion === 'documentos' ? leerRuta(r.resto) : {}, t = ru.tipo, c = resumen && resumen.compartidosConmigo;
        const doc = t === 'detalle' && detalles[ru.id];
        return [{ href: '#/documentos', texto: 'Mis documentos', icono: 'archivos', activo: t === 'carpeta' || !!(doc && doc.permiso === 'dueno' && doc.mio) },
          { href: '#/documentos/compartidos', texto: 'Compartidos conmigo', icono: 'usuarios', activo: t === 'compartidos' || !!(doc && doc.permiso !== 'dueno'), extra: c ? `<span class="cuenta-item">${num(c)}</span>` : '' },
          ...(dev() ? [{ href: '#/documentos/todos', texto: 'Todos los usuarios', icono: 'sedes', activo: t === 'todos' || !!(doc && doc.permiso === 'dueno' && !doc.mio) }] : []),
          { href: '#/documentos/papelera', texto: 'Papelera', icono: 'respaldos', activo: t === 'papelera' },
          { href: '#/documentos/bitacora', texto: 'Bitácora', icono: 'historial', activo: t === 'bitacora' }];
      } },
    puedeVer: u => !!u,
    titulo: resto => {
      const r = leerRuta(resto);
      if (r.tipo === 'detalle') return detalles[r.id] ? detalles[r.id].nombre : 'Documento';
      if (r.tipo === 'carpeta') { const d = cache[clave(r)]; return r.carpeta ? (d && d.carpeta ? d.carpeta.nombre : 'Carpeta') : 'Mis documentos'; }
      return titulo(r);
    },
    vista: resto => {
      guardada = Plat.$('#doc-previa');               // la pantalla aún no se ha cambiado: se guarda la vista previa ya dibujada
      if (!Plat.sinConexion()) volvio = anotar(resto);   // antes de dibujar, para que «Volver» ya diga a dónde lleva
      return Plat.sinConexion()
        ? '<h1>Gestor de documentos</h1><p class="sub">Esta sección necesita conexión con la red de la empresa. Cuando vuelvas a la red podrás ver, subir y compartir documentos.</p>'
        : `<div id="doc-raiz">${pintar(resto)}</div>`;
    },
    alMostrar: async resto => {
      if (Plat.sinConexion()) return;
      const r = leerRuta(resto), aun = () => enDocs() && Plat.ruta().resto === resto && Plat.$('#doc-raiz');
      if (r.tipo === 'detalle') { if (previa.id !== r.id) { previa = { id: r.id, version: null }; hoja = 0; editando = false; pdf.escala = 'ancho'; } }
      else { cerrarPdf(); previa = { id: null, version: null }; editando = false; }
      if (r.tipo !== 'detalle' && resto !== busquedaEn) { busqueda = ''; resultados = null; busquedaEn = null; filtroBusq = { tipo: '', desde: '', hasta: '' }; }   // al abrir un resultado y volver, la búsqueda sigue ahí
      if (r.tipo !== 'detalle') contexto = null;
      const y = volvio ? posiciones[resto] || 0 : 0; volvio = false;
      const bajar = () => { if (y && aun()) window.scrollTo(0, y); };
      if (y && (r.tipo === 'detalle' ? detalles[r.id] : cache[clave(r)])) requestAnimationFrame(bajar);   // se pinta con lo guardado: se baja ya, sin esperar
      if (r.tipo === 'detalle' && detalles[r.id]) {     // con lo que ya se tenía, mientras llega lo nuevo
        const nueva = Plat.$('#doc-previa');
        if (guardada && nueva && guardada.dataset.de === firma(detalles[r.id])) nueva.replaceWith(guardada); else pintarPrevia(detalles[r.id]);
      }
      guardada = null;
      try {
        await cargar(r);
        if (!aun()) return;
        const enfocado = document.activeElement && document.activeElement.id, arriba = window.scrollY;
        const conservada = ponerRaiz(resto);
        Plat.pintarMarco();
        if (enfocado === 'doc-buscar' && Plat.$('#doc-buscar')) { const b = Plat.$('#doc-buscar'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
        if (y && arriba < 4) bajar();                   // no había nada guardado: se baja cuando llega la lista (si la persona no se movió ya)
        if (enfocar) { const b = Plat.$(enfocar + ':not(:disabled)'); if (b) b.focus({ preventScroll: true }); enfocar = null; }
        if (r.tipo === 'detalle') { if (!conservada) pintarPrevia(detalles[r.id]); if (detalles[r.id].permiso === 'dueno') llenarPersonas(detalles[r.id]); }
        else if (buscando()) buscarAhora();
      } catch (e) {
        if (aun()) Plat.$('#doc-raiz').innerHTML = `${navegacion(resto, '')}<h1>${esc(titulo(r) || 'Documentos')}</h1><div class="tabla-caja"><p class="vacio">${esc(e.message)}${e.codigo === 404 ? ' <a href="#/documentos">Ir a Mis documentos</a>' : ' Recarga la página para intentarlo de nuevo.'}</p></div>`;
      }
    },
    detener() {
      cerrarPdf(); Object.keys(cache).forEach(k => delete cache[k]); Object.keys(detalles).forEach(k => delete detalles[k]); abiertos.clear();
      resumen = null; busqueda = ''; resultados = null; elegidos = []; previa = { id: null, version: null }; editando = false; personas = null;
      filtros = { u: '', a: '', desde: '', hasta: '', q: '' }; paginaBitacora = 1; meta = { max: 20 * 1048576, tipos: [], legible: '' };
      busquedaEn = null; contexto = null; pila = []; filtroBusq = { tipo: '', desde: '', hasta: '' }; filtroComp = { q: '', por: '', permiso: '', tipo: '' }; Object.keys(posiciones).forEach(k => delete posiciones[k]);
    }
  });

  async function llenarPersonas(d) {
    const sel = Plat.$('#doc-personas'); if (!sel) return;
    try {
      if (!personas) personas = (await Api.llamar('GET', 'documentos/personas')).personas;
    } catch (e) {   // la lista se vuelve a pedir la próxima vez que se abra el documento
      sel.innerHTML = `<option value="">No se pudo cargar la lista de personas: ${esc(e.message)}</option>`;
      return;
    }
    const ya = new Set(d.compartido.map(s => s.usuarioId));
    const libres = personas.filter(p => p.id !== d.duenoId && !ya.has(p.id));
    const otras = personas.some(p => p.id !== d.duenoId);
    sel.innerHTML = libres.length ? '<option value="">Elegir persona…</option>' + libres.map(p => `<option value="${p.id}">${esc(p.nombre)} (${esc(p.usuario)})</option>`).join('')
      : `<option value="">${otras ? 'Ya está compartido con todas las cuentas' : 'Aún no hay otras cuentas'}</option>`;
    sel.disabled = !libres.length;
    sel.form.querySelectorAll('select[name=permiso], button[type=submit]').forEach(x => { x.disabled = !libres.length; });
  }
  async function refrescar(msg) {
    await cargar(rutaActual()).catch(() => {});
    if (msg) toast(msg);
    if (enDocs()) Plat.render();                    // repinta sin subir al inicio de la página
  }
  async function buscarAhora() {
    const r = rutaActual(), caja = Plat.$('#doc-lista');
    if (!caja) return;
    if (!buscando()) { resultados = null; if (cache[clave(r)]) caja.innerHTML = tablaCarpeta(cache[clave(r)], r); return Plat.revisarBarraH(); }
    const pedido = () => new URLSearchParams(Object.assign({ q: busqueda.trim(), carpeta: r.carpeta || '', todos: r.tipo === 'todos' ? 1 : '' }, filtroBusq)).toString();
    const pide = pedido();
    try {
      const d = await Api.llamar('GET', 'documentos?' + pide);
      if (pedido() !== pide || !Plat.$('#doc-lista')) return;   // mientras llegaba, se cambió la búsqueda
      resultados = d.buscar; Plat.$('#doc-lista').innerHTML = tablaResultados(resultados); Plat.revisarBarraH();
    } catch (e) { toast(e.message, true); }
  }
  async function elegirCarpeta(tituloV, dueno, excluir) {
    const l = (await Api.llamar('GET', 'documentos/carpetas' + (dueno && dueno !== yo().id ? '?dueno=' + dueno : ''))).carpetas;
    const fuera = new Set(excluir ? [excluir] : []);
    for (let cambio = !!excluir; cambio;) { cambio = false; l.forEach(c => { if (!fuera.has(c.id) && fuera.has(c.padreId)) { fuera.add(c.id); cambio = true; } }); }   // ni ella ni lo que tiene dentro
    abrir(`<h2>${esc(tituloV)}</h2><form id="form-doc-destino"><label>Carpeta de destino<select name="destino" required>
      <option value="0">${dueno && dueno !== yo().id ? 'Raíz (sin carpeta)' : 'Mis documentos (sin carpeta)'}</option>${l.filter(c => !fuera.has(c.id)).map(c => `<option value="${c.id}">${esc(c.ruta)}</option>`).join('')}</select></label>
      <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Mover</button></div></form>`);
  }
  function mostrarReemplazo(a) {
    const d = actual(), p = Plat.$('#doc-elegido-uno'); if (!p || !d || !a) return;
    archivoSoltado = a;
    const malo = ext(a.name) !== d.ext ? 'debe ser .' + d.ext : problemaDe(a);
    p.innerHTML = `${insignia(ext(a.name))}<span>${esc(a.name)} <span class="suave">${tam(a.size)}</span></span>${malo ? ` <span class="doc-estado mal">${esc(malo)}</span>` : ''}`;
  }

  Object.assign(Plat.acciones, {
    'doc-ir': el => {
      if (/^#\/documentos\/d\//.test(el.dataset.href) && el.closest('#doc-raiz')) {   // se recuerda la lista para «Anterior / Siguiente»
        const filas = [...Plat.$('#doc-raiz').querySelectorAll('tr[data-a="doc-ir"][data-nombre]')];
        contexto = { ids: filas.map(f => f.dataset.href.replace('#/documentos/d/', '')), nombres: filas.map(f => f.dataset.nombre), desde: Plat.ruta().resto };
      }
      location.hash = el.dataset.href;
    },
    'doc-volver': () => {
      const v = destinoVolver(Plat.ruta().resto); if (!v) return;
      enfocar = '[data-a="doc-volver"]';
      if (v.atras) history.back(); else irA(v.resto, true);   // entró directo: sube a la carpeta sin dejar un paso de más en el historial
    },
    'doc-hermano': el => { enfocar = `[data-a="doc-hermano"][data-paso="${el.dataset.paso}"]`; pasar(Number(el.dataset.paso)); },
    'doc-descargar': async el => {
      el.disabled = true;
      try { await bajarArchivo(url(el.dataset.id, 'descargar', el.dataset.v ? Number(el.dataset.v) : null), el.dataset.nombre); } catch (e) { toast(e.message, true); } finally { el.disabled = false; }
    },
    'doc-subir': () => modalSubir(),
    'doc-quitar-elegido': el => { elegidos.splice(Number(el.dataset.i), 1); pintarElegidos(); },
    'doc-nueva-carpeta': () => {
      const dest = destinoActual();
      abrir(`<h2>Nueva carpeta</h2><p class="suave doc-destino">${ico('archivos')}<span>Dentro de <b>${esc(dest.texto)}</b></span></p><form id="form-doc-carpeta" data-padre="${dest.id || ''}"><label>Nombre<input name="nombre" required maxlength="80" placeholder="Ej.: Actas 2026, Manuales, Inventarios"></label>
        <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Crear</button></div></form>`);
    },
    'doc-renombrar-carpeta': el => abrir(`<h2>Renombrar carpeta</h2><form id="form-doc-carpeta" data-id="${esc(el.dataset.id)}"><label>Nombre<input name="nombre" required maxlength="80" value="${esc(el.dataset.nombre)}"></label>
        <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Guardar</button></div></form>`),
    'doc-mover-carpeta': async el => { destinoMover = { tipo: 'carpeta', id: Number(el.dataset.id) }; try { await elegirCarpeta('Mover carpeta', Number(el.dataset.dueno), Number(el.dataset.id)); } catch (e) { toast(e.message, true); } },
    'doc-quitar-carpeta': async el => {
      const n = Number(el.dataset.n);
      if (!confirm('¿Enviar la carpeta «' + el.dataset.nombre + '» a la papelera' + (n ? ' con todo lo que tiene' : '') + '? Se puede restaurar después.')) return;
      try { await Api.llamar('POST', 'documentos/carpetas/' + el.dataset.id, { accion: 'quitar' }); await refrescar('Carpeta enviada a la papelera.'); } catch (e) { toast(e.message, true); }
    },
    'doc-quitar': async el => {
      if (!confirm('¿Enviar «' + el.dataset.nombre + '» a la papelera? Se puede restaurar después.')) return;
      try {
        await Api.llamar('POST', 'documentos/' + el.dataset.id, { accion: 'quitar' });
        const d = detalles[el.dataset.id];
        if (rutaActual().tipo === 'detalle' && d) { const a = destinoVolver(Plat.ruta().resto); delete detalles[d.id]; toast('Enviado a la papelera.'); if (a && a.atras) history.back(); else irA(d.carpetaId ? 'c/' + d.carpetaId : d.mio ? '' : 'todos', true); }   // vuelve a donde estaba, sin dejar el documento eliminado en «atrás»
        else await refrescar('Enviado a la papelera.');
      } catch (e) { toast(e.message, true); }
    },
    'doc-restaurar': async el => {
      try { const r = await Api.llamar('POST', 'documentos/papelera/' + el.dataset.lote, { accion: 'restaurar' }); await refrescar('«' + el.dataset.nombre + '» restaurado' + (r.aRaiz ? ' en Mis documentos (su carpeta ya no estaba).' : '.')); }
      catch (e) { toast(e.message, true); }
    },
    'doc-reemplazar': () => {
      const d = actual(); if (!d) return;
      const soltado = archivoSoltado;
      abrir(`<h2>Subir versión nueva</h2><p class="suave">De «${esc(d.nombre)}». La versión ${num(d.version)} no se borra: queda en el historial y se puede ver y descargar.</p>
        <form id="form-doc-reemplazar"><label class="doc-soltar">${ico('archivos')}<span><b>Elige el archivo</b> (.${esc(d.ext)}) o arrástralo aquí</span><input type="file" name="archivo" id="doc-reemplazo" accept=".${esc(d.ext)}"></label>
        <p class="doc-elegido-uno" id="doc-elegido-uno"></p>
        <label>Nota para el historial (opcional)<input name="nota" maxlength="300" placeholder="Ej.: se actualizó la lista de puertos"></label>
        <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Guardar versión nueva</button></div></form>`);
      if (soltado) mostrarReemplazo(soltado);
    },
    'doc-renombrar': () => {
      const d = actual(); if (!d) return;
      abrir(`<h2>Renombrar documento</h2><form id="form-doc-renombrar"><label>Nombre<span class="doc-con-ext"><input name="nombre" required maxlength="120" value="${esc(base(d.nombre))}"><span class="mono suave">.${esc(d.ext)}</span></span></label>
        <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Guardar</button></div></form>`);
    },
    'doc-mover': async () => { const d = actual(); if (!d) return; destinoMover = { tipo: 'archivo', id: d.id }; try { await elegirCarpeta('Mover «' + d.nombre + '»', d.duenoId, null); } catch (e) { toast(e.message, true); } },
    'doc-descompartir': async el => {
      const d = actual(); if (!d || !confirm('¿Dejar de compartir «' + d.nombre + '» con ' + el.dataset.nombre + '?')) return;
      try { detalles[d.id] = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'dejar-de-compartir', usuarioId: Number(el.dataset.u) }); toast('Ya no está compartido con ' + el.dataset.nombre + '.'); Plat.render(); }
      catch (e) { toast(e.message, true); }
    },
    'doc-ver-version': el => {
      const d = actual(); if (!d) return;
      previa = { id: d.id, version: Number(el.dataset.v) === d.version ? null : Number(el.dataset.v) }; editando = false;
      ponerRaiz(Plat.ruta().resto);                    // se repinta en el mismo lugar
      if (d.permiso === 'dueno') llenarPersonas(d);
      pintarPrevia(d);
    },
    'doc-hoja': el => { hoja = Number(el.dataset.i) || 0; const d = actual(); if (d) pintarPrevia(d); },
    'doc-editar': () => { editando = true; const d = actual(); if (d) pintarPrevia(d); },
    'doc-editar-cancelar': () => { editando = false; const d = actual(); if (d) pintarPrevia(d); },
    'doc-img-tamano': el => { const c = Plat.$('.doc-img-caja'); if (!c) return; c.classList.toggle('real'); el.textContent = c.classList.contains('real') ? 'Ajustar' : 'Tamaño real'; },
    'doc-zoom': el => {
      const z = el.dataset.z;
      if (z === 'ancho') pdf.escala = 'ancho';
      else {
        const p1 = Plat.$('.doc-pdf .doc-pagina'), ahora = pdf.escala === 'ancho' && p1 ? p1.clientWidth / (Number(p1.dataset.w) * 96 / 72) : pdf.escala;
        const cerca = ZOOM.reduce((m, x, k) => Math.abs(x - ahora) < Math.abs(ZOOM[m] - ahora) ? k : m, 0);
        pdf.escala = ZOOM[Math.max(0, Math.min(ZOOM.length - 1, cerca + (z === '+' ? 1 : -1)))];
      }
      dibujarPdf();
    },
    'doc-limpiar-busqueda': () => {
      busqueda = ''; filtroBusq = { tipo: '', desde: '', hasta: '' }; resultados = null;
      ['#doc-buscar', '#doc-f-tipo', '#doc-f-desde', '#doc-f-hasta'].forEach(s => { const x = Plat.$(s); if (x) x.value = ''; });
      buscarAhora(); const b = Plat.$('#doc-buscar'); if (b) b.focus();
    },
    'doc-limpiar-filtros': () => { filtros = { u: '', a: '', desde: '', hasta: '', q: '' }; paginaBitacora = 1; refrescar(); },
    'doc-pagina': async el => {
      paginaBitacora = Number(el.dataset.p) || 1; await refrescar();
      const t = Plat.$('#doc-raiz .tabla-caja'), arriba = t && t.getBoundingClientRect().top;
      if (t && arriba < 70) window.scrollTo(0, window.scrollY + arriba - 80);   // la página nueva se ve desde su primera fila
    },
    'doc-exportar': async el => {
      el.disabled = true;
      try { await bajarArchivo('/api/documentos/actividad/pdf?' + new URLSearchParams(el.dataset.todo === '1' ? { todo: 1 } : filtros), 'bitacora-documentos.pdf'); toast('PDF de la bitácora descargado.'); }
      catch (e) { toast(e.message, true); } finally { el.disabled = false; }
    }
  });

  Object.assign(Plat.formularios, {
    'form-doc-subir': subirElegidos,
    'form-doc-carpeta': async (form, f) => {
      if (form.dataset.id) await Api.llamar('POST', 'documentos/carpetas/' + form.dataset.id, { accion: 'renombrar', nombre: f.nombre });
      else await Api.llamar('POST', 'documentos/carpetas', { nombre: f.nombre, padreId: form.dataset.padre ? Number(form.dataset.padre) : null });
      cerrar(); await refrescar(form.dataset.id ? 'Carpeta renombrada.' : 'Carpeta creada.');
    },
    'form-doc-destino': async (form, f) => {
      const destino = Number(f.destino) || null, m = destinoMover; if (!m) return;
      if (m.tipo === 'carpeta') await Api.llamar('POST', 'documentos/carpetas/' + m.id, { accion: 'mover', destinoId: destino });
      else detalles[m.id] = await Api.llamar('POST', 'documentos/' + m.id, { accion: 'mover', carpetaId: destino });
      const nombre = form.querySelector('select').selectedOptions[0].textContent;
      cerrar(); await refrescar('Movido a «' + nombre + '».');
    },
    'form-doc-reemplazar': async (form, f) => {
      const d = actual(), a = archivoSoltado || (form.querySelector('[name=archivo]').files || [])[0];
      if (!d || !a) throw new Error('Elige el archivo.');
      if (ext(a.name) !== d.ext) throw new Error('La versión nueva debe ser del mismo tipo (.' + d.ext + ').');
      const p = problemaDe(a); if (p) throw new Error('Ese archivo ' + p + '.');
      const b = form.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Subiendo…';
      try {
        const n = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'reemplazar', version: d.version, nombre: a.name, contenido: await leerBase64(a), nota: f.nota || '' }, SUBIDA_ESPERA);
        detalles[d.id] = n; previa = { id: d.id, version: null }; archivoSoltado = null;
        cerrar(); toast('Versión ' + n.version + ' guardada. La anterior sigue en el historial.'); Plat.render();
      } catch (e) {
        b.disabled = false; b.textContent = 'Guardar versión nueva';
        if (e.codigo === 409) Api.llamar('GET', 'documentos/' + d.id).then(x => { detalles[d.id] = x; }).catch(() => {});   // la próxima vez se parte de la versión nueva
        throw e;
      }
    },
    'form-doc-texto': async (form, f) => {
      const d = actual(); if (!d) return;
      const b = form.querySelector('button[type=submit]'); b.disabled = true;
      try {
        detalles[d.id] = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'texto', version: d.version, texto: f.texto, nota: f.nota || '' });
        editando = false; toast('Cambios guardados como versión ' + detalles[d.id].version + '.'); Plat.render();
      } catch (e) { b.disabled = false; if (e.codigo === 409) Api.llamar('GET', 'documentos/' + d.id).then(x => { detalles[d.id] = x; }).catch(() => {}); throw e; }
    },
    'form-doc-renombrar': async (form, f) => {
      const d = actual(); if (!d) return;
      detalles[d.id] = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'renombrar', nombre: String(f.nombre).trim() + '.' + d.ext });
      cerrar(); toast('Nombre cambiado.'); Plat.render();
    },
    'form-doc-compartir': async (form, f) => {
      const d = actual(); if (!d) return;
      if (!f.usuarioId) throw new Error('Elige con quién compartirlo.');
      const quien = form.querySelector('#doc-personas').selectedOptions[0].textContent.replace(/ \([^)]*\)$/, '');
      detalles[d.id] = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'compartir', usuarioId: Number(f.usuarioId), permiso: f.permiso });
      toast('Compartido con ' + quien + (f.permiso === 'editar' ? ' (puede editar).' : ' (solo ver).')); Plat.render();
    },
    'form-doc-filtros': async (form, f) => { filtros = { u: f.u || '', a: f.a || '', desde: f.desde || '', hasta: f.hasta || '', q: f.q || '' }; paginaBitacora = 1; await refrescar(); }
  });

  /* ---------- buscar, permisos, elegir archivos y arrastrar ---------- */
  const filtrosCompartidos = () => { const d = cache[clave(rutaActual())], caja = Plat.$('#doc-comp-lista'); if (d && caja) { caja.innerHTML = tablaCompartidos(d); Plat.revisarBarraH(); } };
  document.addEventListener('input', e => {
    if (e.target.id === 'doc-c-q') { filtroComp.q = e.target.value; return filtrosCompartidos(); }
    if (e.target.id !== 'doc-buscar') return;
    busqueda = e.target.value; busquedaEn = Plat.ruta().resto; clearTimeout(esperaBusqueda);
    esperaBusqueda = setTimeout(buscarAhora, busqueda.trim() ? 220 : 0);   // solo se repinta la lista: el cuadro no pierde el foco
  });
  document.addEventListener('change', async e => {
    const t = e.target;
    const fb = { 'doc-f-tipo': 'tipo', 'doc-f-desde': 'desde', 'doc-f-hasta': 'hasta' }[t.id], fc = { 'doc-c-por': 'por', 'doc-c-permiso': 'permiso', 'doc-c-tipo': 'tipo' }[t.id];
    if (fb) { filtroBusq[fb] = t.value; busquedaEn = Plat.ruta().resto; clearTimeout(esperaBusqueda); return buscarAhora(); }
    if (fc) { filtroComp[fc] = t.value; return filtrosCompartidos(); }
    if (t.id === 'doc-archivos') { agregarElegidos(t.files); t.value = ''; }
    else if (t.id === 'doc-reemplazo' && t.files && t.files[0]) mostrarReemplazo(t.files[0]);
    else if (t.dataset && t.dataset.docPermiso) {
      const d = actual(); if (!d) return;
      try { detalles[d.id] = await Api.llamar('POST', 'documentos/' + d.id, { accion: 'compartir', usuarioId: Number(t.dataset.docPermiso), permiso: t.value }); toast('Permiso cambiado: ' + (t.value === 'editar' ? 'puede editar.' : 'solo ver.')); }
      catch (err) { toast(err.message, true); Plat.render(); }
    }
  });
  // Hasta dónde se bajó en cada pantalla, para regresar al mismo punto con «Volver» o «atrás».
  window.addEventListener('scroll', () => { if (enDocs()) posiciones[Plat.ruta().resto] = window.scrollY; }, { passive: true });
  // Los nombres son enlaces de verdad: Ctrl + clic (o la rueda) los abre en otra pestaña; el clic normal abre en la misma.
  document.addEventListener('click', e => { if ((e.ctrlKey || e.metaKey || e.shiftKey) && enDocs() && e.target.closest('tr.fila a[href]')) e.stopPropagation(); }, true);
  // En un documento, ← y → pasan al anterior o al siguiente de la lista de donde se abrió (si no se está escribiendo).
  document.addEventListener('keydown', e => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !enDocs() || rutaActual().tipo !== 'detalle') return;
    const a = document.activeElement;
    if ((a && (/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) || a.isContentEditable)) || Plat.$('#modal').open || !contexto) return;
    if (a && a.closest && a.closest('.tabla-caja, .doc-lienzo, .doc-pdf')) return;   // dentro de una tabla o vista que se desplaza de lado
    e.preventDefault(); enfocar = null; pasar(e.key === 'ArrowLeft' ? -1 : 1);
  });
  const conArchivos = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const puedeSoltar = () => enDocs() && !Plat.sinConexion() && ['carpeta', 'todos', 'detalle'].includes(rutaActual().tipo);
  let fueraDe;
  document.addEventListener('dragover', e => {
    if (!conArchivos(e) || !puedeSoltar()) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('doc-soltando'); clearTimeout(fueraDe); fueraDe = setTimeout(() => document.body.classList.remove('doc-soltando'), 150);
  });
  document.addEventListener('drop', e => {
    if (!conArchivos(e) || !puedeSoltar()) return;
    e.preventDefault(); document.body.classList.remove('doc-soltando');
    const archivos = e.dataTransfer.files;
    if (Plat.$('#form-doc-subir')) return agregarElegidos(archivos);
    if (Plat.$('#form-doc-reemplazar')) return mostrarReemplazo(archivos[0]);
    if (rutaActual().tipo === 'detalle') {                  // sobre un documento: un archivo del mismo tipo es su versión nueva
      const d = actual();
      if (!d || d.permiso === 'ver' || d.borrado) return toast('Este documento es solo para ver: no se le pueden subir versiones.', true);
      if (archivos.length !== 1 || ext(archivos[0].name) !== d.ext) return toast('Para subir una versión nueva suelta un solo archivo .' + d.ext + '. Para subir documentos nuevos, suéltalos en una carpeta.', true);
      archivoSoltado = archivos[0]; return Plat.acciones['doc-reemplazar']();
    }
    modalSubir(archivos);
  });
  document.getElementById('modal').addEventListener('close', () => { archivoSoltado = null; });
})();
