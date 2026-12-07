/* plataforma.js — la plataforma del área: entrada, menú lateral, barra superior, inicio, ajustes de la cuenta y usuarios.
   Cada herramienta es un módulo que se pinta dentro (hoy: el Mapa de red y la calculadora de subredes).
   Para añadir una herramienta nueva: escribir su archivo js, registrarla con Plataforma.modulo(...) y añadirla a MENU. */
(function () {
  'use strict';
  const Api = window.RedApi, Sync = window.RedSync, Campo = window.RedCampo;
  const ROLES = { tecnico: 'Usuario', lector: 'Jefe (master)', admin: 'Desarrollador' };   // por dentro: tecnico / lector / admin
  const DESCRIPCION_ROL = { admin: 'todo, incluso crear usuarios, respaldos y la bitácora de seguridad', tecnico: 'añade y edita la información de sedes y switches', lector: 've todo, sin cambiar nada' };
  const ETIQUETA_EVENTO = { 'acceso-correcto': 'Entró', 'acceso-fallido': 'Intento fallido', 'acceso-denegado': 'PC no permitida', 'sesion-cerrada': 'Cerró sesión',
    'clave-cambiada': 'Cambió su contraseña', 'cambio-clave-fallido': 'Cambio de contraseña fallido', 'clave-reiniciada': 'Contraseña reiniciada', 'usuario-creado': 'Usuario creado',
    'usuario-activado': 'Usuario activado', 'usuario-desactivado': 'Usuario desactivado', 'rol-cambiado': 'Rol cambiado', '2fa-activado': 'Dos pasos activado',
    '2fa-desactivado': 'Dos pasos desactivado', '2fa-reiniciado': 'Dos pasos reiniciado', 'respaldo-descargado': 'Respaldo descargado', 'permiso-crear-usuarios': 'Permiso de crear usuarios', 'administrador-creado': 'Administrador creado', 'demo-creada': 'Demostración preparada',
    'verificacion-clave-fallida': 'Contraseña incorrecta al preparar campo', 'copia-campo-preparada': 'Laptop preparada para campo',
    'documento-subido': 'Documento subido', 'documento-reemplazado': 'Documento: versión nueva', 'documento-descargado': 'Documento descargado', 'documento-renombrado': 'Documento renombrado',
    'documento-movido': 'Documento movido', 'documento-a-papelera': 'Documento a la papelera', 'documento-restaurado': 'Documento restaurado',
    'categoria-creada': 'Categoría creada', 'categoria-renombrada': 'Categoría renombrada', 'categoria-eliminada': 'Categoría eliminada' };
  const EVENTO_ALERTA = ['acceso-fallido', 'acceso-denegado', 'cambio-clave-fallido', 'verificacion-clave-fallida'];
  // Lo nuevo de cada versión, en palabras sencillas (se muestra en el inicio).
  const NOVEDADES = [
    'Nueva plataforma del área: entrada, cuenta y usuarios en un solo lugar, con menú lateral.',
    'Inicio con el resumen de la red: ocupación por sede, pendientes y datos por completar.',
    'Comandos de switches: guía para los Catalyst 2950 y 2960 y generador de configuración listo para pegar por la consola (también desde los datos del Mapa de red).',
    'Mapa de red: nueva lista «Por completar» con los datos que faltan anotar (en rojo).',
    'Gestor de documentos: cada persona con sus carpetas y documentos, compartir con permisos, vistas previas dentro de la página (PDF, Word, Excel…), versiones, papelera y bitácora en PDF.',
    'Calculadora de subredes, conectada con las VLAN del Mapa de red.',
    'Modo claro y oscuro, pantalla completa y búsqueda rápida con la tecla /.'
  ];

  /* ---------- iconos (trazos simples, 20×20) ---------- */
  const I = {
    inicio: '<path d="M3 9.2 10 3.8l7 5.4V16a1 1 0 0 1-1 1h-3.6v-4.6H7.6V17H4a1 1 0 0 1-1-1z"/>',
    mapa: '<circle cx="10" cy="4.3" r="1.9"/><circle cx="4.3" cy="15.2" r="1.9"/><circle cx="15.7" cy="15.2" r="1.9"/><circle cx="10" cy="10.6" r="1.5"/><path d="M10 6.2v2.9M8.8 11.6l-3 2.3M11.2 11.6l3 2.3"/>',
    sedes: '<path d="M4 17V5.2l6-2.2v14M10 7l6 2.1V17M2.8 17h14.4M6.6 7.6v.01M6.6 10.6v.01M6.6 13.6v.01M13 11.4v.01M13 14.2v.01"/>',
    pendientes: '<circle cx="10" cy="10" r="7"/><path d="M10 6.2V10l2.6 1.8"/>',
    completar: '<path d="M4 16.2h3.2l8.4-8.4a2.2 2.2 0 0 0-3.2-3.2L4 13z"/><path d="M11.2 5.8l3 3"/>',
    switches: '<rect x="2.5" y="6.2" width="15" height="7.6" rx="1.6"/><path d="M5.6 10h.01M8.1 10h.01M10.6 10h.01M13.1 10h.01"/>',
    historial: '<path d="M3.6 10a6.4 6.4 0 1 0 1.9-4.6L3.6 7.2M3.6 3.8v3.4H7M10 6.8v3.4l2.2 1.4"/>',
    archivos: '<path d="M3 6.2V15a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 17 15V8.3a1.5 1.5 0 0 0-1.5-1.5H10L8.3 4.7H4.5A1.5 1.5 0 0 0 3 6.2z"/>',
    guia: '<path d="M4 3.5h9.5A1.5 1.5 0 0 1 15 5v12H5.5A1.5 1.5 0 0 1 4 15.5z"/><path d="M4 15.5A1.5 1.5 0 0 1 5.5 14H15M7.5 7h4"/>',
    comandos: '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="m6 8 2.6 2L6 12M10.5 12.5H14"/>',
    subredes: '<rect x="4" y="2.6" width="12" height="14.8" rx="2"/><path d="M7 6.2h6M7 10h.01M10 10h.01M13 10h.01M7 13.4h.01M10 13.4h.01M13 13.4h.01"/>',
    inventario: '<path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5zM3 6.5 10 10l7-3.5M10 10v7"/>',
    incidentes: '<path d="M10 2.8 16 5v4.5c0 3.6-2.5 6.3-6 7.7-3.5-1.4-6-4.1-6-7.7V5z"/><path d="M10 7v3.4M10 13.2h.01"/>',
    respaldos: '<ellipse cx="10" cy="5" rx="6" ry="2.3"/><path d="M4 5v10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3V5M4 10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3"/>',
    usuarios: '<circle cx="7.6" cy="7" r="2.9"/><path d="M2.6 16.6c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3M13.1 4.3a2.9 2.9 0 0 1 0 5.4M14.9 12.6c1.4.6 2.3 2 2.6 4"/>',
    ajustes: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.6v2.1M10 15.3v2.1M2.6 10h2.1M15.3 10h2.1M4.8 4.8l1.5 1.5M13.7 13.7l1.5 1.5M4.8 15.2l1.5-1.5M13.7 6.3l1.5-1.5"/>',
    salir: '<path d="M12 4.4h3a1.5 1.5 0 0 1 1.5 1.5v8.2a1.5 1.5 0 0 1-1.5 1.5h-3M8 6.4 4.4 10 8 13.6M4.4 10H12.4"/>',
    flecha: '<path d="m7.5 4.5 5.5 5.5-5.5 5.5"/>',
    candado: '<rect x="4" y="9" width="12" height="8.4" rx="1.8"/><path d="M6.8 9V6.6a3.2 3.2 0 0 1 6.4 0V9"/>'
  };
  const ico = n => `<svg viewBox="0 0 20 20" aria-hidden="true">${I[n] || ''}</svg>`;

  /* ---------- estado ---------- */
  const Plataforma = { acciones: {}, formularios: {}, modulos: {}, ROLES, ico };
  let yo = null, info = { version: '', demo: null, nombre: 'Redes y Seguridad Informática', area: 'Redes y Seguridad Informática' }, sesionTerminada = false;
  let ruta = { seccion: '', resto: '' };

  /* ---------- utilidades compartidas con los módulos ---------- */
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('es-HN');
  const fechaCorta = iso => (iso ? new Date(iso).toLocaleString('es-HN', { dateStyle: 'short', timeStyle: 'short' }) : '');
  function haceCuanto(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (!(s >= 0)) return fechaCorta(iso);
    if (s < 60) return 'hace un momento';
    if (s < 3600) return 'hace ' + Math.round(s / 60) + ' min';
    if (s < 86400) return 'hace ' + Math.round(s / 3600) + ' h';
    if (s < 86400 * 7) return 'hace ' + Math.round(s / 86400) + ' d';
    return new Date(iso).toLocaleDateString('es-HN', { day: 'numeric', month: 'short' });
  }
  function toast(msg, mal) {
    const t = document.createElement('div');
    t.className = 'toast' + (mal ? ' mal' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), mal ? 7000 : 3500);
  }
  function abrir(html) {
    const m = $('#modal');
    m.innerHTML = '<div class="modal-in">' + html + '</div>';
    if (!m.open) { m.showModal(); document.documentElement.classList.add('modal-abierto'); }
    m.scrollTop = 0;   // cada ventana (también «Guardar y siguiente») empieza arriba
    const p = m.querySelector('input:not([readonly]):not([type=hidden]):not(:disabled),select:not(:disabled)'); if (p) p.focus();
  }
  const cerrar = () => { const m = $('#modal'); if (m.open) m.close(); };
  // Al cerrarse la ventana (con un botón, con Esc o al cambiar de pantalla) la página vuelve a poder desplazarse, en el mismo lugar.
  $('#modal').addEventListener('close', () => document.documentElement.classList.remove('modal-abierto'));
  let ultimoAviso = 0;
  function falloInesperado(e) {
    console.error(e);
    if (!yo || Date.now() - ultimoAviso < 5000) return;
    ultimoAviso = Date.now();
    toast('Ocurrió un problema inesperado. Si se repite, recarga la página.', true);
  }
  function errorForm(form, msg) {
    const e = form.querySelector('#error-form');
    if (e) e.textContent = msg; else toast(msg, true);
  }
  Object.assign(Plataforma, { $, esc, num, fechaCorta, haceCuanto, toast, abrir, cerrar, errorForm, falloInesperado,
    yo: () => yo, info: () => info, esAdmin: () => !!yo && yo.rol === 'admin', puedeEditar: () => !!yo && yo.rol !== 'lector', esJefe: () => !!yo && yo.rol === 'lector',
    enVistaPrevia: () => !!yo && !!yo.rolReal && yo.rol !== yo.rolReal });

  // Un módulo se registra con: { id, nombre, preparar(yo), detener(), render(resto, arriba), titulo(resto), contadores() }   (así está hecho el Mapa de red)
  // Un módulo NUEVO, más sencillo, se registra con: { id, nombre, seccion, menu: { grupo, texto, icono }, puedeVer(yo), vista(resto) → html, alMostrar(resto), detener() }
  // y aparece solo en el menú y en su ruta #/<seccion>/…  (ver web/js/_plantilla-modulo.js y docs/COMO_AGREGAR_UN_MODULO.md).
  Plataforma.modulo = m => { Plataforma.modulos[m.id] = m; };
  const externo = seccion => seccion && Object.values(Plataforma.modulos).find(m => m.seccion === seccion && m.vista);
  const puedeVerMod = m => { try { return !m.puedeVer || m.puedeVer(yo); } catch (e) { return false; } };
  const mapa = () => Plataforma.modulos.mapa;

  /* ---------- menú lateral ---------- */
  const sinConexion = () => !!(Campo && Campo.sinServidor);
  function menu() {
    const r = ruta, enMapa = r.seccion === 'mapa', vm = enMapa ? (r.resto.split('/')[0] || '') : null;
    const enComandos = r.seccion === 'comandos', configurar = enComandos && ['configurar', 'resultado'].includes(r.resto.split('/')[0]);
    const c = mapa() && yo ? mapa().contadores() : { pendientes: 0, completar: 0 };
    const item = (href, icono, texto, activo, extra) => `<a class="item${activo ? ' activo' : ''}" href="${href}"${activo ? ' aria-current="page"' : ''}>${ico(icono)}<span>${texto}</span>${extra || ''}</a>`;
    const cuenta = (n, alerta) => n ? `<span class="cuenta-item${alerta ? ' alerta-c' : ''}">${num(n)}</span>` : '';
    const subMapa = [['', 'sedes', 'Sedes', ['', 'sede', 'vlan', 'buscar']], ['pendientes', 'pendientes', 'Pendientes', ['pendientes'], cuenta(c.pendientes, true)],
      ['completar', 'completar', 'Por completar', ['completar'], cuenta(c.completar)], ['switches', 'switches', 'Switches', ['switches', 'switch']],
      ['historial', 'historial', 'Historial', ['historial']], ['datos', 'archivos', 'Importar y exportar', ['datos']]];
    const pronto = (icono, texto) => `<span class="item pronto" title="Idea para más adelante">${ico(icono)}<span>${texto}</span></span>`;
    const hijos = lista => lista.map(([h, i, t, activo, extra]) => item(h, i, t, activo, extra)).join('');
    return `${item('#/', 'inicio', 'Inicio', r.seccion === '')}
      <div class="grupo">Redes</div>
      ${plegable('mapa', r, enMapa, '#/mapa', 'mapa', 'Mapa de red', hijos(subMapa.map(([h, i, t, vistas, extra]) => ['#/mapa' + (h ? '/' + h : ''), i, t, enMapa && vistas.includes(vm), extra])), cuenta(c.pendientes, true))}
      ${plegable('comandos', r, enComandos, '#/comandos', 'comandos', 'Comandos de switches', hijos([['#/comandos', 'guia', 'Guía de comandos', enComandos && !configurar], ['#/comandos/configurar', 'completar', 'Configurar un switch', enComandos && configurar]]))}
      ${item('#/herramientas/subredes', 'subredes', 'Calculadora de subredes', r.seccion === 'herramientas')}
      ${menuModulos(r, item)}
      ${Plataforma.esAdmin() ? `<div class="grupo">Próximamente</div>
      ${pronto('inventario', 'Inventario y custodia')}${pronto('incidentes', 'Bitácora de incidentes')}${pronto('respaldos', 'Respaldos de configuración')}` : ''}
      ${Plataforma.esJefe() && !sinConexion() ? `<div class="grupo">Área</div><a class="item${r.seccion === 'usuarios' ? ' activo' : ''}" href="#/usuarios" data-nav="usuarios" id="nav-usuarios">${ico('usuarios')}<span>Equipo</span></a>` : ''}
      <div class="grupo">Mi cuenta</div>
      ${item('#/ajustes', 'ajustes', 'Ajustes', r.seccion === 'ajustes')}
      ${Plataforma.esAdmin() && !sinConexion() ? `<a class="item${r.seccion === 'usuarios' ? ' activo' : ''}" href="#/usuarios" data-nav="usuarios" id="nav-usuarios">${ico('usuarios')}<span>Usuarios y seguridad</span></a>` : ''}`;
  }
  /* Opciones que se despliegan en el menú. Cada una (clave) se recuerda abierta o cerrada en este navegador; al entrar a su sección se abre sola.
     Si está cerrada y estás dentro de ella, el título se resalta y muestra el aviso (pendientes) para que no se pierda. */
  const plegadas = (() => { try { return new Set(JSON.parse(localStorage.getItem('menu-abierto') || '[]')); } catch (e) { return new Set(); } })();
  let seccionDelMenu = null;
  function guardarPlegadas() { try { localStorage.setItem('menu-abierto', JSON.stringify([...plegadas])); } catch (e) { /* sin almacenamiento: solo dura esta visita */ } }
  function plegable(clave, r, dentro, href, icono, texto, hijosHtml, resumen) {
    if (!hijosHtml) return `<a class="item${dentro ? ' activo' : ''}" href="${href}">${ico(icono)}<span>${texto}</span></a>`;
    const abierto = plegadas.has(clave);
    return `<div class="plegable${abierto ? ' abierto' : ''}" data-k="${esc(clave)}">
      <div class="fila-plegable"><a class="item${dentro ? ' actual' : ''}" href="${href}">${ico(icono)}<span>${texto}</span>${resumen ? resumen.replace('cuenta-item', 'cuenta-item resumen') : ''}</a>
        <button type="button" class="plegar" data-a="plegar" data-k="${esc(clave)}" aria-expanded="${abierto}" aria-controls="sub-${esc(clave)}" aria-label="${abierto ? 'Ocultar' : 'Mostrar'} las opciones de ${texto}" title="${abierto ? 'Ocultar' : 'Mostrar'} opciones">${ico('flecha')}</button></div>
      <div class="sub-items" id="sub-${esc(clave)}"${abierto ? '' : ' hidden'}>${hijosHtml}</div></div>`;
  }
  // Los módulos nuevos se añaden solos al menú, agrupados por el nombre de su grupo; quien no puede verlos no los ve.
  // Si el módulo declara menu.sub (función que recibe la ruta y devuelve [{ href, texto, icono, activo, extra }]), se despliega solo.
  function menuModulos(r, item) {
    const grupos = {};
    Object.values(Plataforma.modulos).filter(m => m.seccion && m.menu && m.vista && puedeVerMod(m)).forEach(m => { (grupos[m.menu.grupo || 'Más herramientas'] = grupos[m.menu.grupo || 'Más herramientas'] || []).push(m); });
    return Object.entries(grupos).map(([g, ms]) => `<div class="grupo">${esc(g)}</div>` + ms.map(m => moduloMenu(m, r, item)).join('')).join('');
  }
  function moduloMenu(m, r, item) {
    const dentro = r.seccion === m.seccion, texto = esc(m.menu.texto || m.nombre), icono = m.menu.icono || 'archivos';
    let subs = [];
    if (typeof m.menu.sub === 'function') { try { subs = m.menu.sub(r) || []; } catch (e) { console.error(e); } }
    if (!subs.length) return item('#/' + m.seccion, icono, texto, dentro);
    return plegable('mod-' + m.id, r, dentro, '#/' + m.seccion, icono, texto, subs.map(x => item(x.href, x.icono || 'archivos', esc(x.texto), !!x.activo, x.extra)).join(''));
  }
  function titulo() {
    const r = ruta;
    const ext = externo(r.seccion);
    if (ext) { const sub = ext.titulo && ext.titulo(r.resto); return '<b>' + esc(ext.nombre) + '</b>' + (sub ? ' <span>/ ' + esc(sub) + '</span>' : ''); }
    if (r.seccion === 'mapa') return '<b>Mapa de red</b>' + (mapa().titulo(r.resto) ? ' <span>/ ' + esc(mapa().titulo(r.resto)) + '</span>' : '');
    if (r.seccion === 'comandos') return '<b>Comandos de switches</b> <span>/ ' + (['configurar', 'resultado'].includes(r.resto.split('/')[0]) ? 'Configurar un switch' : 'Guía') + '</span>';
    return '<b>' + ({ '': 'Inicio', ajustes: 'Ajustes', usuarios: yo && yo.rol === 'lector' ? 'Equipo' : 'Usuarios y seguridad', herramientas: 'Calculadora de subredes' }[r.seccion] || 'Inicio') + '</b>';
  }
  // Repinta lo que rodea al contenido (menú, título y avisos). Los módulos lo llaman al cambiar datos.
  Plataforma.pintarMarco = function () {
    if (!yo) return;
    if (ruta.seccion !== seccionDelMenu) {          // al entrar a una sección, su menú se abre; después se respeta lo que elija la persona
      seccionDelMenu = ruta.seccion;
      const k = { mapa: 'mapa', comandos: 'comandos' }[ruta.seccion] || (externo(ruta.seccion) ? 'mod-' + externo(ruta.seccion).id : null);
      if (k && !plegadas.has(k)) { plegadas.add(k); guardarPlegadas(); }
    }
    $('#menu-lateral').innerHTML = menu();
    $('#titulo-barra').innerHTML = titulo();
    pintarAviso();
    revisarBarraH();
  };
  function pintarAviso() {
    if (sinConexion()) {
      const n = Sync.pendientes();
      $('#aviso').innerHTML = Campo.hayRed
        ? `<div class="banda"><span><b>Ya hay conexión con el servidor.</b> ${Campo.hayRed === 'otra' ? 'La sesión abierta en este navegador es de otra persona.' : ''} Inicia sesión para ${n ? 'enviar tus ' + n + (n === 1 ? ' cambio' : ' cambios') : 'actualizar tus datos'}.</span><button data-a="campo-ir-login">Iniciar sesión</button></div>`
        : `<div class="banda"><span><b>Modo campo</b> · sin conexión con el servidor. Trabajas con la copia cifrada de esta laptop${n ? ' (' + n + (n === 1 ? ' cambio' : ' cambios') + ' por enviar)' : ''}; se envía sola al volver a la red de la empresa.</span><button data-a="campo-probar">Probar la conexión</button></div>`;
      return;
    }
    if (Plataforma.enVistaPrevia()) {
      $('#aviso').innerHTML = `<div class="banda"><span><b>Vista previa como ${esc(ROLES[yo.rol])}</b> · así ve la plataforma esa cuenta.${yo.rol === 'tecnico' ? ' Ojo: lo que cambies <b>sí se guarda</b>, porque sigues siendo tú.' : ''}</span><button data-a="ver-como" data-rol="${esc(yo.rolReal)}">Volver a mi vista</button></div>`;
      return;
    }
    $('#aviso').innerHTML = info.demo ? '<div class="banda"><span><b>Modo demostración</b> · todos los datos son inventados y no se guarda nada real.</span></div>'
      : (yo && yo.rol === 'admin' && !yo.dosPasos ? '<div class="banda">Recomendado: activa la verificación en dos pasos en tu cuenta de desarrollador. <button data-a="2fa-activar">Activar ahora</button></div>' : '');
  }

  /* ---------- rutas ----------
     #/                      inicio de la plataforma
     #/mapa/...              Mapa de red (sus rutas viejas #/sede/..., #/vlan/... se redirigen)
     #/herramientas/subredes calculadora
     #/comandos[/configurar]  guía de comandos y generador de configuración de switches
     #/ajustes  #/usuarios   cuenta y administración */
  const RUTAS_MAPA_VIEJAS = ['sede', 'vlan', 'buscar', 'pendientes', 'switches', 'switch', 'historial', 'datos', 'revisar', 'cambios', 'captura', 'completar'];
  function leerRuta() {
    let h = (location.hash || '#/').replace(/^#\/?/, '');
    const primero = h.split('/')[0];
    if (RUTAS_MAPA_VIEJAS.includes(primero)) { h = 'mapa/' + h; history.replaceState(null, '', '#/' + h); }   // enlaces de la versión anterior
    const i = h.indexOf('/');
    ruta = i < 0 ? { seccion: h, resto: '' } : { seccion: h.slice(0, i), resto: h.slice(i + 1) };
  }
  Plataforma.ruta = () => ruta;
  const VISTAS = { '': vistaInicio, ajustes: vistaAjustes, usuarios: vistaUsuarios, herramientas: () => window.Subredes.vista(), comandos: () => window.Comandos.vista(ruta.resto) };
  function render(arriba) {
    if (!yo) return;
    leerRuta();
    if (sinConexion() && ruta.seccion === 'usuarios') { history.replaceState(null, '', '#/'); leerRuta(); }   // esa pantalla necesita el servidor
    document.body.classList.remove('menu-abierto');
    cerrarMenuCuenta();
    const ext = externo(ruta.seccion);
    if (ruta.seccion === 'mapa') mapa().render(ruta.resto, arriba);   // el módulo repinta también el marco
    else if (ext) {
      // Módulo nuevo: si su código falla, solo se ve el aviso en su pantalla; el menú y el resto de la plataforma siguen funcionando.
      try {
        $('#vista').innerHTML = puedeVerMod(ext) ? ext.vista(ruta.resto) : '<h1>Sin permiso</h1><p class="sub">Tu cuenta no puede ver esta sección. Si la necesitas, pídesela al administrador.</p>';
        if (puedeVerMod(ext) && ext.alMostrar) ext.alMostrar(ruta.resto);
      } catch (e) { console.error(e); $('#vista').innerHTML = '<h1>' + esc(ext.nombre) + '</h1><p class="sub">Ocurrió un error al mostrar esta pantalla. Prueba recargar la página; si sigue igual, avisa al administrador.</p>'; }
      if (arriba) window.scrollTo(0, 0);
      Plataforma.pintarMarco();
    } else {
      try { $('#vista').innerHTML = (VISTAS[ruta.seccion] || vistaInicio)(); }
      catch (e) { console.error(e); $('#vista').innerHTML = '<p>Ocurrió un error al mostrar esta pantalla. Prueba recargar la página.</p>'; }
      if (ruta.seccion === '') { if (Plataforma.esJefe()) cargarEquipoInicio(); }
      if (ruta.seccion === 'usuarios' && (Plataforma.esAdmin() || Plataforma.esJefe())) cargarUsuarios();
      if (ruta.seccion === 'ajustes') pintarCampoAjustes();
      if (ruta.seccion === 'herramientas') window.Subredes.alMostrar();
      if (ruta.seccion === 'comandos') window.Comandos.alMostrar(ruta.resto);
      if (arriba) window.scrollTo(0, 0);
      Plataforma.pintarMarco();
    }
    document.title = (ruta.seccion === 'mapa' ? 'Mapa de red · ' : ext ? ext.nombre + ' · ' : '') + info.nombre;
  }
  Plataforma.render = render;

  // Botón «Volver a …» que usan el Gestor de documentos y el Mapa de red: dice a dónde lleva.
  Plataforma.botonVolver = (nombre, accion) => `<button class="doc-volver" data-a="${accion}" title="Volver a ${esc(nombre)} (también Alt + ←)">
    <span class="doc-volver-flecha"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4.5-5.5 5.5 5.5 5.5"/></svg></span>
    <span>Volver a ${esc(nombre)}</span></button>`;

  // Si una carga falla, se dice por qué y se ofrece reintentar, en vez de dejar «Cargando…» para siempre.
  Plataforma.errorCarga = (el, error, reintentar) => {
    if (!el) return;
    const etiqueta = el.tagName === 'UL' ? 'li' : 'div';
    el.innerHTML = `<${etiqueta} class="vacio error-carga">
      No se pudo cargar: ${esc(error.message || 'error desconocido')}
      <button class="enlace">Reintentar</button>
    </${etiqueta}>`;
    el.querySelector('button').addEventListener('click', reintentar);
  };
  // Datos cambiados por otra persona: el inicio se repinta para mostrar las cifras nuevas; lo demás no se toca.
  Plataforma.alCambiarDatos = () => { if (ruta.seccion === '' && !$('#modal').open) render(); else Plataforma.pintarMarco(); };

  /* ---------- inicio ---------- */
  function saludo() {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  }
  function vistaInicio() {
    const nombre = (yo.nombre || '').split(/\s+/)[0];
    const hoy = new Date().toLocaleDateString('es-HN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const m = mapa().resumen(), ed = Plataforma.puedeEditar(), dev = Plataforma.esAdmin(), jefe = Plataforma.esJefe();
    const pct = m.total ? Math.round(m.enUso / m.total * 100) : 0;
    const barras = m.sedes.map(s => `<a href="#/mapa/sede/${esc(s.id)}"><span class="nom">${esc(s.nombre)}</span><span class="pista"><i style="width:${s.total ? Math.round(s.enUso / s.total * 100) : 0}%"></i></span><span class="n">${s.total ? Math.round(s.enUso / s.total * 100) : 0}%</span></a>`).join('');
    const tarjetaMapa = m.total ? `
      <div class="metricas">
        <a class="metrica" href="#/mapa"><b>${num(m.total)}</b><span>IPs registradas</span></a>
        <a class="metrica" href="#/mapa"><b>${pct}%</b><span>en uso (${num(m.enUso)})</span></a>
        <a class="metrica${m.pendientes ? ' aviso' : ''}" href="#/mapa/pendientes"><b>${num(m.pendientes)}</b><span>falta cambiar IP</span></a>
        <a class="metrica${m.completar ? ' peligro' : ''}" href="#/mapa/completar"><b>${num(m.completar)}</b><span>datos por completar</span></a>
      </div>
      <div class="barras-sede" aria-label="Ocupación por sede">${barras}</div>`
      : `<p>Aún no hay datos. ${ed ? 'Importa los Excel «Direccionamiento IP …» o crea la primera sede.' : 'Cuando el equipo cargue datos aparecerán aquí.'}</p>`;
    const cuenta = info.demo ? `<p>Estás en la <b>demostración</b>: todo lo que ves es inventado y puedes probar sin miedo.</p>`
      : yo.dosPasos ? `<p>Tu cuenta está protegida con contraseña y verificación en dos pasos. Si alguien más supiera tu contraseña, igual no podría entrar.</p>`
        : `<p>Activa la <b>verificación en dos pasos</b>: además de la contraseña, al entrar se pedirá un código de tu teléfono. Si alguien adivina tu contraseña, no podrá entrar.</p>`;
    return `<div class="saludo"><div><h1>${saludo()}, ${esc(nombre)}</h1><div class="sub" style="margin:0">Te damos la bienvenida al espacio de trabajo del área de ${esc(info.area)}.</div></div>
        <span class="fecha">${esc(hoy)}</span></div>
      <div class="terminal"><p>whoami → <b>${esc(yo.usuario)}</b> · ${esc(ROLES[yo.rol] || yo.rol)}${info.demo ? ' · demostración' : ''}</p></div>
      <div class="rejilla dos">
        <section class="tarj destacada">
          <div class="cab-t"><span class="ico">${ico('mapa')}</span><div><h3>Mapa de red</h3><small>direccionamiento IP · switches · puertos</small></div></div>
          ${tarjetaMapa}
          <div class="acciones-t"><a href="#/mapa"><button class="primario">Abrir el Mapa de red</button></a>${m.pendientes ? '<a href="#/mapa/pendientes"><button>Ver pendientes</button></a>' : ''}${m.completar ? '<a href="#/mapa/completar"><button>Completar datos</button></a>' : ''}</div>
        </section>
        <section class="tarj${yo.dosPasos || info.demo ? '' : ' destacada'}">
          <div class="cab-t"><span class="ico">${ico('candado')}</span><div><h3>Seguridad de tu cuenta</h3><small>${yo.dosPasos ? 'dos pasos activado' : 'solo contraseña'}</small></div>${yo.dosPasos || info.demo ? '' : '<span class="etiqueta importante">¡Importante!</span>'}</div>
          ${cuenta}
          <p>Tu sesión se cierra sola tras 2 horas sin usarla. Todo lo que haces queda anotado con tu nombre.</p>
          <div class="acciones-t">${yo.dosPasos || info.demo ? '' : '<button class="primario" data-a="2fa-activar">Activar dos pasos</button>'}<a href="#/ajustes"><button>Ir a Ajustes</button></a></div>
        </section>
      </div>
      <h2>Herramientas</h2>
      <div class="rejilla">
        <a class="tarj" href="#/herramientas/subredes" style="text-decoration:none">
          <div class="cab-t"><span class="ico">${ico('subredes')}</span><div><h3>Calculadora de subredes</h3><small>IP / máscara → red, rango y hosts</small></div></div>
          <p>Escribe una red como <span class="mono">10.20.17.0/24</span> y ve su rango, máscara y cuántos equipos caben. Te dice si ya está en el Mapa de red.</p></a>
        <a class="tarj" href="#/comandos" style="text-decoration:none">
          <div class="cab-t"><span class="ico">${ico('comandos')}</span><div><h3>Comandos de switches</h3><small>guía y generador de configuración</small></div></div>
          <p>Los comandos de los Catalyst 2950 y 2960 explicados y listos para copiar, y la configuración completa de un switch en bloques para pegar por la consola.</p></a>
        ${dev ? `<div class="tarj pronto"><div class="cab-t"><span class="ico">${ico('inventario')}</span><div><h3>Inventario y custodia</h3><small>idea para más adelante</small></div><span class="etiqueta">pronto</span></div>
          <p>Quién tiene cada equipo, su historial y el acta de entrega firmada, con un código QR por equipo.</p></div>
        <div class="tarj pronto"><div class="cab-t"><span class="ico">${ico('incidentes')}</span><div><h3>Bitácora de incidentes</h3><small>idea para más adelante</small></div><span class="etiqueta">pronto</span></div>
          <p>Registrar incidentes de seguridad y fallas de red: qué pasó, a quién afectó y cómo se resolvió.</p></div>
        <div class="tarj pronto"><div class="cab-t"><span class="ico">${ico('respaldos')}</span><div><h3>Respaldos de configuración</h3><small>idea para más adelante</small></div><span class="etiqueta">pronto</span></div>
          <p>Guardar la configuración de cada switch y ver qué cambió entre una versión y otra.</p></div>` : ''}
      </div>
      ${jefe || dev ? `<div class="rejilla dos" style="margin-top:16px">
        ${jefe ? `<section class="tarj"><div class="cab-t"><span class="ico">${ico('usuarios')}</span><div><h3>Equipo</h3><small>quién usa la plataforma y cuándo entró</small></div></div>
          <ul class="lista-simple" id="equipo-inicio"><li class="suave">Cargando…</li></ul>
          <div class="acciones-t"><a href="#/usuarios"><button>Ver el equipo</button></a></div></section>` : ''}
        ${dev ? `<section class="tarj"><div class="cab-t"><span class="ico">${ico('ajustes')}</span><div><h3>Novedades</h3><small class="mono">versión ${esc(info.version)}</small></div></div>
          <ul class="lista-simple">${NOVEDADES.map(n => `<li class="novedad"><span class="que">${esc(n)}</span></li>`).join('')}</ul></section>` : ''}
      </div>` : ''}`;
  }
  // Tarjeta «Equipo» del inicio del jefe: quién existe y cuándo entró por última vez.
  async function cargarEquipoInicio() {
    let r;
    try {
      r = await Api.llamar('GET', 'usuarios');
    } catch (e) {
      if (ruta.seccion === '') Plataforma.errorCarga($('#equipo-inicio'), e, cargarEquipoInicio);
      return;
    }
    const l = $('#equipo-inicio'); if (!l || ruta.seccion !== '') return;
    l.innerHTML = r.usuarios.filter(u => u.activo).map(u => `<li><span class="cuando">${u.ultimo_ingreso ? esc(haceCuanto(u.ultimo_ingreso)) : 'nunca'}</span><span class="que"><b>${esc(u.nombre)}</b> <span>· ${esc(ROLES[u.rol])}</span></span></li>`).join('') || '<li class="suave">Todavía no hay nadie más.</li>';
  }
  /* ---------- ajustes de la cuenta ---------- */
  function temaActual() { return document.documentElement.getAttribute('data-tema') || 'sistema'; }
  function vistaAjustes() {
    const t = temaActual();
    return `<h1>Ajustes</h1><p class="sub">Tu cuenta, tu contraseña y cómo se ve la plataforma.</p>
      <div class="ajustes">
        <section class="tarj"><h3>Mi cuenta</h3><p>Los datos con los que entras. Solo el desarrollador puede cambiar tu rol.</p>
          <div class="fila-dato"><span>Nombre</span><span>${esc(yo.nombre)}</span></div>
          <div class="fila-dato"><span>Usuario</span><span class="mono">${esc(yo.usuario)}</span></div>
          <div class="fila-dato"><span>Rol</span><span>${esc(ROLES[yo.rol])} <span class="suave">· ${esc(DESCRIPCION_ROL[yo.rol])}</span></span></div></section>
        <section class="tarj destacada"><h3>Actualizar contraseña</h3><p>Usa una contraseña larga: una frase de varias palabras es más segura y fácil de recordar que una corta con símbolos raros.</p>
          ${formClave(false, true)}</section>
        <section class="tarj"><h3>Verificación en dos pasos</h3>
          <p>${yo.dosPasos ? 'Activada: al entrar se pide tu contraseña y el código de 6 dígitos de tu teléfono.' : 'Desactivada: tu cuenta depende solo de la contraseña.'}</p>
          <div><button class="${yo.dosPasos ? 'peligro' : 'primario'}" data-a="${yo.dosPasos ? '2fa-desactivar' : '2fa-activar'}">${yo.dosPasos ? 'Desactivar dos pasos' : 'Activar dos pasos'}</button></div></section>
        <section class="tarj"><h3>Apariencia</h3><p>«Sistema» sigue lo que tenga elegido tu computadora.</p>
          <div class="chips">${[['sistema', 'Sistema'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].map(([k, n]) => `<button class="chip" data-a="tema-elegir" data-tema="${k}" aria-pressed="${k === t}">${n}</button>`).join('')}</div></section>
        <section class="tarj" id="campo-ajustes"><h3>Trabajar sin conexión (campo)</h3><div id="campo-cuerpo"><p class="suave">Cargando…</p></div></section>
        <section class="tarj"><h3>Sesión</h3><p>La sesión se cierra sola tras 2 horas sin usarla y, en todo caso, a las 12 horas. Si usas una computadora compartida, ciérrala al terminar.</p>
          <div><button class="peligro" data-a="salir">Cerrar sesión</button></div></section>
      </div>`;
  }
  function formClave(obligatorio, enLinea) {
    return `<form id="form-clave" data-obligatorio="${obligatorio ? 1 : 0}">
      <label>${obligatorio ? 'Código temporal que te dio el administrador' : 'Contraseña actual'}<input type="password" name="actual" autocomplete="current-password" required></label>
      <label style="margin-top:14px">Contraseña nueva (mínimo 12 caracteres, sin tu usuario)<input type="password" name="nueva" autocomplete="new-password" required minlength="12"></label>
      <label style="margin-top:14px">Repite la contraseña nueva<input type="password" name="repetir" autocomplete="new-password" required minlength="12"></label>
      <div class="error-form" id="error-form" role="alert"></div>
      ${obligatorio ? '<button class="primario">Guardar y entrar</button>' : enLinea ? '<div class="fila-botones" style="margin-bottom:0;justify-content:flex-end"><button class="primario" type="submit">Actualizar</button></div>' : '<div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Cambiar contraseña</button></div>'}</form>`;
  }
  function aplicarTema(t) {
    if (t === 'claro' || t === 'oscuro') document.documentElement.setAttribute('data-tema', t); else document.documentElement.removeAttribute('data-tema');
    try { if (t === 'claro' || t === 'oscuro') localStorage.setItem('tema', t); else localStorage.removeItem('tema'); } catch (e) { /* sin almacenamiento */ }
  }
  // Si cambias el tema en otra pestaña (o vuelves con «atrás»), esta lo toma al instante.
  function temaGuardado() {
    let t = null;
    try { t = localStorage.getItem('tema'); } catch (e) { /* sin almacenamiento */ }
    if (t === 'claro' || t === 'oscuro') document.documentElement.setAttribute('data-tema', t); else document.documentElement.removeAttribute('data-tema');
    if (yo && ruta.seccion === 'ajustes') render();
  }
  window.addEventListener('storage', e => { if (e.key === 'tema') temaGuardado(); });
  window.addEventListener('pageshow', e => { if (e.persisted) temaGuardado(); });
  const oscuroAhora = () => temaActual() === 'oscuro' || (temaActual() === 'sistema' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);

  /* ---------- usuarios y bitácora de seguridad (solo administrador) ---------- */
  function vistaUsuarios() {
    if (Plataforma.esJefe()) return `<h1>Equipo</h1><p class="sub">Las personas que usan la plataforma y cuándo entraron por última vez. Aquí solo se mira${yo.creaUsuarios ? '; además puedes crear usuarios normales (las cuentas de jefe o desarrollador las crea el desarrollador)' : ''}.</p>
      ${yo.creaUsuarios ? '<div class="herr"><button class="primario" data-a="nuevo-usuario">Añadir usuario</button></div>' : ''}
      <div class="tabla-caja" id="usuarios-tabla"><div class="vacio">Cargando…</div></div>`;
    if (!Plataforma.esAdmin()) return '<h1>Sin acceso</h1><p class="sub">Tu cuenta no puede ver esta pantalla. Si la necesitas, pídesela al desarrollador.</p>';
    return `<h1>Usuarios y seguridad</h1><p class="sub">Cada persona entra con su propio usuario. Tú creas la cuenta y le das un código temporal; al entrar, la persona elige su contraseña (tú nunca la sabrás).</p>
      <p class="suave" id="respaldo-estado"></p>
      <div class="herr"><button class="primario" data-a="nuevo-usuario">Añadir usuario</button></div>
      <div class="tabla-caja" id="usuarios-tabla"><div class="vacio">Cargando…</div></div>
      <h2>Bitácora de seguridad</h2><p class="suave">Accesos, intentos fallidos y cambios en cuentas. Lo que merece atención va marcado.</p><div class="tabla-caja" id="eventos-tabla"></div>
      <p class="ayuda" style="margin-top:16px"><b>Roles.</b> Desarrollador: todo, incluso usuarios, respaldos y bitácora. Jefe (master): ve todo y no cambia nada; si le activas «Puede crear usuarios», podrá crear solo usuarios normales. Usuario: añade y edita la información de sedes y switches.</p>`;
  }
  async function cargarUsuarios() {
    let r;
    try {
      r = await Api.llamar('GET', 'usuarios');
    } catch (e) {
      if (ruta.seccion === 'usuarios') Plataforma.errorCarga($('#usuarios-tabla'), e, cargarUsuarios);
      return;
    }
    if (ruta.seccion !== 'usuarios' || !$('#usuarios-tabla')) return;
    if (!Plataforma.esAdmin()) {   // el jefe solo mira: sin seguridad, sin botones de cambio
      $('#usuarios-tabla').innerHTML = `<table><thead><tr><th>Nombre</th><th>Usuario</th><th>Tipo de cuenta</th><th>Estado</th><th>Último ingreso</th></tr></thead><tbody>${r.usuarios.map(u => `<tr><td>${esc(u.nombre)}${u.id === yo.id ? ' <span class="rol">tú</span>' : ''}</td><td class="mono">${esc(u.usuario)}</td><td>${esc(ROLES[u.rol])}</td>
        <td>${u.activo ? (u.debe_cambiar ? '<span class="alerta">falta elegir contraseña</span>' : 'activo') : '<span class="suave">desactivado</span>'}</td><td class="suave">${esc(fechaCorta(u.ultimo_ingreso)) || 'nunca'}</td></tr>`).join('')}</tbody></table>`;
      return;
    }
    // El respaldo se intenta cada hora: si pasan más de 2 días sin uno, es que está fallando.
    const ultimo = r.ultimoRespaldo ? 'Último respaldo: ' + esc(fechaCorta(r.ultimoRespaldo * 1000)) : '';
    const horas = r.ultimoRespaldo ? (Date.now() / 1000 - r.ultimoRespaldo) / 3600 : Infinity;
    const queHacer = 'Revisa datos/servidor.log o haz uno con «python3 servidor.py respaldar».';
    $('#respaldo-estado').innerHTML = horas <= 48 ? ultimo
      : `<b class="texto-peligro">${ultimo ? ultimo + ' (hace más de 2 días)' : 'Todavía no hay ningún respaldo'}. ${queHacer}</b>`;
    $('#usuarios-tabla').innerHTML = `<table><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Estado</th><th>Dos pasos</th><th>Último ingreso</th><th>Crear usuarios</th><th></th></tr></thead><tbody>${r.usuarios.map(u => {
      const yoMismo = u.id === yo.id;
      return `<tr><td>${esc(u.nombre)}${yoMismo ? ' <span class="rol">tú</span>' : ''}</td><td class="mono">${esc(u.usuario)}</td>
        <td><select data-usr="${u.id}" aria-label="Rol de ${esc(u.nombre)}">${Object.entries(ROLES).map(([k, t]) => `<option value="${k}"${k === u.rol ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
        <td>${u.activo ? (u.debe_cambiar ? '<span class="alerta">falta elegir contraseña</span>' : 'activo') : '<span class="suave">desactivado</span>'}</td>
        <td>${u.totp_activo ? 'sí' : '<span class="suave">no</span>'}</td>
        <td class="suave">${esc(fechaCorta(u.ultimo_ingreso)) || 'nunca'}</td>
        <td>${u.rol === 'lector' ? `<label class="chk-lin" title="Si lo activas, este jefe podrá crear usuarios normales (nunca jefes ni desarrolladores)"><input type="checkbox" data-a="usr-crea" data-id="${u.id}"${u.crea_usuarios ? ' checked' : ''} aria-label="Puede crear usuarios: ${esc(u.nombre)}"> ${u.crea_usuarios ? 'sí' : 'no'}</label>` : '<span class="suave">—</span>'}</td>
        <td><div class="acciones-fila"><button class="enlace" data-a="usr-reiniciar" data-id="${u.id}" data-nombre="${esc(u.nombre)}">Reiniciar clave</button>
        ${u.totp_activo ? `<button class="enlace" data-a="usr-2fa" data-id="${u.id}" data-nombre="${esc(u.nombre)}">Quitar dos pasos</button>` : ''}
        ${yoMismo ? '' : `<button class="enlace" data-a="usr-estado" data-id="${u.id}" data-activar="${u.activo ? 0 : 1}">${u.activo ? 'Desactivar' : 'Activar'}</button>`}</div></td></tr>`;
    }).join('')}</tbody></table>`;
    $('#eventos-tabla').innerHTML = r.eventos.length ? `<table><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué pasó</th><th>Sobre</th><th>Detalle</th><th>Desde</th></tr></thead><tbody>${r.eventos.map(e => {
      const alerta = EVENTO_ALERTA.includes(e.accion);
      return `<tr${alerta ? ' class="aviso-fila"' : ''}><td class="suave">${esc(fechaCorta(e.t))}</td><td class="mono">${esc(e.actor)}</td><td>${alerta ? '<span class="alerta">' + esc(ETIQUETA_EVENTO[e.accion]) + '</span>' : esc(ETIQUETA_EVENTO[e.accion] || e.accion)}</td>
      <td class="mono">${esc(e.objetivo)}</td><td class="ancho suave">${esc(e.detalle)}</td><td class="mono suave">${esc(e.desde)}</td></tr>`;
    }).join('')}</tbody></table>` : '<div class="vacio">Sin eventos.</div>';
    revisarBarraH();
  }
  function modalCodigo(tit, nombre, codigo) {
    abrir(`<h2>${esc(tit)}</h2><p>Dale este código a <b>${esc(nombre)}</b>. Solo se muestra ahora; si se pierde, genera uno nuevo.</p>
      <div class="codigo">${esc(codigo)}</div><p class="suave">Al entrar con este código, la persona elegirá su propia contraseña.</p>
      <div class="pie-modal"><button class="primario" data-a="cerrar">Listo</button></div>`);
  }
  function modalNuevoUsuario() {
    abrir(`<h2>Añadir usuario</h2><form id="form-usuario"><div class="campos">
      <label>Nombre de la persona<input name="nombre" required placeholder="Carlos Mejía"></label>
      <label>Usuario para entrar<input name="usuario" required pattern="[A-Za-z0-9._\\-]{3,30}" placeholder="cmejia" autocapitalize="off"><div class="ayuda">3 a 30 letras o números, sin espacios.</div></label>
      <label class="todo">Tipo de cuenta<select name="rol">${Plataforma.esAdmin()
        ? `<option value="tecnico">${ROLES.tecnico}: ${DESCRIPCION_ROL.tecnico}</option><option value="lector">${ROLES.lector}: ${DESCRIPCION_ROL.lector}</option><option value="admin">${ROLES.admin}: ${DESCRIPCION_ROL.admin}</option>`
        : `<option value="tecnico">${ROLES.tecnico}: ${DESCRIPCION_ROL.tecnico}</option>`}</select></label>
      </div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Añadir</button></div></form>`);
  }

  /* ---------- verificación en dos pasos ---------- */
  const libQr = () => Api.cargarScript('lib/qrcode.js', () => window.qrcode);
  async function modal2faActivar() {
    try {
      const r = await Api.llamar('POST', '2fa/iniciar', {});
      let qr = '';
      try { const q = (await libQr())(0, 'M'); q.addData(r.uri); q.make(); qr = '<div class="qr">' + q.createSvgTag(5, 4) + '</div>'; } catch (e) { qr = ''; }
      abrir(`<h2>Activar verificación en dos pasos</h2>
        <ol class="pasos"><li>Instala una app de autenticación en tu teléfono (Microsoft Authenticator, Google Authenticator, FreeOTP…).</li>
        <li>Escanea este código QR${qr ? '' : ' (o escribe la clave de abajo)'}.</li><li>Escribe el código de 6 dígitos que muestra la app.</li></ol>
        ${qr}<p class="suave" style="text-align:center;margin:4px 0">Si no puedes escanear, escribe esta clave en la app:</p><div class="secreto">${esc(r.secreto.replace(/(.{4})/g, '$1 ').trim())}</div>
        <form id="form-2fa-activar"><label style="margin-top:14px">Código de 6 dígitos<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label>
        <div class="error-form" id="error-form" role="alert"></div>
        <div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Activar</button></div></form>`);
    } catch (e) { toast(e.message, true); }
  }
  function modal2faDesactivar() {
    abrir(`<h2>Desactivar verificación en dos pasos</h2><p class="suave">Tu cuenta quedará protegida solo por la contraseña.</p>
      <form id="form-2fa-desactivar"><label>Tu contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
      <label style="margin-top:14px">Código de 6 dígitos de la app<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label>
      <div class="error-form" id="error-form" role="alert"></div>
      <div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="peligro" type="submit">Desactivar</button></div></form>`);
  }

  /* ---------- menú de la cuenta (arriba a la derecha) ---------- */
  function iniciales(n) { return (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase(); }
  function pintarQuien() {
    document.body.dataset.rol = yo.rol;   // el diseño usa esto para esconder lo que solo ve el desarrollador
    $('#quien').innerHTML = `<span class="avatar">${esc(iniciales(yo.nombre))}</span><span class="nombre-q">${esc((yo.nombre || '').split(/\s+/)[0])}</span>`;
    $('#menu-cuenta').innerHTML = `<div class="cab"><b>${esc(yo.nombre)}</b><span>${esc(ROLES[yo.rol])} · <span class="mono">${esc(yo.usuario)}</span></span></div>
      <a href="#/ajustes">${ico('ajustes')}Ajustes</a>
      ${sinConexion() ? '' : `<button data-a="${yo.dosPasos ? 'ir-ajustes' : '2fa-activar'}">${ico('candado')}${yo.dosPasos ? 'Dos pasos activado' : 'Activar dos pasos'}</button>`}
      ${(yo.rolReal || yo.rol) === 'admin' ? `<div class="sec">Ver la plataforma como</div>${['tecnico', 'lector', 'admin'].map(k => `<button data-a="ver-como" data-rol="${k}"${k === yo.rol ? ' aria-current="true"' : ''}>${k === yo.rol ? '● ' : '○ '}${esc(k === 'admin' ? 'Yo (desarrollador)' : ROLES[k])}</button>`).join('')}` : ''}
      <button class="salir" data-a="salir">${ico('salir')}Cerrar sesión</button>`;
  }
  function cerrarMenuCuenta() { const m = $('#menu-cuenta'); if (m && !m.hidden) { m.hidden = true; $('#quien').setAttribute('aria-expanded', 'false'); } }

  /* ---------- pantallas de acceso ---------- */
  function mostrarMarco(visible) {
    document.body.classList.toggle('modo-acceso', !visible);
    ['#lateral', '#barra', '#pie-app'].forEach(s => { $(s).hidden = !visible; });
  }
  const logoAcceso = () => `<div class="logo-acceso">
    <svg class="logo-red grande" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M16 16 16 9.5M16 16 9.2 21.6M16 16 22.8 21.6"/><circle cx="16" cy="7" r="2.6"/><circle cx="7.2" cy="23.4" r="2.6"/><circle cx="24.8" cy="23.4" r="2.6"/><circle cx="16" cy="16" r="2.2" fill="currentColor" stroke="none"/></svg><b>${esc(info.nombre)}</b><small>${esc(info.area)}</small></div>`;
  function pantallaAcceso(html) {
    Object.values(Plataforma.modulos).forEach(m => m.detener && m.detener());
    mostrarMarco(false); $('#aviso').innerHTML = ''; cerrar();
    $('#vista').innerHTML = '<div class="acceso"><div class="tarjeta">' + logoAcceso() + html + '</div>' +
      `<div class="pie-version">Área de ${esc(info.area)}${info.version ? ' · versión ' + esc(info.version) : ''}</div></div>`;
    const p = $('#vista input:not([type=hidden])'); if (p) p.focus();
  }
  function pantallaLogin(mensaje) {
    pantallaAcceso(`<h1>Iniciar sesión</h1><p class="suave" style="margin:0">Entra con tu usuario y contraseña.</p>
      <form id="form-login"><label>Usuario<input name="usuario" autocomplete="username" autocapitalize="off" required></label>
      <label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
      <label id="campo-codigo" hidden>Código de tu app de autenticación<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>
      <div class="error-form" id="error-form" role="alert">${esc(mensaje || '')}</div><button class="primario">Entrar</button></form>
      <p class="pie">¿Primera vez? Tu administrador te da un usuario y un código temporal. Al entrar elegirás tu propia contraseña.</p>
      <p class="pie">Acceso solo para el personal autorizado. Los accesos quedan registrados.</p>
      ${info.demo ? `<div class="caja" style="margin:20px 0 0"><p style="margin-bottom:4px"><b>Demostración</b></p><p class="suave" style="margin:0 0 10px">Datos inventados. Entra con el rol que quieras enseñar:</p>
        <div class="herr" style="margin:0">${info.demo.cuentas.map(c => `<button type="button" data-a="demo-entrar" data-u="${esc(c.usuario)}" data-c="${esc(c.clave)}">${esc(ROLES[c.rol])}</button>`).join('')}</div></div>` : ''}`);
  }
  function pantallaConfigurar() {
    pantallaAcceso(`<h1>Primera configuración</h1><p class="suave" style="margin:0">Crea la cuenta del administrador. Hazlo desde la PC donde corre el servidor.</p>
      <form id="form-config"><label>Tu nombre<input name="nombre" required autocomplete="name"></label>
      <label>Usuario<input name="usuario" required pattern="[A-Za-z0-9._\\-]{3,30}" autocomplete="username" autocapitalize="off"></label>
      <label>Contraseña (mínimo 12 caracteres)<input type="password" name="clave" required minlength="12" autocomplete="new-password"></label>
      <label>Repite la contraseña<input type="password" name="repetir" required minlength="12" autocomplete="new-password"></label>
      <div class="error-form" id="error-form" role="alert"></div><button class="primario">Crear administrador</button></form>`);
  }
  function pantallaClave(obligatorio) {
    pantallaAcceso(`<h1>Elige tu contraseña</h1><p class="suave">${esc(yo.nombre)}, antes de seguir elige una contraseña que solo tú conozcas.</p>` + formClave(obligatorio));
  }
  function pantallaError(msg) {
    pantallaAcceso(`<h1>No se pudo cargar</h1><p>${esc(msg)}</p><button class="primario" data-a="recargar">Reintentar</button>`);
  }

  async function entrar() {
    sesionTerminada = false;
    if (yo.debeCambiar) return pantallaClave(true);
    try { for (const m of Object.values(Plataforma.modulos)) if (m.preparar) await m.preparar(yo); }
    catch (e) { return pantallaError(e.message); }
    cerrar();
    mostrarMarco(true);
    pintarQuien();
    render(true);
    avisosCampo();
  }
  async function salir() {
    if (sinConexion()) {   // sin servidor no hay sesión que cerrar: se bloquea la copia y se vuelve a pedir la contraseña
      await Campo.guardarYa(); const meta = Campo.meta || await Campo.leerMeta();
      cerrarCampo(); Object.values(Plataforma.modulos).forEach(m => m.detener && m.detener()); history.replaceState(null, '', '#/');
      return pantallaCampo(meta);
    }
    if (Campo && Campo.tieneLlave()) await Campo.guardarYa();
    try { await Api.llamar('POST', 'logout'); } catch (e) { /* de todos modos se sale */ }
    if (Campo) Campo.bloquear();
    yo = null; history.replaceState(null, '', '#/'); pantallaLogin();
  }

  /* ---------- formularios de la plataforma ---------- */
  Object.assign(Plataforma.formularios, {
    'form-login': async (form, f) => {
      try { const r = await Api.llamar('POST', 'login', { usuario: f.usuario, clave: f.clave, codigo: f.codigo || '' }); yo = r.usuario; await alEntrarCampo(f.clave); return entrar(); }
      catch (e) {
        if (e.datos && e.datos.requiere2fa) { const c = $('#campo-codigo'); c.hidden = false; c.querySelector('input').focus(); }
        throw e;
      }
    },
    'form-2fa-activar': async (form, f) => {
      await Api.llamar('POST', '2fa/activar', { codigo: f.codigo }); yo.dosPasos = true; cerrar(); pintarQuien(); render();
      toast('Verificación en dos pasos activada. Desde ahora te pedirá el código al entrar.');
    },
    'form-2fa-desactivar': async (form, f) => {
      await Api.llamar('POST', '2fa/desactivar', { clave: f.clave, codigo: f.codigo }); yo.dosPasos = false; cerrar(); pintarQuien(); render();
      toast('Verificación en dos pasos desactivada.');
    },
    'form-config': async (form, f) => {
      if (f.clave !== f.repetir) return errorForm(form, 'Las contraseñas no coinciden.');
      await Api.llamar('POST', 'configurar', { usuario: f.usuario, nombre: f.nombre, clave: f.clave });
      yo = await Api.llamar('GET', 'yo'); return entrar();
    },
    'form-clave': async (form, f) => {
      if (f.nueva !== f.repetir) return errorForm(form, 'Las contraseñas nuevas no coinciden.');
      await Api.llamar('POST', 'cambiar-clave', { actual: f.actual, nueva: f.nueva });
      if (Campo && Campo.tieneLlave()) await Campo.cambiarClave(f.nueva).catch(e => console.error(e));   // la copia de campo se cifra con la contraseña nueva
      if (form.dataset.obligatorio === '1') { yo.debeCambiar = false; return entrar(); }
      cerrar(); form.reset(); toast('Contraseña cambiada.');
    },
    'form-usuario': async (form, f) => {
      const r = await Api.llamar('POST', 'usuarios', { usuario: f.usuario, nombre: f.nombre, rol: f.rol });
      cargarUsuarios(); modalCodigo('Usuario creado', f.nombre, r.codigo);
    }
  });
  async function enviar(form) {
    const f = Object.fromEntries(new FormData(form));
    const h = Plataforma.formularios[form.id];
    if (!h) return;
    try { await h(form, f); } catch (e) { errorForm(form, e.message); }
  }
  Plataforma.enviar = enviar;

  /* ---------- acciones por clic ---------- */
  Object.assign(Plataforma.acciones, {
    cerrar,
    recargar: () => location.reload(),
    salir,
    'alternar-menu': () => {
      if (matchMedia('(max-width: 1080px)').matches) document.body.classList.toggle('menu-abierto');
      else document.body.classList.toggle('menu-oculto');
    },
    'cerrar-menu': () => document.body.classList.remove('menu-abierto'),
    atras: () => history.back(),
    adelante: () => history.forward(),
    plegar: el => {
      const k = el.dataset.k, caja = el.closest('.plegable'), abrir_ = !plegadas.has(k);
      if (abrir_) plegadas.add(k); else plegadas.delete(k);
      guardarPlegadas();
      caja.classList.toggle('abierto', abrir_);
      caja.querySelector('.sub-items').hidden = !abrir_;
      const texto = caja.querySelector('.item span').textContent;
      el.setAttribute('aria-expanded', String(abrir_));
      el.setAttribute('aria-label', (abrir_ ? 'Ocultar' : 'Mostrar') + ' las opciones de ' + texto);
      el.title = (abrir_ ? 'Ocultar' : 'Mostrar') + ' opciones';
    },
    'menu-usuario': () => {
      const m = $('#menu-cuenta'); m.hidden = !m.hidden;
      $('#quien').setAttribute('aria-expanded', String(!m.hidden));
    },
    'ir-ajustes': () => { location.hash = '#/ajustes'; },
    'cambiar-clave': () => abrir('<h2>Cambiar mi contraseña</h2>' + formClave(false)),
    tema: () => { aplicarTema(oscuroAhora() ? 'claro' : 'oscuro'); if (ruta.seccion === 'ajustes') render(); },
    'tema-elegir': el => { aplicarTema(el.dataset.tema); render(); },
    'pantalla-completa': () => {
      if (document.fullscreenElement) document.exitFullscreen && document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => toast('El navegador no permitió la pantalla completa.', true));
    },
    'nuevo-usuario': modalNuevoUsuario,
    'demo-entrar': el => {
      const f = $('#form-login'); f.querySelector('[name=usuario]').value = el.dataset.u; f.querySelector('[name=clave]').value = el.dataset.c;
      if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    },
    '2fa-activar': modal2faActivar,
    '2fa-desactivar': modal2faDesactivar,
    'usr-2fa': async el => {
      if (!confirm('¿Quitar la verificación en dos pasos de ' + el.dataset.nombre + '? Se cerrará su sesión y podrá volver a activarla.')) return;
      try { await Api.llamar('POST', 'usuarios/' + el.dataset.id, { accion: 'reiniciar-2fa' }); cargarUsuarios(); toast('Dos pasos quitados.'); }
      catch (e) { toast(e.message, true); }
    },
    'usr-reiniciar': async el => {
      if (!confirm('¿Generar una contraseña temporal nueva para ' + el.dataset.nombre + '? Se cerrará su sesión.')) return;
      try { const r = await Api.llamar('POST', 'usuarios/' + el.dataset.id, { accion: 'reiniciar' }); cargarUsuarios(); modalCodigo('Contraseña temporal nueva', el.dataset.nombre, r.codigo); }
      catch (e) { toast(e.message, true); }
    },
    'usr-crea': async el => {
      const activar = el.checked;
      try { await Api.llamar('POST', 'usuarios/' + el.dataset.id, { accion: 'crea-usuarios', valor: activar }); toast(activar ? 'Ahora ese jefe puede crear usuarios normales.' : 'Permiso de crear usuarios quitado.'); cargarUsuarios(); }
      catch (e) { el.checked = !activar; toast(e.message, true); }
    },
    // Solo el desarrollador: ve la plataforma como la verían las otras cuentas. Es solo la pantalla; el servidor sigue viéndote como desarrollador.
    'ver-como': el => {
      if (!yo) return;
      yo.rolReal = yo.rolReal || yo.rol;
      if (yo.rolReal !== 'admin' || !ROLES[el.dataset.rol]) return;
      yo.rol = el.dataset.rol; yo.creaUsuarios = yo.rol === 'lector';
      cerrarMenuCuenta(); pintarQuien();
      if (ruta.seccion === 'usuarios' && yo.rol === 'tecnico') location.hash = '#/';   // esa pantalla no existe para ese tipo de cuenta
      if (ruta.seccion === 'mapa' && !['', 'sede', 'vlan', 'buscar', 'pendientes', 'completar', 'switches', 'switch', 'historial', 'datos'].includes(ruta.resto.split('/')[0])) location.hash = '#/mapa';
      render(true);
    },
    'usr-estado': async el => {
      try { await Api.llamar('POST', 'usuarios/' + el.dataset.id, { accion: el.dataset.activar === '1' ? 'activar' : 'desactivar' }); cargarUsuarios(); }
      catch (e) { toast(e.message, true); }
    }
  });

  /* ---------- eventos ---------- */
  document.addEventListener('click', e => {
    document.querySelectorAll('details.mas[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('[data-a]')) d.open = false; });   // el menú «Más» se cierra solo
    if (!e.target.closest('.cuenta')) cerrarMenuCuenta();
    const el = e.target.closest('[data-a]');
    if (!el || !Plataforma.acciones[el.dataset.a]) return;
    e.preventDefault();
    try { const r = Plataforma.acciones[el.dataset.a](el); if (r && r.catch) r.catch(falloInesperado); } catch (err) { falloInesperado(err); }
  });
  document.addEventListener('submit', e => {
    if (!e.target.matches('form[id]')) return;
    e.preventDefault();
    if (Plataforma.formularios[e.target.id]) enviar(e.target);
    else Object.values(Plataforma.modulos).forEach(m => m.enviar && m.enviar(e.target));
  });
  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset && t.dataset.usr) {
      try { await Api.llamar('POST', 'usuarios/' + t.dataset.usr, { accion: 'rol', rol: t.value }); toast('Rol actualizado.'); }
      catch (err) { toast(err.message, true); cargarUsuarios(); }
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cerrarMenuCuenta(); document.body.classList.remove('menu-abierto'); }
    const a = document.activeElement;
    if (e.key === '/' && yo && !e.ctrlKey && !e.metaKey && !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) && !$('#modal').open) { e.preventDefault(); $('#buscador').focus(); }
  });
  /* Barra lateral flotante: si una tabla es más ancha que la pantalla y su final queda abajo, fuera de la vista,
     se muestra una barra pegada al borde inferior para moverla hacia el lado sin tener que bajar hasta el final.
     Se recalcula una vez por cuadro como mucho y solo lee posiciones: no estorba al desplazar. */
  const barraH = document.createElement('div');
  barraH.className = 'barra-h'; barraH.hidden = true; barraH.setAttribute('aria-hidden', 'true'); barraH.innerHTML = '<div></div>';
  document.body.appendChild(barraH);
  let tablaH = null, barraPedida = false;
  function revisarBarraH() {
    if (barraPedida) return;
    barraPedida = true;
    requestAnimationFrame(() => {
      barraPedida = false;
      const alto = window.innerHeight;
      tablaH = [...document.querySelectorAll('#vista .tabla-caja')].find(c => {
        if (c.scrollWidth <= c.clientWidth + 1) return false;
        const r = c.getBoundingClientRect();
        return r.top < alto - 60 && r.bottom > alto;
      }) || null;
      if (!tablaH) { barraH.hidden = true; return; }
      const r = tablaH.getBoundingClientRect();
      barraH.style.left = r.left + 'px'; barraH.style.width = r.width + 'px';
      barraH.firstChild.style.width = tablaH.scrollWidth + 'px';
      barraH.hidden = false;
      barraH.scrollLeft = tablaH.scrollLeft;
    });
  }
  Plataforma.revisarBarraH = revisarBarraH;
  window.addEventListener('scroll', revisarBarraH, { passive: true });
  window.addEventListener('resize', revisarBarraH, { passive: true });
  barraH.addEventListener('scroll', () => { if (tablaH && tablaH.scrollLeft !== barraH.scrollLeft) tablaH.scrollLeft = barraH.scrollLeft; }, { passive: true });
  document.addEventListener('scroll', e => { if (e.target === tablaH && barraH.scrollLeft !== tablaH.scrollLeft) barraH.scrollLeft = tablaH.scrollLeft; }, { capture: true, passive: true });

  let esperaBusqueda;
  $('#buscador').addEventListener('input', e => {
    clearTimeout(esperaBusqueda);
    esperaBusqueda = setTimeout(() => {
      const q = e.target.value.trim();
      const destino = q ? '#/mapa/buscar/' + encodeURIComponent(q) : '#/mapa';
      // seguir escribiendo cambia la búsqueda en el mismo paso: «atrás» no pasa por «swi», «swit»…
      if (q && /^#\/mapa\/buscar\//.test(location.hash)) location.replace(destino); else location.hash = destino;
    }, 250);
  });
  window.addEventListener('hashchange', () => { cerrar(); render(true); pintarFlechas(); });
  /* Regresar / avanzar de la barra: usan el mismo historial que el navegador. Se apagan cuando no hay a dónde ir (Firefox 147+, Chrome, Edge).
     shortcut: sin la API de navegación (navegadores viejos) quedan siempre encendidas y «Regresar» en la primera pantalla sale de la página. */
  function pintarFlechas() {
    const n = window.navigation;
    if (!n || !('canGoBack' in n)) return;
    document.querySelector('[data-a=atras]').disabled = !n.canGoBack;
    document.querySelector('[data-a=adelante]').disabled = !n.canGoForward;
  }
  if (window.navigation && window.navigation.addEventListener) window.navigation.addEventListener('currententrychange', pintarFlechas);
  pintarFlechas();   // al cambiar de pantalla (también con «atrás») no queda una ventana abierta encima
  window.addEventListener('error', ev => falloInesperado(ev.error || ev.message));
  window.addEventListener('unhandledrejection', ev => falloInesperado(ev.reason));
  Api.alExpirar = () => {
    if (sinConexion()) return redDisponible('login');   // volvió la red pero hay que iniciar sesión: sin sacarte de lo que haces
    if (sesionTerminada) return;
    sesionTerminada = true; yo = null; pantallaLogin('Tu sesión terminó. Entra de nuevo.');
  };

  /* ---------- modo campo: trabajar sin conexión y enviar al volver (la lógica está en campo.js) ---------- */
  let entradaCampo = null;     // qué pasó con la copia de esta laptop al iniciar sesión
  Plataforma.sinConexion = sinConexion;   // los módulos que necesitan el servidor (p. ej. Documentos) lo consultan para avisar en lugar de fallar
  function pintarInfo() {
    $('#nombre-plataforma').textContent = info.nombre;
    $('#pie-area').textContent = 'Área de ' + info.area + ' · © ' + new Date().getFullYear();
    $('#pie-version').textContent = 'versión ' + info.version; $('#version-lateral').textContent = 'v' + info.version;
    document.title = info.nombre;
  }
  async function alEntrarCampo(clave) {
    entradaCampo = null;
    if (!Campo || !Campo.soporta()) return;
    try { entradaCampo = (await Campo.alEntrar(clave, yo)).estado; } catch (e) { console.error(e); }
  }
  function avisosCampo() {
    if (entradaCampo === 'ajena') toast('Esta laptop guarda la copia de campo de ' + Campo.ajena.nombre + '. Mientras siga ahí no se puede preparar para otra persona.', true);
    else if (entradaCampo === 'clave-distinta') toast('La copia de campo de esta laptop no se abre con tu contraseña actual (¿la cambiaste en otro equipo?). Quítala en Ajustes y vuelve a prepararla.', true);
    entradaCampo = null;
  }
  function cerrarCampo() { Campo.bloquear(); Campo.sinServidor = false; Campo.hayRed = null; Sync.antesDeEnviar = null; Api.tiempoMax = 25000; yo = null; }
  function pantallaCampo(meta, mensaje) {
    pantallaAcceso(`<h1>Sin conexión</h1>
      <p class="suave" style="margin:0">No se puede llegar al servidor. Puedes seguir en el Mapa de red con la copia de esta laptop, que es de <b>${esc(meta.nombre)}</b> y se hizo ${esc(haceCuanto(meta.ultimaCopia || meta.preparada))}.</p>
      <form id="form-campo-abrir"><label>Contraseña de ${esc(meta.usuario)}<input type="password" name="clave" autocomplete="current-password" required></label>
      <div class="error-form" id="error-form" role="alert">${esc(mensaje || '')}</div><button class="primario">Abrir sin conexión</button></form>
      <p class="pie">La copia está cifrada: solo se abre con esa contraseña. Lo que cambies se enviará cuando vuelvas a la red de la empresa.</p>
      <p class="pie"><button type="button" data-a="recargar">Probar la conexión otra vez</button></p>`);
  }
  async function arrancarSinConexion(err) {
    const meta = Campo && Campo.soporta() ? await Campo.leerMeta() : null;
    if (!meta) return pantallaError('No hay conexión con el servidor. ' + err.message + ' Si vas a trabajar en campo, antes de salir prepara tu laptop en Ajustes → «Trabajar sin conexión».');
    info = Object.assign(info, meta.plataforma || {}); pintarInfo();
    if (await Campo.recuperarLlaveSesion()) { try { return await abrirCopia(null, meta); } catch (e) { /* se pide la contraseña */ } }
    pantallaCampo(meta);
  }
  async function abrirCopia(clave, meta) {
    try { const estado = await Campo.desbloquear(clave); return abrirCampo(estado, meta); }
    catch (e) {
      if (e.codigo === 'caducada') return pantallaAcceso(`<h1>Copia vencida</h1><p>${esc(e.message)}</p><button class="primario" data-a="recargar">Probar la conexión otra vez</button>`);
      throw e;
    }
  }
  function abrirCampo(estado, meta) {
    Campo.sinServidor = true; Campo.estadoInicial = estado; Campo.hayRed = null; Api.tiempoMax = 6000;
    yo = { usuario: meta.usuario, nombre: meta.nombre, rol: meta.rol, debeCambiar: false, dosPasos: false, creaUsuarios: false };
    Sync.antesDeEnviar = verificarIdentidad;
    return entrar();
  }
  // Avisa que ya hay red pero falta iniciar sesión (sin sacar a la persona de lo que está haciendo).
  function redDisponible(tipo) { if (!sinConexion()) return; Campo.hayRed = tipo; pintarAviso(); }
  // Antes de enviar lo hecho sin conexión: que la sesión abierta en este navegador sea de la misma persona que hizo los cambios.
  async function verificarIdentidad() {
    if (!sinConexion()) return;
    let u;
    try { u = await Api.llamar('GET', 'yo'); }
    catch (e) { if (e.codigo === 401) redDisponible('login'); throw e; }
    if (u.usuario !== Campo.meta.usuario) { redDisponible('otra'); const err = new Error('La sesión abierta es de otra persona.'); err.codigo = 'otra-persona'; throw err; }
    Campo.sinServidor = false; Campo.hayRed = null; Api.tiempoMax = 25000;
    Object.assign(yo, u); Plataforma.pintarMarco(); pintarQuien();
  }
  // Cuando lo hecho sin conexión ya llegó al servidor: se avisa, y si algo no se aceptó se muestra para no perderlo.
  Sync.observadores.push(ev => {
    if (ev !== 'estado' || Sync.estado !== 'ok' || !Campo || !Campo.porEnviar || Sync.pendientes()) return;
    const n = Campo.porEnviar; Campo.porEnviar = 0;
    const na = Campo.recogerNoAplicados();
    toast(n + (n === 1 ? ' cambio hecho' : ' cambios hechos') + ' sin conexión ' + (n === 1 ? 'se envió' : 'se enviaron') + (na.length ? ', pero ' + na.length + ' no se pudo aplicar (te lo mostramos para que lo revises).' : ' al servidor.'), na.length > 0);
    if (na.length) modalNoAplicados();
  });
  const nombreRegistro = (col, r) => ({ ips: 'IP ' + (r.ip || ''), vlans: 'VLAN ' + (r.numero || ''), switches: 'Switch ' + (r.nombre || ''), sedes: 'Sede ' + (r.nombre || '') }[col] || col);
  function modalNoAplicados() {
    const l = Campo.noAplicados;
    abrir(`<h2>Cambios que no se pudieron aplicar</h2>
      <p>Esto pasó al enviar lo que hiciste sin conexión: otra persona cambió lo mismo antes que tú (o el servidor no lo aceptó). Se conservó <b>tu versión</b> para que la revises y, si hace falta, la repitas.</p>
      <div class="tabla-caja"><table><thead><tr><th>Registro</th><th>Qué pasó</th></tr></thead><tbody>${l.map(x => `<tr><td>${esc(nombreRegistro(x.col, x.mio))}</td><td>${esc(x.motivo)}</td></tr>`).join('')}</tbody></table></div>
      <div class="pie-modal"><button data-a="campo-bajar-noaplicados">Descargar mis versiones</button><button data-a="campo-descartar-noaplicados">Ya lo revisé</button><button class="primario" data-a="cerrar">Cerrar</button></div>`);
  }
  async function pintarCampoAjustes() {
    const caja = $('#campo-cuerpo'); if (!caja) return;
    let h;
    if (!Campo || !Campo.soporta()) h = '<p>Este navegador no puede guardar la copia cifrada. Abre la plataforma con la dirección segura (<span class="mono">https://…</span>) que te dio el desarrollador, en un navegador actual.</p>';
    else {
      const meta = await Campo.leerMeta();
      if (!$('#campo-cuerpo')) return;
      const intro = '<p>Para trabajar en el Mapa de red donde no hay conexión con el servidor (por ejemplo, en campo), esta laptop guarda una <b>copia cifrada</b> con tu contraseña. Lo que cambies se guarda ahí y se envía solo cuando vuelvas a la red de la empresa.</p>';
      if (sinConexion()) h = intro + '<p>Ahora mismo trabajas sin conexión. Cuando vuelva la red, inicia sesión para enviar tus cambios.</p>';
      else if (!meta) h = intro + '<p class="suave">Esta laptop todavía no está preparada. Hazlo aquí, en la red de la empresa, antes de salir.</p><div><button class="primario" data-a="campo-preparar">Preparar esta laptop</button></div>';
      else if (meta.usuario !== yo.usuario) h = `<p>Esta laptop guarda la copia de campo de <b>${esc(meta.nombre)}</b> (<span class="mono">${esc(meta.usuario)}</span>). Esa persona debe iniciar sesión aquí para enviar sus cambios. Si ya no hace falta, puedes quitarla.</p><div><button class="peligro" data-a="campo-quitar">Quitar la copia de este equipo</button></div>`;
      else {
        const n = Sync.pendientes(), abierta = Campo.tieneLlave();
        h = `${intro}<div class="fila-dato"><span>Preparada para</span><span>${esc(meta.nombre)}</span></div>
          <div class="fila-dato"><span>Última copia</span><span>${meta.ultimaCopia ? esc(haceCuanto(meta.ultimaCopia)) : 'todavía no'}</span></div>
          <div class="fila-dato"><span>Cambios por enviar</span><span>${num(n)}</span></div>
          <div class="fila-dato"><span>Estado</span><span>${abierta ? 'abierta: se mantiene al día sola' : '<span class="falta">bloqueada</span> · escribe tu contraseña para mantenerla al día'}</span></div>
          <p class="suave">Si pasan más de ${Campo.DIAS_MAXIMOS} días sin conectarte a la empresa, la copia se bloquea hasta que lo hagas. Si pierdes la laptop, avisa al desarrollador y cambia tu contraseña.</p>
          <div class="fila-botones" style="margin-bottom:0">${abierta ? '<button data-a="campo-actualizar">Actualizar la copia ahora</button>' : '<button class="primario" data-a="campo-preparar">Desbloquear</button>'}<button class="peligro" data-a="campo-quitar">Quitar la copia de este equipo</button></div>`;
      }
      if (Campo.noAplicados.length) h += `<p style="margin-top:14px"><span class="falta">Hay ${Campo.noAplicados.length} cambio(s) que no se pudieron aplicar.</span> <button class="enlace" data-a="campo-ver-noaplicados">Revisarlos</button></p>`;
    }
    caja.innerHTML = h;
  }
  Object.assign(Plataforma.acciones, {
    'campo-preparar': () => abrir(`<h2>Preparar esta laptop para campo</h2>
      <p>Escribe tu contraseña. Se comprueba con el servidor y con ella se cifra la copia que se guardará en esta laptop: sin ella, nadie puede abrirla.</p>
      <form id="form-campo-preparar"><label>Tu contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
      <div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Continuar</button></div></form>`),
    'campo-quitar': async () => {
      const n = Sync.pendientes();
      if (!confirm('¿Quitar la copia de campo de esta laptop?' + (n ? ' Tiene ' + n + ' cambio(s) sin enviar y se perderían.' : ''))) return;
      await Campo.quitar(); toast('Copia de campo quitada de esta laptop.'); pintarCampoAjustes();
    },
    'campo-actualizar': async () => { await Sync.sondear().catch(() => {}); await Campo.guardarYa(); toast('Copia actualizada.'); pintarCampoAjustes(); },
    'campo-ver-noaplicados': modalNoAplicados,
    'campo-descartar-noaplicados': () => { Campo.descartarNoAplicados(); cerrar(); pintarCampoAjustes(); },
    'campo-bajar-noaplicados': () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(Campo.noAplicados, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'cambios-no-aplicados.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
    'campo-probar': async () => {
      try { await Api.llamar('GET', 'estado', null, 4000); } catch (e) { return toast('Todavía no hay conexión con el servidor.', true); }
      try { await verificarIdentidad(); toast('Hay conexión. Enviando tus cambios…'); await Sync.guardar().catch(() => {}); if (!Sync.pendientes()) Sync.sondear(); }
      catch (e) { /* si falta iniciar sesión, el aviso de arriba ya lo dice */ }
    },
    'campo-ir-login': async () => {
      await Campo.guardarYa();
      try { await Api.llamar('POST', 'logout'); } catch (e) { /* puede no haber sesión */ }
      cerrarCampo(); Object.values(Plataforma.modulos).forEach(m => m.detener && m.detener()); history.replaceState(null, '', '#/');
      pantallaLogin('Inicia sesión para enviar tus cambios.');
    }
  });
  Object.assign(Plataforma.formularios, {
    'form-campo-abrir': async (form, f) => {
      const meta = await Campo.leerMeta();
      try { await abrirCopia(f.clave, meta); }
      catch (e) { errorForm(form, e.codigo === 'clave' ? 'Esa contraseña no abre la copia de esta laptop.' : e.message); }
    },
    'form-campo-preparar': async (form, f) => {
      const meta = await Campo.leerMeta(), desbloqueo = !!meta;
      if (meta && meta.usuario !== yo.usuario) return errorForm(form, 'Esta laptop guarda la copia de otra persona.');
      await Api.llamar('POST', 'verificar-clave', { clave: f.clave, motivo: desbloqueo ? 'abrir' : 'preparar' });
      if (desbloqueo) {
        const r = await Campo.alEntrar(f.clave, yo);
        if (r.estado === 'clave-distinta') return errorForm(form, 'Esa contraseña no abre la copia de esta laptop. Quítala y prepárala de nuevo.');
        if (Campo.pendiente) { Campo.bloquear(); return errorForm(form, 'Esta copia tiene cambios sin enviar. Cierra sesión y vuelve a entrar para enviarlos.'); }
      } else await Campo.preparar(yo, f.clave, { nombre: info.nombre, area: info.area, version: info.version });
      cerrar(); toast(desbloqueo ? 'Copia desbloqueada.' : 'Listo: esta laptop está preparada para trabajar sin conexión.'); pintarCampoAjustes();
    }
  });

  /* ---------- arranque ---------- */
  Plataforma.iniciar = async function () {
    if (location.protocol === 'file:') {
      return pantallaAcceso(`<h1>Abre la página desde el servidor</h1><p>Esta versión necesita el servidor para guardar datos y controlar quién entra.</p>
        <p class="suave">En la carpeta del proyecto ejecuta <span class="mono">python3 servidor.py</span> y abre <span class="mono">http://localhost:8080</span>.</p>`);
    }
    try {
      const copia = Campo && Campo.soporta() ? await Campo.leerMeta() : null;       // si esta laptop tiene copia de campo, no se espera mucho al servidor
      const est = await Api.llamar('GET', 'estado', null, copia ? 5000 : undefined);
      info = Object.assign(info, { version: est.version || '', demo: est.demo || null }, est.plataforma || {});
      pintarInfo();
      if (!est.configurado) return pantallaConfigurar();
    } catch (e) { return e.codigo === 0 ? arrancarSinConexion(e) : pantallaError('No hay conexión con el servidor. ' + e.message); }
    try { yo = await Api.llamar('GET', 'yo'); } catch (e) { return pantallaLogin(); }
    if (Campo && Campo.soporta()) { await Campo.recuperarLlaveSesion(); Campo.meta = await Campo.leerMeta(); }   // misma pestaña: la copia sigue abierta
    entrar();
  };

  window.Plataforma = Plataforma;
})();
