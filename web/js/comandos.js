/* comandos.js — módulo «Comandos de switches» de la plataforma.
   · Guía: los comandos más usados de los Catalyst 2950 y 2960, explicados y listos para copiar.
   · Configurar un switch: arma la configuración completa (también desde los datos del Mapa de red) en bloques para pegar por la consola.
   Todo se calcula en el navegador: las contraseñas que se escriben nunca se envían al servidor ni se guardan, y se borran al cerrar la sesión. */
(function () {
  'use strict';
  const Plat = window.Plataforma, D = window.RedDB, G = window.ComandosGen, DATOS = window.ComandosDatos;
  const { esc, $ } = Plat;
  const buscable = s => D.quitarTildes(String(s == null ? '' : s)).toLowerCase();
  const CORTO = { lista: 'Lista de entrega', consola: 'Consola', modos: 'Modos y atajos', basico: 'Básico', gestion: 'IP y SSH', vlans: 'VLAN', puertos: 'Puertos', seguridad: 'Seguridad',
    revisar: 'Revisar', problemas: 'Problemas', monitoreo: 'Monitoreo', reiniciar: 'Reiniciar', respaldo: 'Respaldo', fuentes: 'Fuentes' };

  let est = G.estadoInicial();                       // lo que se está escribiendo en «Configurar» (solo en memoria)
  const ui = { q: '', sec: '', pestana: 'datos', ver: false, chk: new Set(), mapaSede: '' };
  let resultado = null, esperaRefresco = 0;

  const mapa = () => Plat.modulos.mapa;
  /* texto con lo que va entre < > resaltado: es lo que hay que cambiar por el dato real */
  const resaltar = t => esc(t).replace(/&lt;([^&]*?)&gt;/g, '<span class="ph">&lt;$1&gt;</span>');
  const iconoCopiar = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/></svg>';
  const btnCopiar = (attrs, etiqueta) => `<button type="button" class="btn-copiar" data-a="copiar" ${attrs} title="Copiar al portapapeles">${iconoCopiar}<span>${etiqueta || 'Copiar'}</span></button>`;

  /* ================= GUÍA ================= */
  const indice = new Map();                           // id del bloque → texto en el que se busca
  DATOS.SECCIONES.forEach(s => s.bloques.forEach(b => {
    const partes = [s.titulo, s.resumen, b.titulo, b.nota, ...(b.lineas || []), ...(b.pasos || []), ...(b.checklist || []),
      ...(b.enlaces || []).map(l => l.texto), ...(b.items || []).flatMap(i => [i.cmd, i.que]), ...(b.tabla ? [...b.tabla.cabeceras, ...b.tabla.filas.flat()] : []), ...(b.avisos || []).map(a => a.texto)];
    indice.set(b.id, buscable(partes.join(' ')));
  }));

  function bloqueHtml(b) {
    const modo = b.modo && DATOS.MODOS[b.modo];
    let h = `<div class="cmd-bloque" id="b-${esc(b.id)}"><div class="cmd-cab"><h3>${esc(b.titulo)}</h3>${modo ? `<span class="modo" title="${esc(modo.nombre)}">${esc(modo.prompt)}</span>` : ''}${b.lineas ? btnCopiar('') : ''}</div>`;
    if (b.nota) h += `<p class="cmd-nota">${esc(b.nota)}</p>`;
    if (b.lineas) h += `<pre class="cmd">${b.lineas.map(resaltar).join('\n')}</pre>`;
    if (b.items) h += `<div class="cmd-items">${b.items.map(i => `<div class="cmd-item"><code>${resaltar(i.cmd)}</code><span>${esc(i.que)}</span>${btnCopiar(`data-texto="${esc(i.cmd)}"`, '')}</div>`).join('')}</div>`;
    if (b.tabla) h += `<div class="tabla-caja"><table><thead><tr>${b.tabla.cabeceras.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${b.tabla.filas.map(f =>
      `<tr>${f.map((c, i) => `<td class="ancho${i === 0 ? ' mono' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (b.enlaces) h += `<ul class="cmd-enlaces">${b.enlaces.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.texto)} ↗</a></li>`).join('')}</ul>`;
    if (b.pasos) h += `<ol class="pasos cmd-pasos">${b.pasos.map(p => `<li>${esc(p)}</li>`).join('')}</ol>`;
    if (b.checklist) h += `<ul class="cmd-chk">${b.checklist.map((t, i) => `<li><label><input type="checkbox" data-chk="${i}"${ui.chk.has(i) ? ' checked' : ''}><span>${esc(t)}</span></label></li>`).join('')}</ul>`;
    (b.avisos || []).forEach(a => { h += `<div class="aviso-cmd ${a.nivel === 'peligro' ? 'peligro-cmd' : ''}"><b>${a.nivel === 'peligro' ? 'Cuidado:' : 'Ojo:'}</b> ${esc(a.texto)}</div>`; });
    return h + '</div>';
  }
  function listaGuia() {
    const toks = buscable(ui.q).split(/\s+/).filter(Boolean);
    let n = 0;
    const html = DATOS.SECCIONES.filter(s => !ui.sec || s.id === ui.sec).map(s => {
      const bs = s.bloques.filter(b => toks.every(t => indice.get(b.id).includes(t)));
      if (!bs.length) return '';
      n += bs.length;
      return `<section class="cmd-sec"><h2>${esc(s.titulo)}</h2><p class="suave cmd-resumen">${esc(s.resumen)}</p>${bs.map(bloqueHtml).join('')}</section>`;
    }).join('');
    return (html || '<div class="vacio">No hay comandos que coincidan. Prueba con otra palabra (por ejemplo «vlan», «puerto» o «contraseña»).</div>') +
      `<span hidden id="cmd-n" data-n="${n}"></span>`;
  }
  function vistaGuia() {
    return `<h1>Comandos de switches</h1>
      <p class="sub">Guía de los Catalyst <b>2950</b> y <b>2960</b> (sistema IOS 12.x), los que se configuran en físico por el cable de consola. Cada bloque se copia con un clic y se pega en PuTTY o Tabby. Lo que va entre <span class="mono ph">&lt; &gt;</span> se cambia por el dato real.</p>
      <div class="herr"><input type="search" id="cmd-buscar" data-cq placeholder="Buscar un comando o una palabra…" value="${esc(ui.q)}" aria-label="Buscar en la guía" autocomplete="off">
        <a href="#/comandos/configurar"><button class="primario" type="button">Configurar un switch</button></a></div>
      <div class="chips cmd-chips" id="cmd-chips">${chipsGuia()}</div>
      <div id="cmd-lista">${listaGuia()}</div>`;
  }
  const chipsGuia = () => `<button class="chip" data-a="cmd-seccion" data-s="" aria-pressed="${!ui.sec}">Todo</button>` +
    DATOS.SECCIONES.map(s => `<button class="chip" data-a="cmd-seccion" data-s="${s.id}" aria-pressed="${ui.sec === s.id}">${esc(CORTO[s.id] || s.titulo)}</button>`).join('');

  /* ================= CONFIGURAR UN SWITCH ================= */
  const campo = (rot, clave, tipo, extra) => `<label>${rot}<input type="${tipo || 'text'}" data-g="${clave}" value="${esc(est[clave])}" autocomplete="${tipo === 'password' ? 'new-password' : 'off'}" spellcheck="false" ${extra || ''}></label>`;
  const marca = (rot, clave) => `<label class="chk-lin"><input type="checkbox" data-g="${clave}"${est[clave] ? ' checked' : ''}><span>${rot}</span></label>`;

  function filasHtml(clave, filas, cols, nombre) {
    return `<div class="gen-filas">${filas.map((f, i) => `<div class="gen-fila" data-fila="${clave}.${i}">
      ${cols.map(([k, rot, ph, ancho]) => `<label style="flex:${ancho || 1} 1 ${ancho ? 110 : 150}px">${rot}<input data-g="${clave}" data-i="${i}" data-k="${k}" value="${esc(f[k])}" placeholder="${esc(ph || '')}" autocomplete="off" spellcheck="false"></label>`).join('')}
      <button type="button" class="enlace peligro" data-a="gen-fila-menos" data-g="${clave}" data-i="${i}" aria-label="Quitar ${nombre} ${i + 1}">Quitar</button></div>`).join('')}</div>
      <button type="button" class="enlace" data-a="gen-fila-mas" data-g="${clave}">+ Añadir ${nombre}</button>`;
  }
  function cardMapa() {
    const sedes = mapa() ? mapa().switchesPorSede() : [];
    const sede = sedes.find(s => s.id === ui.mapaSede) || (est.mapaOrigen && sedes.find(s => s.switches.some(w => w.id === est.mapaOrigen.id))) || null;
    const o = est.mapaOrigen;
    return `<section class="tarj"><div class="cab-t"><span class="ico">${Plat.ico('mapa')}</span><div><h3>Partir del Mapa de red <span class="suave" style="font-weight:400">(opcional)</span></h3><small>puertos, VLAN y descripciones ya anotados</small></div></div>
      ${sedes.length ? `<p>Elige un switch del Mapa y se llenan solos sus VLAN y cada puerto con su descripción. Después solo completas lo que falta.</p>
      <div class="campos"><label>Sede<select data-gm="sede"><option value="">Elige la sede…</option>${sedes.map(s => `<option value="${esc(s.id)}"${sede && sede.id === s.id ? ' selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
        <label>Switch<select data-gm="switch"${sede ? '' : ' disabled'}><option value="">Elige el switch…</option>${sede ? sede.switches.map(w => `<option value="${esc(w.id)}"${o && o.id === w.id ? ' selected' : ''}>${esc(w.nombre)}${w.crt ? ' · ' + esc(w.crt) : ''} (${w.ips} IPs)</option>`).join('') : ''}</select></label></div>`
        : '<p class="suave">Todavía no hay switches en el Mapa de red. Puedes llenar todo a mano más abajo.</p>'}
      ${o ? `<div class="gen-mapa"><b>${o.total} puertos</b> de «${esc(o.nombre)}» (${esc(o.sede)}) y ${est.vlansMapa.length} VLAN cargados.${o.avisos.length ? `<ul class="lista-av">${o.avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
        <button type="button" class="enlace peligro" data-a="gen-quitar-mapa">Quitar los datos del Mapa</button></div>` : ''}</section>`;
  }
  function panelDatos() {
    return `${cardMapa()}
      <section class="tarj"><h3>Switch</h3><div class="campos">
        <label>Modelo<select data-g="familia"><option value="2960"${est.familia === '2960' ? ' selected' : ''}>Catalyst 2960</option><option value="2950"${est.familia === '2950' ? ' selected' : ''}>Catalyst 2950 (más viejo)</option></select></label>
        ${campo('Nombre del switch', 'hostname', 'text', 'placeholder="SW-01"')}
        ${campo('Dominio (para SSH)', 'dominio', 'text', 'placeholder="empresa.local"')}
        ${campo('Servidor de hora (opcional)', 'ntp', 'text', 'placeholder="10.20.100.1"')}
        <label class="todo">Aviso al entrar (opcional)<input data-g="banner" value="${esc(est.banner)}" placeholder="Acceso restringido. Solo personal autorizado." autocomplete="off"></label></div>
        <div class="gen-checks">${marca('Hora de Honduras (UTC-6, sin cambio de hora)', 'zona')}</div></section>
      <section class="tarj"><h3>Contraseñas y acceso</h3>
        <p>Las contraseñas se quedan solo en esta pantalla: no se envían ni se guardan, y se borran al cerrar sesión.</p>
        <div class="campos">${campo('Contraseña de administrador (enable secret)', 'secreto', 'password')}
          ${campo('Usuario', 'usuario', 'text')}${campo('Contraseña del usuario', 'claveUsuario', 'password')}</div>
        <div class="gen-checks">${marca('Entrar por SSH (recomendado)', 'ssh')}${marca('Permitir también Telnet', 'telnet')}${marca('Pedir usuario y contraseña en la consola', 'consolaLogin')}</div></section>
      <section class="tarj"><h3>IP de gestión</h3><p>La IP con la que se administrará el switch desde la red. Déjala vacía si solo lo vas a configurar por el cable.</p>
        <div class="campos">${campo('VLAN de gestión', 'gestVlan', 'text', 'inputmode="numeric" placeholder="1"')}${campo('IP del switch', 'gestIp', 'text', 'placeholder="10.20.100.5"')}
          ${campo('Máscara', 'gestMascara', 'text', 'placeholder="255.255.255.0"')}
          <label>Gateway<span class="gen-en-linea"><input data-g="gestGateway" value="${esc(est.gestGateway)}" placeholder="10.20.100.1" autocomplete="off" spellcheck="false"><button type="button" data-a="gen-gateway-uno" title="Poner la primera IP de la red (.1)">Usar .1</button></span></label></div></section>
      <section class="tarj"><h3>VLANs</h3><p>Una por línea: el número y el nombre.${est.vlansMapa.length ? ' Ya se incluyen las del Mapa: ' + est.vlansMapa.map(v => v.id).join(', ') + '.' : ''}</p>
        <label>Lista de VLANs<textarea data-g="vlansTexto" rows="4" placeholder="117 Tesoreria&#10;118 Telefonia" spellcheck="false">${esc(est.vlansTexto)}</textarea></label></section>
      <section class="tarj"><h3>Puertos de acceso</h3><p>Donde se conectan PCs, teléfonos e impresoras. Escribe el rango con Fa o Gi: <span class="mono">Fa0/1 - 20</span>, <span class="mono">Gi0/1</span>. Con teléfono y PC en el mismo puerto, pon también la VLAN de voz.</p>
        ${filasHtml('acceso', est.acceso, [['rango', 'Puertos', 'Fa0/1 - 20', 1.3], ['vlan', 'VLAN', '117', .6], ['voz', 'VLAN de voz', '118', .7], ['desc', 'Descripción', 'Oficina Tesoreria', 1.4]], 'puertos')}
        <div class="gen-checks">${marca('Portfast (el puerto sube al instante)', 'portfast')}${marca('BPDU guard (se apaga si conectan otro switch)', 'bpduguard')}${marca('Limitar equipos por puerto (port-security)', 'portSecurity')}
          <label class="gen-max"${est.portSecurity ? '' : ' hidden'}>Máximo de equipos<input data-g="maxMac" value="${esc(est.maxMac)}" inputmode="numeric"></label></div></section>
      <section class="tarj"><h3>Troncales</h3><p>Los puertos que unen este switch con otro switch.</p>
        ${filasHtml('trunks', est.trunks, [['rango', 'Puerto', 'Gi0/1', 1], ['permitidas', 'VLAN permitidas', '117,118', 1.2], ['nativa', 'VLAN nativa', '999', .7], ['desc', 'Descripción', 'hacia SW-02', 1.2]], 'troncal')}</section>
      <section class="tarj"><h3>Puertos sin uso</h3><p>Se apagan y quedan en una VLAN que nadie usa, para que no conecten equipos sin permiso.</p>
        <div class="campos">${campo('Puertos', 'sinUso', 'text', 'placeholder="Fa0/21 - 24"')}${campo('VLAN para los puertos sin uso', 'vlanSinUso', 'text', 'inputmode="numeric"')}</div></section>
      <section class="tarj"><h3>Ajustes recomendados</h3><div class="gen-checks">
        ${marca('Que no se quede pensando al equivocarse (no ip domain-lookup)', 'noLookup')}${marca('Que cada mensaje lleve fecha y hora', 'timestamps')}
        ${marca('Quitar el servidor web del switch', 'noHttp')}${marca('Spanning-tree rápido (rapid-pvst)', 'rapid')}</div></section>
      <div class="herr"><button type="button" class="primario" data-a="gen-pestana" data-p="resultado">Ver el resultado</button></div>`;
  }

  /* --- resultado --- */
  const NIVEL = { error: ['Error', 'falta'], falta: ['Falta', 'falta'], aviso: ['Ojo', 'alerta'] };
  function panelResultado() {
    const r = resultado, errores = r.avisos.filter(a => a.nivel !== 'aviso').length;
    const orden = { error: 0, falta: 1, aviso: 2 };
    const av = r.avisos.slice().sort((a, b) => orden[a.nivel] - orden[b.nivel]);
    let h = `<section class="tarj ${errores ? '' : 'destacada'}"><h3>${errores ? 'Revisa esto antes de pegar' : r.avisos.length ? 'Listo para copiar, con algunos avisos' : 'Listo para copiar'}</h3>
      ${av.length ? `<ul class="lista-av">${av.map(a => `<li><span class="${NIVEL[a.nivel][1]}">${NIVEL[a.nivel][0]}</span> ${esc(a.texto)}</li>`).join('')}</ul>` : '<p>No hay avisos: todo lo escrito se ve bien.</p>'}
      <div class="acciones-t">${btnCopiar('data-gen="todo"', 'Copiar todo')}<button type="button" data-a="gen-descargar">Descargar (sin contraseñas)</button>
        <label class="chk-lin"><input type="checkbox" data-gv${ui.ver ? ' checked' : ''}><span>Mostrar contraseñas</span></label></div></section>
      <section class="tarj"><h3>Cómo pegarlo en el switch</h3><ol class="pasos">
        <li>Conecta por el cable de consola (PuTTY, 9600) y escribe <span class="mono">enable</span> hasta ver <span class="mono">Switch#</span>.</li>
        <li>Pega <b>un bloque a la vez</b> y espera a que termine de escribirse: un switch viejo pierde letras si recibe demasiado de golpe.</li>
        <li>Si sale <span class="mono">% Invalid input</span>, ese comando no existe en tu modelo o escribiste mal algo: sigue con el siguiente y anótalo.</li>
        <li>Al final comprueba con los comandos de «Para comprobar» y guarda con el último bloque.</li></ol></section>`;
    h += r.bloques.map(b => `<div class="cmd-bloque"><div class="cmd-cab"><h3><span class="num-bq">${b.n}</span>${esc(b.titulo)}</h3><span class="modo">${/^configure/.test(b.lineas[0].t) ? 'Switch#' : 'Switch(config)#'}</span>${btnCopiar(`data-gen="${b.n}"`)}</div>
      ${b.nota ? `<p class="cmd-nota">${esc(b.nota)}</p>` : ''}<pre class="cmd">${b.lineas.map(l => resaltar(!ui.ver && l.m ? l.m : l.t)).join('\n')}</pre></div>`).join('');
    h += `<div class="cmd-bloque"><div class="cmd-cab"><h3>Para comprobar</h3><span class="modo">Switch#</span>${btnCopiar('data-gen="verificar"')}</div>
      <p class="cmd-nota">No son parte de la configuración: se escriben al terminar para revisar que todo quedó bien.</p><pre class="cmd">${r.verificar.map(l => resaltar(l.t)).join('\n')}</pre></div>`;
    return h;
  }
  function cabezaConfigurar() {
    const n = resultado ? resultado.avisos.filter(a => a.nivel !== 'aviso').length : 0;
    return `<button class="chip" data-a="gen-pestana" data-p="datos" aria-pressed="${ui.pestana === 'datos'}">1 · Datos</button>
      <button class="chip" data-a="gen-pestana" data-p="resultado" aria-pressed="${ui.pestana === 'resultado'}" id="gen-tab-res">2 · Resultado${resultado ? ' · ' + resultado.bloques.length + ' bloques' : ''}${n ? ' · <span class="falta">' + n + ' por revisar</span>' : ''}</button>`;
  }
  function vistaConfigurar() {
    resultado = G.generar(est);
    return `<div class="migas"><a href="#/comandos">Comandos de switches</a></div><h1>Configurar un switch</h1>
      <p class="sub">Llena los datos y obtén la configuración lista para pegar en la consola del switch, en bloques. Lo que falte o esté mal se marca en rojo.</p>
      <div class="herr"><div class="chips" id="gen-tabs">${cabezaConfigurar()}</div>
        <span style="margin-left:auto;display:flex;gap:10px"><button type="button" data-a="gen-ejemplo">Cargar ejemplo</button><button type="button" data-a="gen-limpiar">Limpiar todo</button></span></div>
      <div id="gen-panel">${ui.pestana === 'datos' ? panelDatos() : panelResultado()}</div>`;
  }

  /* --- actualizar sin perder el lugar --- */
  function marcarCampos() {
    const panel = $('#gen-panel'); if (!panel || ui.pestana !== 'datos') return;
    panel.querySelectorAll('.falta-campo').forEach(e => e.classList.remove('falta-campo'));
    resultado.avisos.filter(a => a.nivel !== 'aviso' && a.campo).forEach(a => {
      const [g, i] = a.campo.split('.');
      panel.querySelectorAll(i === undefined ? `[data-g="${g}"]` : `[data-g="${g}"][data-i="${i}"]`).forEach(e => e.classList.add('falta-campo'));
    });
    const max = panel.querySelector('.gen-max'); if (max) max.hidden = !est.portSecurity;
  }
  function refrescar() {
    resultado = G.generar(est);
    const t = $('#gen-tabs'); if (t) t.innerHTML = cabezaConfigurar();
    if (ui.pestana === 'resultado') { const p = $('#gen-panel'); if (p) p.innerHTML = panelResultado(); } else marcarCampos();
  }
  function refrescarPronto() { clearTimeout(esperaRefresco); esperaRefresco = setTimeout(refrescar, 120); }
  function repintarPanel() {               // cambia la estructura (filas, pestaña): se conserva la posición de la página
    const y = window.scrollY;
    resultado = G.generar(est);
    const t = $('#gen-tabs'); if (t) t.innerHTML = cabezaConfigurar();
    const p = $('#gen-panel'); if (p) p.innerHTML = ui.pestana === 'datos' ? panelDatos() : panelResultado();
    marcarCampos(); window.scrollTo(0, y);
  }

  /* --- datos del Mapa de red --- */
  function cargarMapa(id) {
    const m = mapa(), d = m && m.datosSwitch(id);
    if (!d) return;
    const r = G.desdeMapa(d);
    est.mapaPuertos = r.puertos; est.vlansMapa = r.vlans;
    est.mapaOrigen = { id, nombre: d.nombre, sede: d.sede, total: r.total, avisos: r.avisos };
    ui.mapaSede = d.sedeId;
    if (r.hostname) est.hostname = r.hostname;
    if (d.ipGestion && !est.gestIp) est.gestIp = d.ipGestion;
  }
  function quitarMapa() { est.mapaPuertos = []; est.vlansMapa = []; est.mapaOrigen = null; }

  /* ================= copiar ================= */
  async function copiarTexto(texto) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texto); return true; } } catch (e) { /* se prueba el otro método */ }
    const t = document.createElement('textarea');                               // sin HTTPS no hay portapapeles moderno: método clásico
    t.value = texto; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    (document.querySelector('dialog[open]') || document.body).appendChild(t);   // dentro de la ventana abierta, si la hay (lo de fuera no se puede seleccionar)
    t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* sin permiso */ }
    t.remove(); return ok;
  }
  function textoDe(el) {
    if (el.dataset.texto !== undefined) return el.dataset.texto;
    if (el.dataset.gen) {
      const r = resultado || G.generar(est), g = el.dataset.gen;
      if (g === 'todo') return G.textoTodo(r);
      if (g === 'verificar') return r.verificar.map(l => l.t).join('\n');
      const b = r.bloques.find(x => x.n === +g); return b ? G.textoBloque(b) : '';
    }
    const pre = el.closest('.cmd-bloque, .cmd-mini'); const p = pre && pre.querySelector('pre.cmd');
    return p ? p.textContent : '';
  }
  const feedback = (el, texto, ms) => {
    const s = el.querySelector('span'); if (!s) return;
    const antes = s.dataset.antes || s.textContent; s.dataset.antes = antes;
    s.textContent = texto; el.classList.add('copiado'); clearTimeout(el._t);
    el._t = setTimeout(() => { s.textContent = antes; el.classList.remove('copiado'); }, ms || 1600);
  };
  function descargar(nombre, texto) {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ================= acciones, formularios y eventos ================= */
  function leer(el) {
    const clave = el.dataset.g, valor = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.i !== undefined) est[clave][+el.dataset.i][el.dataset.k] = valor; else est[clave] = valor;
  }
  const EJEMPLO = () => Object.assign(G.estadoInicial(), {
    hostname: 'SW-01', dominio: 'empresa.local', gestIp: '10.20.100.5', gestGateway: '10.20.100.1', gestVlan: '100', vlansTexto: '100 Gestion\n117 Tesoreria\n118 Telefonia',
    acceso: [{ rango: 'Fa0/1 - 20', vlan: '117', voz: '118', desc: 'Oficina Tesoreria' }], trunks: [{ rango: 'Gi0/1', permitidas: '100,117,118', nativa: '999', desc: 'hacia SW-02' }], sinUso: 'Fa0/21 - 24'
  });

  Object.assign(Plat.acciones, {
    copiar: async el => {
      const texto = textoDe(el);
      if (!texto) return;
      if (await copiarTexto(texto)) feedback(el, 'Copiado ✓');
      else {
        const p = el.closest('.cmd-bloque, .cmd-mini'), pre = p && p.querySelector('pre.cmd');
        if (pre) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
        feedback(el, 'Selecciónalo y Ctrl+C', 3500);                    // el navegador no dejó copiar solo: queda seleccionado
      }
    },
    // Sección de la guía y pestaña del generador van en la dirección: así «atrás» y «adelante» pasan por ellas.
    'cmd-seccion': el => { location.hash = el.dataset.s ? '#/comandos/seccion/' + el.dataset.s : '#/comandos'; },
    'gen-pestana': el => { if (el.dataset.p !== ui.pestana) location.hash = el.dataset.p === 'resultado' ? '#/comandos/resultado' : '#/comandos/configurar'; },
    'gen-fila-mas': el => { est[el.dataset.g].push(el.dataset.g === 'acceso' ? G.filaAcceso() : G.filaTroncal()); repintarPanel(); },
    'gen-fila-menos': el => {
      const l = est[el.dataset.g]; l.splice(+el.dataset.i, 1);
      if (!l.length) l.push(el.dataset.g === 'acceso' ? G.filaAcceso() : G.filaTroncal());
      repintarPanel();
    },
    'gen-gateway-uno': () => {
      const m = est.gestIp.trim().match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
      if (m) { est.gestGateway = m[1] + '.1'; const i = document.querySelector('[data-g="gestGateway"]'); if (i) i.value = est.gestGateway; refrescar(); }
    },
    'gen-ejemplo': () => { est = EJEMPLO(); irADatos(); Plat.toast('Ejemplo cargado. Cambia lo que necesites y agrega las contraseñas.'); },
    'gen-limpiar': () => { est = G.estadoInicial(); ui.mapaSede = ''; irADatos(); Plat.toast('Todo limpio.'); },
    'gen-quitar-mapa': () => { quitarMapa(); repintarPanel(); },
    'gen-descargar': () => { const r = resultado || G.generar(est); descargar('config-' + (r.host || 'switch') + '.txt', G.textoArchivo(r, est)); Plat.toast('Archivo descargado (sin contraseñas).'); }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.cq !== undefined) { ui.q = t.value; $('#cmd-lista').innerHTML = listaGuia(); return; }
    if (t.dataset && t.dataset.g && $('#gen-panel')) { leer(t); refrescarPronto(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.chk !== undefined) { const i = +t.dataset.chk; if (t.checked) ui.chk.add(i); else ui.chk.delete(i); return; }
    if (t.dataset && t.dataset.gv !== undefined) { ui.ver = t.checked; refrescar(); return; }
    if (t.dataset && t.dataset.gm) {
      if (t.dataset.gm === 'sede') { ui.mapaSede = t.value; if (est.mapaOrigen) quitarMapa(); repintarPanel(); }
      else if (t.value) { cargarMapa(t.value); repintarPanel(); } else { quitarMapa(); repintarPanel(); }
      return;
    }
    if (t.dataset && t.dataset.g && $('#gen-panel')) {
      leer(t);
      if (t.dataset.g === 'portSecurity') { const max = document.querySelector('.gen-max'); if (max) max.hidden = !est.portSecurity; }
      refrescar();
    }
  });

  /* ================= comandos de un puerto (ventana de cada IP del Mapa) ================= */
  function puertoHtml(info) {
    const c = info && G.comandosPuerto(info);
    if (!c) return '<details class="cmd-puerto"><summary>Comandos de este puerto</summary><p class="suave" style="margin:10px 0 0">Anota el switch y el puerto con su tipo (Fa o Gi), por ejemplo Fa0/9, y aquí aparecerán los comandos para configurarlo, apagarlo y revisarlo.</p></details>';
    const grupo = (tit, lineas) => `<div class="cmd-mini"><div class="cmd-cab"><h4>${tit}</h4>${btnCopiar('')}</div><pre class="cmd">${lineas.map(l => esc(l.t)).join('\n')}</pre></div>`;
    return `<details class="cmd-puerto"><summary>Comandos de este puerto <span class="mono suave">${esc(c.interfaz)}</span></summary>
      <p class="suave" style="margin:10px 0">Se pegan en la consola del switch, en modo privilegiado (<span class="mono">Switch#</span>).</p>
      ${grupo('Configurarlo', c.configurar)}${grupo('Apagarlo', c.apagar)}${grupo('Encenderlo', c.encender)}${grupo('Revisarlo', c.revisar)}</details>`;
  }

  /* ================= registro en la plataforma ================= */
  // #/comandos · #/comandos/seccion/<id> (guía)   #/comandos/configurar[/<switch del Mapa>] · #/comandos/resultado (generador)
  function vista(resto) {
    const [p, s] = resto.split('/');
    if (p === 'configurar' || p === 'resultado') { ui.pestana = p === 'resultado' ? 'resultado' : 'datos'; return vistaConfigurar(); }
    ui.sec = p === 'seccion' && DATOS.SECCIONES.some(x => x.id === s) ? s : '';
    return vistaGuia();
  }
  function irADatos() { if (ui.pestana === 'resultado') location.hash = '#/comandos/configurar'; else repintarPanel(); }
  function alMostrar(resto) {
    const [p, id] = resto.split('/');
    if (p !== 'configurar') return;
    if (id) { const sw = decodeURIComponent(id); if (!est.mapaOrigen || est.mapaOrigen.id !== sw) { cargarMapa(sw); repintarPanel(); } }
  }
  Plat.modulo({ id: 'comandos', nombre: 'Comandos de switches', detener() { est = G.estadoInicial(); ui.pestana = 'datos'; ui.q = ''; ui.mapaSede = ''; ui.ver = false; resultado = null; } });   // al cerrar sesión se borran las contraseñas
  window.Comandos = { vista, alMostrar, puertoHtml };
})();
