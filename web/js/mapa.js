/* mapa.js — módulo «Mapa de red» de la plataforma: sedes, VLAN, IPs, switches, pendientes y archivos.
   Los datos viven en el servidor (ver api.js). La entrada, la cuenta y los usuarios los maneja plataforma.js. */
(function () {
  'use strict';
  const D = window.RedDB, P = window.RedParser, Api = window.RedApi, Sync = window.RedSync, Plat = window.Plataforma;
  const db = Sync.db;
  const TIPO_SW = { '': 'Sin definir', Fa: 'FastEthernet (Fa, 100 Mb)', Gi: 'GigabitEthernet (Gi, 1 Gb)', mixto: 'Mixto (Fa y Gi)' };
  const LIMITE_FILAS = 400;
  const COL_SWITCH = '<colgroup><col style="width:120px"><col style="width:22%"><col><col style="width:200px"><col style="width:80px"><col style="width:120px"></colgroup>';
  const colSwitch = () => puedeEditar() ? COL_SWITCH.replace('</colgroup>', '<col style="width:90px"></colgroup>') : COL_SWITCH;

  const filtros = { vlan: { q: '', estado: '' }, pendientes: { sede: '', ver: 'cambiar', fecha: '', sinPuerto: false }, completar: { sede: '', campo: '' }, historial: { q: '', por: '' } };
  let yo = null, ruta = { vista: '', id: '' };
  let importacion = null;                       // { datos, avisos, archivos } mientras se revisa un Excel
  let renderPendiente = false;

  /* ---------- utilidades ---------- */
  const { $, esc, num, fechaCorta } = Plat;
  const buscable = s => D.quitarTildes(s).toLowerCase();
  const puedeEditar = () => !!yo && yo.rol !== 'lector';
  const esAdmin = () => !!yo && yo.rol === 'admin';
  // El CRT es el nombre del cuarto/rack donde está el switch (ej. OFC-PB). Las importaciones viejas lo guardaron como «descripción».
  const crtDe = w => (w && (w.ubicacion || w.descripcion)) || '';
  const nombreVlan = v => 'VLAN ' + v.numero + (v.nombre ? ' · ' + v.nombre : '');
  const ejemploPuerto = pref => ({ Fa: '0/9', Gi: '1/0/3', Te: '1/1/1' }[pref] || '0/9');
  const opciones = (lista, sel) => lista.map(x => `<option value="${esc(x)}"${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('');
  const sedesOrdenadas = () => Object.values(db.sedes).sort((a, b) => D.natural(a.nombre, b.nombre));
  const vlansDeSede = id => Object.values(db.vlans).filter(v => v.sedeId === id).sort((a, b) => D.natural(a.numero, b.numero));
  const switchesDeSede = id => Object.values(db.switches).filter(w => w.sedeId === id).sort((a, b) => D.natural(a.nombre, b.nombre));
  const libXlsx = () => Api.cargarScript('lib/xlsx.full.min.js', () => window.XLSX); // las librerías pesadas se cargan solo al usarlas

  const toast = Plat.toast, abrir = Plat.abrir, cerrar = Plat.cerrar, errorForm = Plat.errorForm;
  const enMapa = () => /^#\/mapa(\/|$)/.test(location.hash);
  function exigirEdicion() {
    if (puedeEditar()) return true;
    toast('Tu cuenta es de solo lectura.', true);
    return false;
  }
  function anotar(accion, ip, detalle, sedeId) { Sync.pendHist.push({ accion, ip: ip || '', detalle: detalle || '', sede: sedeId || '' }); }
  function persistir() {
    Sync.sucio = true; Sync.avisar('cambio');
    return Sync.guardar().then(r => {
      if (r.conflictos.length) {
        toast('Otra persona cambió ' + r.conflictos.length + ' registro(s) al mismo tiempo. Se muestran sus datos: revisa y repite tu cambio si hace falta.', true);
        render();
      }
    }).catch(e => {
      if (e.codigo === 0) toast('Sin conexión con el servidor. Tus cambios se enviarán cuando vuelva.', true);
      else if (e.codigo !== 401) { toast(e.message, true); render(); }
    });
  }
  function descargar(nombre, contenido, tipo) {
    const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const a = document.createElement('a');
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ---------- índices en memoria ----------
     Se rehacen en cada pantalla nueva. Evitan recorrer las miles de IPs una y otra vez (por VLAN, por sede, por switch). */
  let idx = null;
  function indices() {
    if (idx) return idx;
    const porVlan = new Map(), porSede = new Map(), porSwitch = new Map(), n = new Map();
    const meter = (m, k, r) => { const l = m.get(k); if (l) l.push(r); else m.set(k, [r]); };
    for (const r of Object.values(db.ips)) {
      n.set(r.id, D.ipNum(r.ip));
      meter(porVlan, r.vlanId, r); meter(porSede, r.sedeId, r);
      if (r.switchId) meter(porSwitch, r.switchId, r);
    }
    const porIp = (a, b) => n.get(a.id) - n.get(b.id);
    porVlan.forEach(l => l.sort(porIp));
    porSwitch.forEach(l => l.sort(porIp));
    const firma = [Object.values(db.sedes).map(s => s.nombre), Object.values(db.vlans).map(v => v.numero),
      Object.values(db.switches).map(w => w.nombre + w.descripcion + w.ubicacion)].join('#');   // si cambia, hay que rehacer los textos de búsqueda
    idx = { porVlan, porSede, porSwitch, n, porIp, firma };
    return idx;
  }
  const ipsVlan = id => indices().porVlan.get(id) || [];
  const ipsSede = id => indices().porSede.get(id) || [];
  const ipsDeSwitch = id => indices().porSwitch.get(id) || [];
  const textoAreas = id => {
    const c = {};
    ipsDeSwitch(id).forEach(r => { if (r.departamento) c[r.departamento] = (c[r.departamento] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([a, k]) => a + ' (' + k + ')').join(', ');
  };

  const cacheTexto = new WeakMap();
  function textoBuscable(r) {
    const firma = r.updatedAt + '|' + indices().firma, c = cacheTexto.get(r);
    if (c && c.firma === firma) return c.texto;
    const v = db.vlans[r.vlanId], sw = db.switches[r.switchId];
    const texto = buscable([r.ip, r.nombre, r.inventario, r.departamento, r.tipo, r.estado, r.puerto, D.nombreLargoPuerto(r.puerto), r.nota, r.ipAnterior,
      r.estacion, r.responsable, r.puertoCrudo, sw ? [sw.nombre, sw.descripcion, sw.ubicacion].join(' ') : '', v ? 'vlan ' + v.numero : '',
      db.sedes[r.sedeId] ? db.sedes[r.sedeId].nombre : ''].join(' '));
    cacheTexto.set(r, { firma, texto });
    return texto;
  }
  function filtrarPorTexto(lista, q) {
    const toks = buscable(q).split(/\s+/).filter(Boolean);
    return toks.length ? lista.filter(r => { const t = textoBuscable(r); return toks.every(k => t.includes(k)); }) : lista;
  }

  /* ---------- piezas visuales ---------- */
  const estado = e => `<span class="est c-${D.slug(e)}">${esc(e)}</span>`;
  const UNO = { IPs: 'IP', VLANs: 'VLAN', libres: 'libre', pendientes: 'pendiente', switches: 'switch' };
  // Historial en texto limpio: «nombre: (vacío) → juan.gomez», sin comillas (los registros viejos las traen).
  const valorHist = v => (v == null || v === '' ? '(vacío)' : String(v));
  const detalleLimpio = t => String(t || '').replace(/“”/g, '(vacío)').replace(/[“”]/g, '');
  const esMismoTexto = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const pl = (n, t) => (n === 1 && UNO[t]) || t;   // «1 VLAN», no «1 VLANs»
  const cifras = items => '<p class="cifras">' + items.map(([n, t]) => `<span><b>${num(n)}</b> ${esc(pl(n, t))}</span>`).join('') + '</p>';
  const barraUso = c => `<span class="uso" title="${c['en uso']} en uso de ${c.total}"><i style="width:${c.total ? Math.round(c['en uso'] / c.total * 100) : 0}%"></i></span>`;
  // Acciones que borran: siempre a la vista, al final de la página, separadas del resto y solo para el desarrollador.
  const zonaPeligro = (titulo, texto, accion, boton, id) => `<section class="zona-peligro" aria-label="Zona de peligro"><div><h3>${titulo}</h3><p>${texto}</p></div><button class="peligro" data-a="${accion}" data-id="${esc(id)}">${boton}</button></section>`;
  const menuMas = items => `<details class="mas"><summary>Más</summary><div class="menu-mas">${items.map(i =>
    `<button type="button" data-a="${i.a}"${i.attrs || ''}${i.peligro ? ' class="peligro"' : ''}>${i.t}</button>`).join('')}</div></details>`;
  // Un dato que falta NO cambia el estado de la IP (con la IP nueva asignada ya está en uso): solo se marca en rojo para llenarlo después.
  const ocupada = r => r.estado === 'en uso' || r.estado === 'pendiente';   // con IP asignada; las «sin revisar» tienen su propia lista
  const falta = t => `<span class="falta">${t}</span>`;
  const faltaSi = (r, valor, t = 'falta') => ocupada(r) && !valor ? falta(t) : '';
  const faltaCampo = (r, valor) => ocupada(r) && !valor ? ' class="falta-campo"' : '';
  const faltaTipo = r => r.puerto && !D.prefijoDe(r.puerto) ? ' ' + falta('falta Fa/Gi') : '';   // «0/4» sin decir si es FastEthernet o GigabitEthernet
  const celdaConexion = (r, sw) => `<td>${sw ? `<span${crtDe(sw) ? ` title="CRT: ${esc(crtDe(sw))}"` : ''}>${esc(sw.nombre)}</span>` : faltaSi(r, 0, r.puerto ? 'falta switch' : 'falta')}${r.puerto ? ` <span class="mono suave" title="${esc(D.nombreLargoPuerto(r.puerto))}">${esc(r.puerto)}</span>${faltaTipo(r)}` : sw ? ' ' + faltaSi(r, 0, 'falta puerto') : ''}${r.puertoCrudo ? ` <span class="alerta" title="Texto original: ${esc(r.puertoCrudo)}">revisar</span>` : ''}</td>`;

  function tablaIps(lista, conVlan) {
    if (!lista.length) return '<div class="vacio">No hay direcciones que coincidan.</div>';
    const filas = lista.slice(0, LIMITE_FILAS).map(r => {
      const sw = db.switches[r.switchId], v = db.vlans[r.vlanId];
      const motivo = ESTADOS_CON_MOTIVO[r.estado] ? motivoDe(r) : '';
      // Si el «nombre» es el mismo tipo de equipo (p. ej. «Teléfono IP»), no hay persona: se muestra el tipo una sola vez.
      const nombreEsTipo = esMismoTexto(r.nombre, r.tipo);
      const tipoVisible = r.tipo && r.tipo !== 'PC' && r.tipo !== 'Sin clasificar' && !nombreEsTipo;
      const extra = (tipoVisible ? ` <span class="suave">${esc(r.tipo)}</span>` : '')
        + (motivo ? `<div class="suave">${esc(motivo)}</div>` : '');
      return `<tr class="fila" data-a="editar" data-rid="${esc(r.id)}"><td class="mono">${esc(r.ip)}</td>
        ${conVlan ? `<td class="suave">${esc((db.sedes[r.sedeId] || {}).nombre || '')}${v ? ' · VLAN ' + esc(v.numero) : ''}</td>` : ''}
        <td>${estado(r.estado)}</td><td class="ancho">${esc(r.nombre) || faltaSi(r, r.inventario, 'falta')}${extra}</td><td class="mono">${esc(r.inventario)}</td><td class="ancho suave">${esc(r.departamento) || faltaSi(r, 0)}</td>${celdaConexion(r, sw)}</tr>`;
    }).join('');
    const mas = lista.length > LIMITE_FILAS ? `<div class="vacio">Se muestran ${LIMITE_FILAS} de ${num(lista.length)}. Afina la búsqueda para ver el resto.</div>` : '';
    return `<table><thead><tr><th>IP</th>${conVlan ? '<th>Sede</th>' : ''}<th>Estado</th><th>Equipo</th><th>Inventario</th><th>Departamento</th><th>Switch</th></tr></thead><tbody>${filas}</tbody></table>${mas}`;
  }

  /* ---------- pantallas ---------- */
  function vistaInicio() {
    const todas = Object.values(db.ips);
    if (!todas.length) {
      return `<h1>Mapa de red</h1><p class="sub">Aún no hay datos.</p>` + (puedeEditar() ? `
        <div class="caja"><h2>Importar desde Excel</h2><p>Si ya tienes los archivos «Direccionamiento IP …», la página acomoda las IPs, los switches y los puertos.</p>
        <a href="#/mapa/datos"><button class="primario">Importar Excel</button></a></div>
        <div class="caja"><h2>Empezar de cero</h2><p>Crea una sede, sus VLANs y llena los datos haciendo clic en cada IP.</p>
        <button data-a="nueva-sede">Añadir sede</button></div>` : '<p class="suave">Cuando el equipo cargue datos, aparecerán aquí.</p>');
    }
    const c = D.contar(todas), ed = puedeEditar();
    const secciones = sedesOrdenadas().map(s => {
      const vs = vlansDeSede(s.id), cs = D.contar(ipsSede(s.id));
      const filas = vs.map(v => {
        const cv = D.contar(ipsVlan(v.id));
        return `<tr class="fila" data-a="ir" data-hash="#/mapa/vlan/${esc(v.id)}"><td>VLAN ${esc(v.numero)}</td><td>${esc(v.nombre)}</td><td class="mono suave">${esc(v.subred)}</td>
          <td class="num">${cv['en uso']} de ${cv.total}</td><td>${barraUso(cv)}</td></tr>`;
      }).join('') || '<tr><td colspan="5" class="suave">Sin VLANs todavía.</td></tr>';
      return `<section class="sede"><div class="sede-cab"><h2><a href="#/mapa/sede/${esc(s.id)}">${esc(s.nombre)}</a></h2>
        <span class="suave">${vs.length} ${pl(vs.length, 'VLANs')} · ${num(cs.total)} ${pl(cs.total, 'IPs')} · ${cs.libre} ${pl(cs.libre, 'libres')} · ${cs['sin revisar']} por revisar</span>
        ${ed ? `<button class="enlace" data-a="nueva-vlan" data-sede="${esc(s.id)}">Añadir VLAN</button>` : ''}${esAdmin() ? `<button class="enlace peligro" data-a="eliminar-sede" data-id="${esc(s.id)}">Eliminar sede</button>` : ''}</div>
        <div class="tabla-caja"><table><tbody>${filas}</tbody></table></div></section>`;
    }).join('');
    return `<h1>Sedes</h1>
      ${cifras([[todas.length, 'IPs'], [c['en uso'], 'en uso'], [c.libre, 'libres'], [c.pendiente, 'pendientes'], [c['sin revisar'], 'por revisar'], [Object.keys(db.switches).length, 'switches']])}
      ${ed ? '<div class="herr"><button data-a="nueva-sede">Añadir sede</button></div>' : ''}${secciones}`;
  }

  function vistaSede() {
    const s = db.sedes[ruta.id];
    if (!s) return '<p>No existe esa sede. <a href="#/mapa">Volver</a></p>';
    const ed = puedeEditar(), vs = vlansDeSede(s.id), sws = switchesDeSede(s.id), c = D.contar(ipsSede(s.id));
    const filasVlan = vs.map(v => {
      const cv = D.contar(ipsVlan(v.id));
      return `<tr class="fila" data-a="ir" data-hash="#/mapa/vlan/${esc(v.id)}"><td>VLAN ${esc(v.numero)}</td><td>${esc(v.nombre)}</td><td class="mono suave">${esc(v.subred)}</td>
        <td class="num">${cv.total}</td><td class="num">${cv['en uso']}</td><td class="num">${cv.libre}</td><td class="num">${cv['sin revisar']}</td><td>${barraUso(cv)}</td>${esAdmin() ? `<td class="num"><button class="enlace peligro" data-a="eliminar-vlan" data-id="${esc(v.id)}" title="Eliminar la VLAN ${esc(v.numero)} y sus IPs">Eliminar</button></td>` : ''}</tr>`;
    }).join('') || '<tr><td colspan="9" class="vacio">Esta sede aún no tiene VLANs.</td></tr>';
    const guia = ed && !vs.length ? `<div class="caja"><h2>Para documentar esta sede</h2><ol class="pasos">
        <li>Crea su primera <b>VLAN</b>: se crean solas todas sus direcciones IP.</li>
        <li>Entra a la VLAN y haz clic en cada IP para escribir quién la usa, su inventario, switch y puerto.</li>
        <li>Escribe el nombre del <b>switch</b> (SW1, SW2…) al llenar cada IP: si no existe, se añade solo. Su CRT y tipo de puertos se completan en Switches.</li></ol>
        <button class="primario" data-a="nueva-vlan" data-sede="${esc(s.id)}">Añadir VLAN</button></div>` : '';
    const mas = menuMas([...(ed ? [{ a: 'editar-sede', t: 'Renombrar' }] : []), { a: 'exportar', t: 'Exportar', attrs: ` data-alcance="sede" data-id="${esc(s.id)}"` }]);
    const zona = esAdmin() ? zonaPeligro('Eliminar esta sede', `Se borra <b>${esc(s.nombre)}</b> con todo lo que tiene: ${vs.length} ${pl(vs.length, 'VLANs')}, ${c.total} ${pl(c.total, 'IPs')} y ${sws.length} ${pl(sws.length, 'switches')}. Si hay datos, te pedirá escribir el nombre para confirmar.`, 'eliminar-sede', 'Eliminar sede', s.id) : '';
    return `${navMapa('<a href="#/mapa">Sedes</a>')}<h1>${esc(s.nombre)}</h1>
      ${cifras([[vs.length, 'VLANs'], [c.total, 'IPs'], [c['en uso'], 'en uso'], [c.libre, 'libres'], [c.pendiente, 'pendientes'], [c['sin revisar'], 'por revisar'], [sws.length, 'switches']])}
      <div class="herr">${ed ? `<button class="primario" data-a="nueva-vlan" data-sede="${esc(s.id)}">Añadir VLAN</button>` : ''}${mas}</div>${guia}
      <h2>VLANs</h2><div class="tabla-caja"><table><thead><tr><th>VLAN</th><th>Área</th><th>Red</th><th class="num">IPs</th><th class="num">En uso</th><th class="num">Libres</th><th class="num">Por revisar</th><th></th>${esAdmin() ? '<th></th>' : ''}</tr></thead><tbody>${filasVlan}</tbody></table></div>
      <p class="suave">${sws.length ? sws.length + ' ' + pl(sws.length, 'switches') + ' en esta sede. ' : 'Esta sede aún no tiene switches. '}<a href="#/mapa/switches">Ver en Switches</a></p>${zona}`;
  }

  function listaVlan() {
    const f = filtros.vlan, l = ipsVlan(ruta.id);
    return filtrarPorTexto(f.estado ? l.filter(r => r.estado === f.estado) : l, f.q);
  }
  function vistaVlan() {
    const v = db.vlans[ruta.id];
    if (!v) return '<p>No existe esa VLAN. <a href="#/mapa">Volver</a></p>';
    const c = D.contar(ipsVlan(v.id)), f = filtros.vlan, ed = puedeEditar();
    const exportar = { a: 'exportar', t: 'Exportar', attrs: ` data-alcance="vlan" data-id="${esc(v.id)}"` };
    const acciones = ed
      ? `<button class="primario" data-a="siguiente-libre">Siguiente IP</button><button data-a="nueva-ip">Añadir IPs</button>` +
        menuMas([{ a: 'editar-vlan', t: 'Editar' }, exportar])
      : `<button data-a="exportar" data-alcance="vlan" data-id="${esc(v.id)}">Exportar</button>`;
    const nombreSede = esc((db.sedes[v.sedeId] || {}).nombre);
    return `${navMapa(`<a href="#/mapa">Sedes</a> › <a href="#/mapa/sede/${esc(v.sedeId)}">${nombreSede}</a>`)}
      <h1>${esc(nombreVlan(v))}</h1><p class="sub mono">${esc(v.subred)}</p>
      ${cifras([[c.total, 'IPs'], [c['en uso'], 'en uso'], [c.libre, 'libres'], [c.pendiente, 'pendientes'], [c['sin revisar'], 'por revisar']])}
      <p class="suave" style="margin:0">Haz clic en una IP para ver${ed ? ' o llenar' : ''} sus datos.${ed ? ' En la ventana, «Guardar y siguiente» pasa a la IP que sigue.' : ''}</p>
      <div class="herr">
        <input type="search" data-f="q" placeholder="Filtrar" value="${esc(f.q)}" aria-label="Filtrar esta VLAN">
        <select data-f="estado" aria-label="Estado"><option value="">Todos</option>${opciones(D.ESTADOS, f.estado)}</select>${acciones}
      </div>
      <div class="tabla-caja" id="tabla">${tablaIps(listaVlan(), false)}</div>
      ${esAdmin() ? zonaPeligro('Eliminar esta VLAN', `Se borra la VLAN <b>${esc(v.numero)}</b> y sus ${c.total} IPs (${c['en uso']} en uso). Si hay IPs con datos, te pedirá escribir el número para confirmar.`, 'eliminar-vlan', 'Eliminar VLAN', v.id) : ''}`;
  }

  function vistaBuscar() {
    const q = decodeURIComponent(ruta.id), ix = indices();
    const l = filtrarPorTexto(Object.values(db.ips), q).sort(ix.porIp);
    return `${navMapa('')}<h1>Resultados para «${esc(q)}»</h1><p class="sub">${num(l.length)} direcciones. Haz clic en una fila para ver o editar.</p>
      <div class="tabla-caja" id="tabla">${tablaIps(l, true)}</div>`;
  }

  /* ---------- pendientes ----------
     Todo lo que falta resolver, en una sola pantalla. Flujo real: primero el mapeo (cada equipo se anota con su IP vieja y se le deja
     la IP nueva que le tocará, en estado «pendiente»); otro día se hace el cambio y aquí se marca cada uno como hecho. */
  // Switch, puerto y CRT (el nombre del cuarto donde está el switch, que puede no ser el área de la persona)
  const celdaCrt = r => { const w = db.switches[r.switchId]; return `<td>${w ? esc(w.nombre) : faltaSi(r, 0, r.puerto ? 'falta switch' : 'falta')}${r.puerto ? ` <span class="mono suave">${esc(r.puerto)}</span>${faltaTipo(r)}` : w ? ' ' + faltaSi(r, 0, 'falta puerto') : ''}${crtDe(w) ? `<div class="suave">CRT: ${esc(crtDe(w))}</div>` : ''}</td>`; };
  const hoy = () => D.ahora().slice(0, 10);
  const hechoHoy = r => r.estado === 'en uso' && r.ipAnterior && r.fecha === hoy();
  // Lo decide solo el estado. La fecha del Excel es el día de la visita, no del cambio, y la IP vieja es solo un registro (un usuario nuevo no la tiene).
  const porCambiar = r => r.estado === 'pendiente';
  const faltaRevisar = r => r.estado === 'sin revisar';
  const esHecha = r => r.estado === 'en uso' && r.ipAnterior && r.fecha;
  // Motivo por el que sigue pendiente. Las IPs importadas antes de existir este campo lo sacan de la nota que dejó el Excel.
  const motivoDe = r => r.motivo != null ? r.motivo : r.estado !== 'pendiente' ? '' : String(r.nota || '').split(' · ').filter(x => x && !/^(Switch\/puerto original|Columna switch)/.test(x)).map(x => x.replace(/^IP anterior:\s*/, '')).join(' · ');
  const ESTADOS_CON_MOTIVO = { pendiente: 'Por qué sigue pendiente', 'sin revisar': 'Por qué no se ha revisado' };
  function mostrarMotivo(form) {
    const est = form.querySelector('[name=estado]').value, caja = form.querySelector('#caja-motivo');
    caja.hidden = !ESTADOS_CON_MOTIVO[est];
    if (ESTADOS_CON_MOTIVO[est]) caja.querySelector('span').textContent = ESTADOS_CON_MOTIVO[est];
  }
  const VER_PENDIENTES = { cambiar: 'Falta cambiar IP', revisar: 'Falta revisar', hechas: 'Ya cambiadas', todo: 'Todo lo pendiente' };
  function listaPendientes() {
    const f = filtros.pendientes, ix = indices(), claves = new Map(), ver = f.fecha ? 'hechas' : f.ver;
    const entra = r => ver === 'cambiar' ? (porCambiar(r) || hechoHoy(r)) : ver === 'revisar' ? faltaRevisar(r)
      : ver === 'hechas' ? esHecha(r) && (!f.fecha || r.fecha === f.fecha) : (porCambiar(r) || faltaRevisar(r));
    let l = Object.values(db.ips).filter(r => (!f.sede || r.sedeId === f.sede) && entra(r));
    if (f.sinPuerto) l = l.filter(r => !r.switchId || !r.puerto);
    const clave = r => { let k = claves.get(r.id); if (k === undefined) { const v = db.vlans[r.vlanId]; k = r.sedeId + '|' + String(v ? v.numero : '').padStart(6, '0'); claves.set(r.id, k); } return k; };
    return l.sort((a, b) => { const ka = clave(a), kb = clave(b); return ka < kb ? -1 : ka > kb ? 1 : ix.porIp(a, b); });
  }
  function tablaPendientes() {
    const f = filtros.pendientes, l = listaPendientes(), ed = puedeEditar(), todasSedes = !f.sede;
    const base = Object.values(db.ips).filter(r => !f.sede || r.sedeId === f.sede);
    const cuenta = [[base.filter(porCambiar).length, 'por cambiar'], [base.filter(r => f.ver === 'cambiar' && !f.fecha ? hechoHoy(r) : esHecha(r)).length, f.ver === 'cambiar' && !f.fecha ? 'hechas hoy' : 'ya cambiadas'], [base.filter(faltaRevisar).length, 'por revisar']];
    const filas = l.slice(0, LIMITE_FILAS).map(r => {
      const cambio = porCambiar(r) || esHecha(r), hecho = esHecha(r), v = db.vlans[r.vlanId], motivo = ESTADOS_CON_MOTIVO[r.estado] && !hecho ? motivoDe(r) : '';
      return `<tr class="fila${hecho ? ' hecho' : ''}" data-a="editar" data-rid="${esc(r.id)}"><td>${ed && cambio ? `<input type="checkbox" data-a="cambio-hecho" data-rid="${esc(r.id)}" aria-label="Cambio hecho"${hecho ? ' checked' : ''}>` : ''}</td>
        <td class="mono">${cambio ? `${r.ipAnterior ? esc(r.ipAnterior) + ' → ' : ''}<b${hecho ? '' : ' class="alerta"'}>${esc(r.ip)}</b>` : esc(r.ip)}</td>
        ${todasSedes ? `<td class="suave">${esc((db.sedes[r.sedeId] || {}).nombre || '')}${v ? ' · VLAN ' + esc(v.numero) : ''}</td>` : ''}<td>${estado(r.estado)}</td>
        <td class="ancho">${esc(r.nombre) || faltaSi(r, r.inventario)}</td><td class="suave">${esc(r.departamento) || faltaSi(r, 0)}</td>${celdaCrt(r)}<td class="ancho suave">${hecho ? esc(r.fecha) : esc(motivo)}</td></tr>`;
    }).join('');
    const mas = l.length > LIMITE_FILAS ? `<div class="vacio">Se muestran ${LIMITE_FILAS} de ${num(l.length)}. Elige una sede para ver el resto.</div>` : '';
    return `${cifras(cuenta)}${l.length ? `<table><thead><tr><th></th><th>IP (vieja → nueva)</th>${todasSedes ? '<th>Sede</th>' : ''}<th>Estado</th><th>Equipo</th><th>Departamento</th><th>Switch</th><th>Motivo / fecha</th></tr></thead><tbody>${filas}</tbody></table>${mas}`
      : '<p class="vacio">No hay nada pendiente con estos filtros.</p>'}`;
  }
  function vistaPendientes() {
    const f = filtros.pendientes;
    return `<h1>Pendientes</h1><p class="sub">Lo que falta resolver. En «Falta cambiar IP» marca la casilla cuando el cambio esté hecho: la IP queda «en uso» con la fecha de hoy.</p>
      <div class="herr"><select data-f="sede" aria-label="Sede"><option value="">Todas las sedes</option>${sedesOrdenadas().map(s => `<option value="${esc(s.id)}"${s.id === f.sede ? ' selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select>
        <select data-f="ver" aria-label="Mostrar">${Object.entries(VER_PENDIENTES).map(([k, t]) => `<option value="${k}"${k === f.ver ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <label class="suave" style="display:flex;gap:6px;align-items:center;font-size:14px">Cambiadas el <input type="date" data-f="fecha" value="${esc(f.fecha)}"></label>
        <label style="display:flex;gap:6px;align-items:center;color:var(--texto);font-size:14px"><input type="checkbox" data-f="sinPuerto"${f.sinPuerto ? ' checked' : ''}> Sin switch o puerto</label>
        <button data-a="hoja-cambios">Hoja de trabajo</button></div>
      <div class="tabla-caja" id="tabla">${tablaPendientes()}</div>`;
  }
  function marcarCambio(rid, hecho) {
    if (!exigirEdicion()) return;
    const r = db.ips[rid]; if (!r) return;
    if (hecho) { r.estado = 'en uso'; r.fecha = hoy(); r.motivo = ''; } else { r.estado = 'pendiente'; r.fecha = ''; }
    r.updatedAt = D.ahora();
    anotar(hecho ? 'IP cambiada' : 'Cambio deshecho', r.ip, 'IP anterior: ' + (r.ipAnterior || 'sin dato') + (r.nombre ? ' · ' + r.nombre : ''), r.sedeId);
    persistir(); render();
  }
  async function hojaCambios() {
    let X;
    try { X = await libXlsx(); } catch (e) { return toast('No se pudo cargar el generador de Excel. Recarga la página.', true); }
    const sede = filtros.pendientes.sede, l = Object.values(db.ips).filter(r => porCambiar(r) && (!sede || r.sedeId === sede)).sort(indices().porIp);
    if (!l.length) return toast('No hay cambios pendientes para exportar.', true);
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(l.map(r => { const w = db.switches[r.switchId] || {};
      return { Sede: (db.sedes[r.sedeId] || {}).nombre, 'IP vieja': r.ipAnterior, 'IP nueva': r.ip, VLAN: (db.vlans[r.vlanId] || {}).numero, 'Usuario / equipo': r.nombre, Inventario: r.inventario,
        Departamento: r.departamento, Switch: w.nombre || '', Puerto: r.puerto, CRT: crtDe(w), 'Por qué sigue pendiente': motivoDe(r), Hecho: '' }; })), 'Cambiar IPs');
    X.writeFile(wb, 'cambiar-ips-' + hoy() + '.xlsx');
  }

  /* ---------- por completar ----------
     IPs ocupadas a las que les falta algún dato. No cambian de estado: siguen en uso y lo que falta se ve en rojo hasta que alguien lo llena. */
  const CAMPOS_FALTA = { conexion: 'switch o puerto', tipo: 'tipo de puerto (Fa/Gi)', departamento: 'departamento', equipo: 'usuario o equipo' };
  const faltantes = r => !ocupada(r) ? [] : [(!r.switchId || !r.puerto) && 'conexion', r.puerto && !D.prefijoDe(r.puerto) && 'tipo', !r.departamento && 'departamento', !r.nombre && !r.inventario && 'equipo'].filter(Boolean);
  function listaCompletar() {
    const f = filtros.completar, ix = indices();
    return Object.values(db.ips).filter(r => (!f.sede || r.sedeId === f.sede) && (f.campo ? faltantes(r).includes(f.campo) : faltantes(r).length)).sort(ix.porIp);
  }
  function tablaCompletar() {
    const l = listaCompletar();
    return l.length ? tablaIps(l, !filtros.completar.sede) : '<div class="vacio">Nada por completar con estos filtros. ✓</div>';
  }
  function vistaCompletar() {
    const f = filtros.completar, base = Object.values(db.ips).filter(r => !f.sede || r.sedeId === f.sede);
    const cuenta = k => base.filter(r => faltantes(r).includes(k)).length;
    return `<h1>Por completar</h1><p class="sub">IPs ocupadas a las que les falta algún dato. Siguen en uso (la IP ya está asignada): lo que falta se marca en rojo para llenarlo cuando se pueda. Haz clic en una fila para completarla.</p>
      ${cifras(Object.entries(CAMPOS_FALTA).map(([k, t]) => [cuenta(k), 'sin ' + t]))}
      <div class="herr"><select data-f="sede" aria-label="Sede"><option value="">Todas las sedes</option>${sedesOrdenadas().map(s => `<option value="${esc(s.id)}"${s.id === f.sede ? ' selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select>
        <select data-f="campo" aria-label="Qué falta"><option value="">Cualquier dato</option>${Object.entries(CAMPOS_FALTA).map(([k, t]) => `<option value="${k}"${k === f.campo ? ' selected' : ''}>Falta ${t}</option>`).join('')}</select></div>
      <div class="tabla-caja" id="tabla">${tablaCompletar()}</div>`;
  }

  function vistaSwitches() {
    const bloques = sedesOrdenadas().map(s => {
      const filas = switchesDeSede(s.id).map(w => `<tr class="fila" data-a="ver-switch" data-id="${esc(w.id)}"><td>${esc(w.nombre)}</td><td>${crtDe(w) ? esc(crtDe(w)) : falta('falta')}</td>
        <td class="ancho suave">${esc(textoAreas(w.id))}</td><td class="suave">${esc(TIPO_SW[w.tipoPuertos] || '')}</td><td class="num">${esc(w.cantidad)}</td><td class="num">${ipsDeSwitch(w.id).length}</td>${puedeEditar() ? `<td class="num"><button class="enlace peligro" data-a="eliminar-switch" data-id="${esc(w.id)}" title="Eliminar el switch">Eliminar</button></td>` : ''}</tr>`).join('')
        || '<tr><td colspan="7" class="suave">Sin switches registrados.</td></tr>';
      return `<h2>${esc(s.nombre)}</h2><div class="tabla-caja"><table class="fija">${colSwitch()}<thead><tr><th>Switch</th><th>CRT</th><th>Áreas que atiende</th><th>Tipo de puertos</th><th class="num">Puertos</th><th class="num">IPs conectadas</th>${puedeEditar() ? '<th></th>' : ''}</tr></thead><tbody>${filas}</tbody></table></div>`;
    }).join('');
    return `<h1>Switches</h1><p class="sub">Qué hay conectado en cada puerto. Entra a un switch para ver su mapa de puertos.</p>
      ${bloques || '<p class="suave">Aún no hay sedes.</p>'}`;
  }

  function mapaPuertos(w, conPuerto) {
    const grupos = {};
    conPuerto.forEach(r => {
      const m = r.puerto.match(/^(.*?)(\d+)$/); if (!m) return;
      ((grupos[m[1]] = grupos[m[1]] || {})[+m[2]] = grupos[m[1]][+m[2]] || []).push(r);
    });
    const claves = Object.keys(grupos).sort(D.natural);
    if (!claves.length) return '<p class="suave">Ningún puerto anotado todavía.</p>';
    // La cantidad de puertos del switch solo vale si hay un único grupo (p. ej. todo Gi1/0/…).
    const capacidad = claves.length === 1 && +w.cantidad ? +w.cantidad : 0;
    const fueraDeRango = [];
    const html = claves.map(k => {
      const usados = grupos[k], mayor = Math.max(...Object.keys(usados).map(Number));
      const total = Math.min(Math.max(mayor, capacidad), 200);
      let celdas = '';
      for (let i = 1; i <= total; i++) {
        const l = usados[i];
        if (!l) {
          celdas += `<span class="pto libre-p" title="${esc(k + i)} · sin datos">${i}</span>`;
          continue;
        }
        const fuera = capacidad && i > capacidad;
        if (fuera) fueraDeRango.push(k + i);
        const clase = fuera ? 'fuera' : l.length > 1 ? 'doble' : 'usado';
        const quienes = l.map(r => r.ip + (r.nombre ? ' ' + r.nombre : r.inventario ? ' ' + r.inventario : '')).join(' | ');
        const aviso = fuera ? ` · este switch tiene ${capacidad} puertos` : '';
        celdas += `<span class="pto ${clase}" data-a="editar" data-rid="${esc(l[0].id)}"
          title="${esc(k + i)} · ${esc(quienes)}${aviso}">${i}</span>`;
      }
      const titulo = esc(D.nombreLargoPuerto(k.replace(/\/$/, '')) || 'Puertos');
      return `<div><b class="mono">${titulo}</b><div class="puertos">${celdas}</div></div>`;
    }).join('');
    const avisoFuera = fueraDeRango.length
      ? `<p class="falta-aviso">${fueraDeRango.length === 1 ? 'Hay 1 puerto anotado' : `Hay ${fueraDeRango.length} puertos anotados`}
        por encima de los ${capacidad} que tiene este switch (${esc(fueraDeRango.join(', '))}).
        Revisa si el puerto está mal escrito o si la cantidad de puertos del switch es otra.</p>`
      : '';
    return html + avisoFuera + `<p class="leyenda-p">Lleno: ocupado · Rayado: más de una IP en el mismo puerto ·
      Rojo: puerto que el switch no tiene · Punteado: sin datos. Haz clic en un puerto ocupado para ver o editar la IP.</p>`;
  }
  function vistaSwitch() {
    const w = db.switches[ruta.id];
    if (!w) return '<p>No existe ese switch. <a href="#/mapa/switches">Volver</a></p>';
    const l = ipsDeSwitch(w.id), conPuerto = l.filter(r => r.puerto).sort((a, b) => D.natural(a.puerto, b.puerto)), sinPuerto = l.filter(r => !r.puerto);
    const cuenta = {};
    conPuerto.forEach(r => { cuenta[r.puerto] = (cuenta[r.puerto] || 0) + 1; });
    const fila = (r, marca) => {
      const v = db.vlans[r.vlanId];
      return `<tr class="fila" data-a="editar" data-rid="${esc(r.id)}"><td class="mono" title="${esc(D.nombreLargoPuerto(r.puerto))}">${esc(r.puerto)}${marca && cuenta[r.puerto] > 1 ? ` <span class="alerta">${cuenta[r.puerto]} IPs</span>` : ''}</td>
        <td class="mono">${esc(r.ip)}</td><td>${estado(r.estado)}</td><td class="ancho">${esc(r.nombre)}</td><td class="mono">${esc(r.inventario)}</td><td class="suave">${v ? 'VLAN ' + esc(v.numero) : ''}</td></tr>`;
    };
    const cab = '<thead><tr><th>Puerto</th><th>IP</th><th>Estado</th><th>Equipo</th><th>Inventario</th><th>VLAN</th></tr></thead>';
    const areas = textoAreas(w.id);
    const datos = [crtDe(w) ? 'CRT: ' + crtDe(w) : 'Sin CRT registrado', areas ? 'Atiende: ' + areas : '', TIPO_SW[w.tipoPuertos] ? 'Puertos: ' + TIPO_SW[w.tipoPuertos] : '',
      w.cantidad ? w.cantidad + ' puertos' : '', w.modelo ? 'Modelo ' + w.modelo : '', w.ipGestion ? 'IP de gestión ' + w.ipGestion : ''].filter(Boolean);
    return `${navMapa(`<a href="#/mapa/switches">Switches</a> › ${esc((db.sedes[w.sedeId] || {}).nombre)}`)}
      <h1>${esc(w.nombre)}</h1><p class="sub">${l.length} IPs conectadas<br>${esc(datos.join(' · '))}</p>
      <div class="herr"><a href="#/comandos/configurar/${encodeURIComponent(w.id)}"><button type="button">Generar configuración</button></a>${puedeEditar() ? `<button data-a="editar-switch" data-id="${esc(w.id)}">Editar</button><button class="peligro" data-a="eliminar-switch" data-id="${esc(w.id)}">Eliminar</button>` : ''}</div>
      <h2>Mapa de puertos</h2>${mapaPuertos(w, conPuerto)}
      <h2>Detalle</h2><div class="tabla-caja"><table>${cab}<tbody>${conPuerto.map(r => fila(r, true)).join('') || '<tr><td colspan="6" class="suave">Ningún puerto anotado.</td></tr>'}</tbody></table></div>
      ${sinPuerto.length ? `<h2>Sin puerto anotado (${sinPuerto.length})</h2><div class="tabla-caja"><table>${cab}<tbody>${sinPuerto.map(r => fila(r, false)).join('')}</tbody></table></div>` : ''}`;
  }

  function vistaHistorial() {
    return `<h1>Historial</h1><p class="sub">Qué se ha hecho y quién lo hizo. Cada cambio queda anotado con la cuenta de quien entró; no se puede escribir a mano.</p>
      <div id="resumen-act"><span class="suave">Cargando…</span></div>
      <div class="herr"><input type="search" data-f="q" placeholder="Filtrar" value="${esc(filtros.historial.q)}" aria-label="Filtrar la actividad">
        ${filtros.historial.por ? `<button class="enlace" data-a="quitar-por">Mostrando solo ${esc(filtros.historial.por)} · quitar filtro</button>` : ''}</div>
      <div class="tabla-caja" id="tabla"><div class="vacio">Cargando…</div></div>`;
  }
  let esperaHist;
  async function cargarHistorial() {
    const f = filtros.historial, qs = new URLSearchParams({ limite: '300' });
    if (f.q) qs.set('q', f.q);
    if (f.por) qs.set('por', f.por);
    let r;
    try {
      r = await Api.llamar('GET', 'historial?' + qs);
    } catch (e) {
      if (ruta.vista === 'historial') {
        Plat.errorCarga($('#tabla'), e, cargarHistorial);
        const res = $('#resumen-act'); if (res) res.innerHTML = '';
      }
      return;
    }
    if (ruta.vista !== 'historial') return;
    const res = $('#resumen-act'), tab = $('#tabla');
    if (res) res.innerHTML = r.resumen.length ? `<div class="tabla-caja"><table><thead><tr><th>Persona</th><th class="num">Últimos 7 días</th><th class="num">Últimos 30 días</th><th class="num">Total</th></tr></thead><tbody>${r.resumen.map(x =>
      `<tr class="fila" data-a="filtrar-por" data-por="${esc(x.por)}"><td>${esc(x.por)}</td><td class="num">${x.s7}</td><td class="num">${x.s30}</td><td class="num">${x.total}</td></tr>`).join('')}</tbody></table></div>
      <p class="ayuda">Clic en una persona para ver solo sus cambios. No cuenta las importaciones.</p>` : '<span class="suave">Sin movimientos todavía.</span>';
    if (tab) tab.innerHTML = r.items.length ? `<table><thead><tr><th>Cuándo</th><th>Quién</th><th>Acción</th><th>Sede</th><th>IP</th><th>Detalle</th></tr></thead><tbody>${r.items.map(h =>
      `<tr><td class="suave">${esc(fechaCorta(h.t))}</td><td>${esc(h.por)}</td><td>${esc(h.accion)}</td><td>${esc((db.sedes[h.sede] || {}).nombre || '')}</td><td class="mono">${esc(h.ip)}</td><td class="ancho suave">${esc(detalleLimpio(h.detalle))}</td></tr>`).join('')}</tbody></table>` : '<div class="vacio">Sin resultados.</div>';
    Plat.revisarBarraH();
  }

  function vistaDatos() {
    const ed = puedeEditar();
    let imp = '';
    if (importacion) {
      const d = importacion.datos;
      const filas = Object.values(d.sedes).map(s => {
        const vs = Object.values(d.vlans).filter(v => v.sedeId === s.id), ips = Object.values(d.ips).filter(r => r.sedeId === s.id);
        return `<tr><td>${esc(s.nombre)}</td><td class="num">${vs.length}</td><td class="num">${ips.length}</td><td class="num">${ips.filter(r => r.estado === 'en uso').length}</td></tr>`;
      }).join('');
      imp = `<div class="caja"><h2>Vista previa de la importación</h2>
        <div class="tabla-caja"><table><thead><tr><th>Sede</th><th class="num">VLANs</th><th class="num">IPs</th><th class="num">En uso</th></tr></thead><tbody>${filas}</tbody></table></div>
        <h2>Avisos (${importacion.avisos.length})</h2>${importacion.avisos.length ? `<pre>${esc(importacion.avisos.join('\n'))}</pre>` : '<p class="suave">Sin avisos.</p>'}
        <div class="herr"><button class="primario" data-a="confirmar-excel" data-modo="nuevos">Importar nuevas</button>
        ${esAdmin() ? '<button data-a="confirmar-excel" data-modo="reemplazar">Importar y reemplazar</button>' : ''}
        <button data-a="cancelar-excel">Cancelar</button></div></div>`;
    }
    const sin = !!(window.RedCampo && window.RedCampo.sinServidor);   // modo campo: importar y respaldar necesitan el servidor
    return `<h1>Importar y exportar</h1><p class="sub">${num(Object.keys(db.ips).length)} direcciones guardadas en el servidor. Se hace un respaldo automático cada día (se guardan los últimos 30).</p>
      ${sin ? '<div class="caja"><h2>Sin conexión</h2><p class="suave">Importar desde Excel y los respaldos completos necesitan conexión con el servidor. Vuelve a la red de la empresa para usarlos. Exportar sí funciona.</p></div>' : ''}
      ${ed && !sin ? `<div class="caja"><h2>Importar desde Excel</h2>
        <p class="suave">Elige uno o varios archivos «Direccionamiento IP …xlsx». Antes de guardar verás un resumen y los avisos. El nombre del archivo da el nombre de la sede.</p>
        <label class="boton-archivo primario">Elegir archivos Excel
          <input type="file" id="archivo-excel" accept=".xlsx,.xls" multiple></label></div>${imp}` : ''}
      <div class="caja"><h2>Exportar</h2><p class="suave">Excel para trabajar con los datos; PDF para imprimir o enviar un informe.</p>
        <button class="${ed ? '' : 'primario'}" data-a="exportar" data-alcance="todo" data-id="">Exportar todo</button></div>
      ${esAdmin() && !sin ? `<div class="caja"><h2>Respaldo</h2>
        <p class="suave">Una copia completa de los datos. Contiene nombres de personas y datos de la red: guárdala en un lugar seguro.</p>
        <button class="primario" data-a="respaldo">Descargar respaldo</button>
        <p class="suave separado">Restaurar o combinar un respaldo (.json)</p>
        <label class="boton-archivo">Elegir respaldo
          <input type="file" id="archivo-json" accept=".json,application/json"></label>
        <div class="ayuda">Combinar no borra nada: añade lo que falte y deja el cambio más reciente de cada IP.</div></div>` : ''}`;
  }

  /* ---------- «Volver a …», igual que en el Gestor de documentos ----------
     Cada paso del historial del navegador guarda de qué pantalla del Mapa se vino (history.state.mapaDesde), así que
     también sirve con «atrás» y «adelante». Si se entró directo (enlace, recarga o desde otro módulo), sube un nivel. */
  let hashAnterior = null, desdeAnterior = null, volviendo = false;
  const posiciones = {};   // pantalla → hasta dónde se había bajado, para volver al mismo punto de la lista
  window.addEventListener('scroll', () => { if (enMapa()) posiciones[location.hash] = window.scrollY; }, { passive: true });
  window.addEventListener('hashchange', () => { if (!enMapa()) hashAnterior = desdeAnterior = null; });
  function anotarPaso() {
    if (location.hash === hashAnterior) return;   // repintar la misma pantalla no es un paso nuevo
    const estado = history.state || {};
    if (!('mapaDesde' in estado)) {
      // seguir escribiendo en el buscador es el mismo paso: se recuerda de dónde se vino antes de buscar
      const buscando = hashAnterior && partes(hashAnterior).vista === 'buscar' && partes(location.hash).vista === 'buscar';
      try {
        history.replaceState(Object.assign({}, estado, { mapaDesde: buscando ? desdeAnterior : hashAnterior }), '');
      } catch (e) { /* sin historial: «Volver» sube un nivel */ }
    }
    desdeAnterior = (history.state || {}).mapaDesde || null;
    hashAnterior = location.hash;
  }
  function partes(hash) {
    const resto = hash.replace(/^#\/?mapa\/?/, ''), i = resto.indexOf('/');
    return i < 0 ? { vista: resto, id: '' } : { vista: resto.slice(0, i), id: resto.slice(i + 1) };
  }
  function existe(hash) {   // una sede, VLAN o switch que se borró ya no es un buen sitio al que volver
    const p = partes(hash), col = { sede: db.sedes, vlan: db.vlans, switch: db.switches }[p.vista];
    return !col || !!col[p.id];
  }
  function pantallaDeArriba() {
    if (ruta.vista === 'sede') return '#/mapa';
    if (ruta.vista === 'vlan') { const v = db.vlans[ruta.id]; return v ? '#/mapa/sede/' + v.sedeId : '#/mapa'; }
    if (ruta.vista === 'switch') return '#/mapa/switches';
    return null;
  }
  function destinoVolver() {
    const desde = history.state && history.state.mapaDesde;
    if (desde && desde !== location.hash && existe(desde)) return { hash: desde, atras: true };
    const arriba = pantallaDeArriba();
    return arriba ? { hash: arriba, atras: false } : null;
  }
  function nombrePantalla(hash) {
    const p = partes(hash);
    if (p.vista === 'vlan') { const v = db.vlans[p.id]; return v ? 'VLAN ' + v.numero : 'la VLAN'; }
    if (p.vista === 'buscar') return 'los resultados';
    return titulo(p.id ? p.vista + '/' + p.id : p.vista) || 'Sedes';
  }
  // La fila de arriba de las pantallas de detalle: «Volver a …» y el camino (migas).
  function navMapa(migas) {
    const v = destinoVolver();
    const boton = v ? Plat.botonVolver(nombrePantalla(v.hash), 'mapa-volver') : '';
    if (!boton && !migas) return '';
    return `<nav class="doc-nav" aria-label="Navegación">${boton}${migas ? `<div class="migas">${migas}</div>` : ''}</nav>`;
  }

  /* ---------- ruteo y pintado ---------- */
  function leerRuta() {
    const h = (location.hash || '').replace(/^#\/?mapa\/?/, ''), i = h.indexOf('/');
    ruta = i < 0 ? { vista: h, id: '' } : { vista: h.slice(0, i), id: h.slice(i + 1) };
    if (ruta.vista === 'revisar' || ruta.vista === 'cambios') { ruta.vista = 'pendientes'; ruta.id = ''; history.replaceState(null, '', '#/mapa/pendientes'); } // enlaces viejos
    if (ruta.vista === 'captura') { ruta.vista = 'vlan'; history.replaceState(null, '', '#/mapa/vlan/' + ruta.id); } // enlaces viejos
  }
  const VISTAS = { '': vistaInicio, sede: vistaSede, vlan: vistaVlan, buscar: vistaBuscar, pendientes: vistaPendientes, switches: vistaSwitches, switch: vistaSwitch, historial: vistaHistorial, datos: vistaDatos, completar: vistaCompletar };
  function render(arriba) {
    if (!yo) return;
    if (!enMapa()) return Plat.alCambiarDatos();     // otra pantalla de la plataforma: que ella decida si repinta
    leerRuta();
    anotarPaso();
    idx = null;                                       // los datos pudieron cambiar: se rehacen los índices
    // Al repintar la misma pantalla (después de guardar, cerrar una ventana o llegar cambios de otros) se queda donde estabas;
    // solo al entrar a otra pantalla se vuelve arriba.
    const t0 = $('#tabla'), pos = !arriba && t0 ? [t0.scrollTop, t0.scrollLeft] : null, y = window.scrollY;
    try { $('#vista').innerHTML = (VISTAS[ruta.vista] || vistaInicio)(); }
    catch (e) { console.error(e); $('#vista').innerHTML = '<p>Ocurrió un error al mostrar esta pantalla. Prueba recargar la página.</p>'; }
    if (ruta.vista === 'historial') cargarHistorial();
    if (volviendo) {   // «Volver»: al mismo punto de la lista, con el teclado en el botón si la pantalla lo tiene
      volviendo = false;
      window.scrollTo(0, posiciones[location.hash] || 0);
      const b = $('[data-a="mapa-volver"]'); if (b) b.focus({ preventScroll: true });
    } else if (arriba) window.scrollTo(0, 0);
    else {
      const t1 = $('#tabla');
      if (t1 && pos) { t1.scrollTop = pos[0]; t1.scrollLeft = pos[1]; }
      window.scrollTo(0, y);
    }
    Plat.pintarMarco();
  }
  function pintarTabla() {
    const t = $('#tabla'); if (!t) return;
    if (ruta.vista === 'vlan') t.innerHTML = tablaIps(listaVlan(), false);
    else if (ruta.vista === 'pendientes') t.innerHTML = tablaPendientes();
    else if (ruta.vista === 'completar') t.innerHTML = tablaCompletar();
    else if (ruta.vista === 'historial') { clearTimeout(esperaHist); esperaHist = setTimeout(cargarHistorial, 300); }
    Plat.revisarBarraH();
  }

  /* ---------- ventanas (modales) ---------- */
  function modalEditar(rid) {
    const r = db.ips[rid]; if (!r) return;
    const ed = puedeEditar(), sws = switchesDeSede(r.sedeId), v = db.vlans[r.vlanId];
    const deps = [...new Set(ipsVlan(r.vlanId).map(x => x.departamento).filter(Boolean))];
    const pref = D.prefijoDe(r.puerto), numero = r.puerto.slice(pref.length);
    abrir(`<h2>${esc(r.ip)} <span class="suave" style="font-size:14px;font-weight:400">${esc((db.sedes[r.sedeId] || {}).nombre)} · VLAN ${esc(v ? v.numero : '')}</span></h2>
      <form id="form-ip" data-rid="${esc(r.id)}"><fieldset${ed ? '' : ' disabled'}><div class="campos">
        <label>IP vieja (antes del cambio)<input name="ipAnterior" value="${esc(r.ipAnterior)}" placeholder="La que tiene hoy"><div class="ayuda">Anótala durante el mapeo. Esta IP (${esc(r.ip)}) es la nueva; mientras falte el cambio, deja el estado en «pendiente».</div></label>
        <label>Estado<select name="estado">${opciones(D.ESTADOS, r.estado)}</select></label>
        <label class="todo">Usuario o descripción del equipo<input name="nombre" value="${esc(r.nombre)}"${faltaCampo(r, r.nombre || r.inventario)} placeholder="Nombre de la persona, o ‘Impresora HP’…"></label>
        <label>Número de inventario<input name="inventario" value="${esc(r.inventario)}" placeholder="1190-1234"><div class="ayuda">Úsalo si el equipo no está a nombre de una persona.</div></label>
        <label>Tipo de equipo<select name="tipo">${opciones(D.TIPOS, r.tipo)}</select></label>
        <label>Departamento<input name="departamento" value="${esc(r.departamento)}"${faltaCampo(r, r.departamento)} list="deps"><datalist id="deps">${deps.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>
        <label>Responsable (si es otra persona)<input name="responsable" value="${esc(r.responsable)}"></label>
        <label>Fecha del cambio<input type="date" name="fecha" value="${esc(r.fecha)}"></label>
        <label class="todo" id="caja-motivo"${ESTADOS_CON_MOTIVO[r.estado] ? '' : ' hidden'}><span>${esc(ESTADOS_CON_MOTIVO[r.estado] || '')}</span><input name="motivo" value="${esc(motivoDe(r))}" placeholder="Escribe el motivo"></label>
        <label>Switch<input name="switchNombre" value="${esc((db.switches[r.switchId] || {}).nombre || '')}"${faltaCampo(r, r.switchId)} placeholder="SW-01" list="lista-sw" autocomplete="off"><datalist id="lista-sw">${sws.map(w => `<option value="${esc(w.nombre)}" label="${esc(crtDe(w) ? 'CRT ' + crtDe(w) : 'sin CRT')}">`).join('')}</datalist></label>
        <label>CRT<input name="crt" value="${esc(crtDe(db.switches[r.switchId]))}" placeholder="Ej. OFC-PB" list="lista-crt" autocomplete="off"><datalist id="lista-crt">${[...new Set(Object.values(db.switches).map(crtDe).filter(Boolean))].map(u => `<option value="${esc(u)}">`).join('')}</datalist><div class="ayuda">Nombre del CRT donde está el switch, como está rotulado (ej. OFC-PB, ADM-SOP). Es del switch: vale para todas sus IPs.</div></label>
        <label>Puerto<div class="campos" style="grid-template-columns:110px 1fr;gap:6px"><select name="prefijo" aria-label="Tipo de puerto"${r.puerto && !pref && ocupada(r) ? ' class="falta-campo"' : ''}><option value="">—</option>${D.TIPOS_PUERTO.map(t => `<option value="${t.pref}"${t.pref === pref ? ' selected' : ''}>${t.pref} · ${t.nombre.replace('Ethernet', '')}</option>`).join('')}</select>
          <input name="puertoNum" value="${esc(numero)}"${faltaCampo(r, r.puerto)} placeholder="${ejemploPuerto(pref)}" aria-label="Número de puerto"></div>
          <div class="ayuda">Fa = FastEthernet (100 Mb) · Gi = GigabitEthernet (1 Gb). Escríbelo como está en el equipo, por ejemplo: Fa → <b>0/9</b> · Gi → <b>1/0/3</b> o <b>0/1</b>.</div></label>
        <label class="todo">Nota<textarea name="nota">${esc(r.nota)}</textarea></label>
        ${r.puertoCrudo ? `<div class="todo ayuda">Texto original del Excel en switch/puerto: <b>${esc(r.puertoCrudo)}</b></div>` : ''}
      </div></fieldset>
      <div class="pie-modal">${ed ? `<button type="button" class="peligro izq" data-a="liberar" data-rid="${esc(r.id)}">Liberar</button>` : ''}
        <button type="button" data-a="cerrar">${ed ? 'Cancelar' : 'Cerrar'}</button>${ed && r.estado === 'pendiente' ? '<button type="button" data-a="marcar-hecho">Cambio hecho</button>' : ''}${ed ? '<button type="button" data-a="guardar-siguiente">Guardar y siguiente</button><button class="primario" type="submit">Guardar</button>' : ''}</div></form>
      ${comandosDePuerto(r)}
      <div class="nota-hist" id="hist-ip"></div>`);
    if (ed) { const n = $('#form-ip [name=nombre]'); if (n) n.focus(); }
    cargarHistIp(r);
  }
  async function cargarHistIp(r0) {
    try {
      const r = await Api.llamar('GET', 'historial?limite=5&ip=' + encodeURIComponent(r0.ip) + '&sede=' + encodeURIComponent(r0.sedeId));
      const caja = $('#hist-ip'); if (!caja) return;
      caja.innerHTML = r.items.length ? '<b>Últimos cambios de esta IP</b>' + r.items.map(h => `<div>${esc(fechaCorta(h.t))} · ${esc(h.por)} · ${esc(h.accion)}${h.detalle ? ' — ' + esc(h.detalle.slice(0, 160)) : ''}</div>`).join('') : '';
    } catch (e) { /* sin historial disponible */ }
  }

  /* Calcula qué cambiaría al guardar una IP y qué avisos hay; no modifica nada. */
  function prepararEdicion(rid, f) {
    const r = db.ips[rid], nuevo = Object.assign({}, r), avisos = [], cambios = [];
    ['estado', 'tipo', 'nombre', 'inventario', 'departamento', 'ipAnterior', 'motivo', 'responsable', 'fecha', 'nota'].forEach(k => { if (f[k] !== undefined) nuevo[k] = String(f[k]).trim(); });
    if (f.switchId !== undefined) nuevo.switchId = f.switchId;
    if (!ESTADOS_CON_MOTIVO[nuevo.estado]) nuevo.motivo = '';
    if (f.puertoNum !== undefined) nuevo.puerto = D.armarPuerto(f.prefijo, f.puertoNum);
    if ((r.estado === 'libre' || r.estado === 'sin revisar') && nuevo.estado === r.estado && (nuevo.nombre || nuevo.inventario)) nuevo.estado = 'en uso';
    if (nuevo.inventario && nuevo.inventario !== r.inventario) {
      const otro = Object.values(db.ips).find(x => x.id !== rid && x.inventario === nuevo.inventario);
      if (otro) avisos.push('El inventario ' + nuevo.inventario + ' ya está en la IP ' + otro.ip + ' (' + ((db.sedes[otro.sedeId] || {}).nombre || '') + ').');
    }
    if (nuevo.switchId && nuevo.puerto && (nuevo.switchId !== r.switchId || nuevo.puerto !== r.puerto)) {
      const otro = ipsDeSwitch(nuevo.switchId).find(x => x.id !== rid && x.puerto === nuevo.puerto);
      if (otro) avisos.push('Ese puerto ya lo usa la IP ' + otro.ip + ' (es normal si hay un teléfono y una PC en el mismo puerto).');
    }
    const sw = db.switches[nuevo.switchId], tp = sw ? sw.tipoPuertos : '';
    const pref = D.prefijoDe(nuevo.puerto);
    if ((tp === 'Fa' || tp === 'Gi') && pref && pref !== tp && (nuevo.puerto !== r.puerto || nuevo.switchId !== r.switchId))
      avisos.push('Este switch está registrado como ' + (tp === 'Fa' ? 'FastEthernet (Fa)' : 'GigabitEthernet (Gi)') + ' y el puerto es ' + pref + '.');
    const parteNum = nuevo.puerto.slice(pref.length);
    if (parteNum && nuevo.puerto !== r.puerto && !/^\d+(\/\d+)*$/.test(parteNum)) avisos.push('El puerto «' + parteNum + '» no parece un número de puerto. Ejemplos: 0/9, 1/0/3.');
    ['estado', 'tipo', 'nombre', 'inventario', 'departamento', 'switchId', 'puerto', 'ipAnterior', 'motivo', 'responsable', 'fecha', 'nota'].forEach(k => {
      if (nuevo[k] !== (k === 'motivo' ? motivoDe(r) : r[k])) {
        const ver = x => (k === 'switchId' ? ((db.switches[x] || {}).nombre || '') : x);
        const antes = ver(k === 'motivo' ? motivoDe(r) : r[k]);
        cambios.push((k === 'switchId' ? 'switch' : k) + ': ' + valorHist(antes) + ' → ' + valorHist(ver(nuevo[k])));
      }
    });
    return { nuevo, cambios, avisos };
  }
  function aplicarEdicion(rid, p) {
    if (p.nuevo.switchId && p.nuevo.puerto) p.nuevo.puertoCrudo = '';
    p.nuevo.updatedAt = D.ahora();
    db.ips[rid] = p.nuevo;
    anotar('Editada', p.nuevo.ip, p.cambios.join(' · '), p.nuevo.sedeId);
    persistir();
  }

  function guardarEdicion(form) {
    if (!exigirEdicion()) return;
    const rid = form.dataset.rid, r = db.ips[rid], f = Object.fromEntries(new FormData(form));
    const quiereSiguiente = form.dataset.siguiente === '1'; form.dataset.siguiente = '';
    let sig = null; // la IP que sigue en la lista que se está viendo (se calcula antes de guardar)
    if (quiereSiguiente) { const l = ruta.vista === 'vlan' && ruta.id === r.vlanId ? listaVlan() : ipsVlan(r.vlanId); sig = l[l.findIndex(x => x.id === rid) + 1] || null; }
    const avanzar = () => { if (sig) modalEditar(sig.id); else { cerrar(); toast('Esa era la última IP de la lista.'); } };
    const nombreSw = D.nombreSwitch(f.switchNombre), crt = D.normalizarCrt(f.crt);
    if (!nombreSw) f.switchId = '';
    else {
      // El switch es su nombre + su CRT. Si solo hay uno con ese nombre, es ese (y si cambias el CRT, se le cambia a él).
      const mismos = switchesDeSede(r.sedeId).filter(w => w.nombre === nombreSw);
      const igual = mismos.length === 1 ? mismos[0] : mismos.find(w => D.normalizarCrt(crtDe(w)) === crt);
      if (igual) f.switchId = igual.id;
      else {
        if (!confirm('El switch ' + nombreSw + (crt ? ' del CRT ' + crt : '') + ' no está registrado en esta sede. ¿Añadirlo?')) return;
        f.switchId = D.crearSwitch(db, r.sedeId, nombreSw, { ubicacion: crt });
        anotar('Switch añadido', '', nombreSw, r.sedeId);
      }
    }
    delete f.switchNombre; delete f.crt;
    // Mismas reglas de mayúsculas que el importador: todo queda uniforme lo escriba quien lo escriba.
    [['nombre', 'nombre'], ['responsable', 'nombre'], ['departamento', 'oracion'], ['motivo', 'primera'], ['nota', 'primera']]
      .forEach(([k, modo]) => { if (f[k] !== undefined) f[k] = D.escritura(f[k], modo); });
    const swCrt = db.switches[f.switchId], crtCambia = !!swCrt && crt !== D.normalizarCrt(crtDe(swCrt));
    const p = prepararEdicion(rid, f);
    if (!p.cambios.length && !crtCambia) { if (quiereSiguiente) return avanzar(); cerrar(); return toast('Sin cambios.'); }
    if (p.avisos.length && !confirm(p.avisos.join('\n') + '\n\n¿Guardar igual?')) return;
    if (crtCambia) { anotar('CRT editado', '', swCrt.nombre + ': ' + valorHist(crtDe(swCrt)) + ' → ' + valorHist(crt), r.sedeId); swCrt.ubicacion = crt; swCrt.descripcion = ''; }
    if (p.cambios.length) aplicarEdicion(rid, p); else persistir();
    render(); toast('Guardado: ' + r.ip);
    if (quiereSiguiente) avanzar(); else cerrar();
  }

  function modalSede(id) {
    const s = id ? db.sedes[id] : null;
    abrir(`<h2>${s ? 'Renombrar sede' : 'Añadir sede'}</h2><form id="form-sede" data-id="${esc(id || '')}"><label>Nombre de la sede<input name="nombre" required value="${esc(s ? s.nombre : '')}" placeholder="Ej. Norte"></label>
      ${s ? '' : '<div class="ayuda">Solo el nombre. Después, dentro de la sede, agregas sus VLANs y switches.</div>'}
      <div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">${s ? 'Guardar' : 'Añadir'}</button></div></form>`);
  }
  function modalNuevaVlan(vlan, sedeFija) {
    const sedes = sedesOrdenadas();
    if (!sedes.length) return toast('Primero crea una sede.', true);
    const v = vlan ? db.vlans[vlan] : null;
    abrir(`<h2>${v ? 'Editar VLAN' : 'Añadir VLAN'}</h2><form id="form-vlan" data-id="${esc(v ? v.id : '')}"><div class="campos">
      <label>Sede<select name="sedeId"${v ? ' disabled' : ''}>${sedes.map(s => `<option value="${esc(s.id)}"${(v ? v.sedeId : sedeFija) === s.id ? ' selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
      <label>Número de VLAN<input name="numero" required inputmode="numeric" value="${esc(v ? v.numero : '')}"${v ? ' readonly' : ''}></label>
      <label class="todo">Nombre o área${v ? '' : ' (opcional, se puede poner después)'}<input name="nombre" value="${esc(v ? v.nombre : '')}" placeholder="Ej. Tesorería"></label>
      ${v ? '' : `<label class="todo">Red (tres primeros números)<input name="prefijo" required placeholder="10.20.23"><div class="ayuda">Red de 256 direcciones (máscara /24). Se sugiere según el número de VLAN; puedes cambiarla.</div></label>
      <label>Primera IP (último número)<input name="desde" type="number" min="1" max="254" value="3"></label>
      <label>Última IP (último número)<input name="hasta" type="number" min="1" max="254" value="254"></label>
      <div class="todo ayuda" id="prev-vlan"></div>
      <div class="todo ayuda">Lo habitual es empezar en la <b>.3</b>. Si necesitas empezar en la .1 o en otra, cambia el número. La .1, si se incluye, queda reservada como puerta de enlace.</div>`}
      </div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">${v ? 'Guardar' : 'Añadir'}</button></div></form>`);
    if (!v) previsualizarVlan();
  }
  function previsualizarVlan() {
    const f = $('#form-vlan'), p = $('#prev-vlan'); if (!f || !p) return;
    const pf = f.querySelector('[name=prefijo]').value.trim(), a = +f.querySelector('[name=desde]').value, b = +f.querySelector('[name=hasta]').value;
    p.classList.remove('alerta');
    if (!(pf && a >= 1 && b <= 254 && a <= b)) { p.textContent = 'Completa la red y el rango de IPs.'; return; }
    const sid = f.querySelector('[name=sedeId]').value, ocupadas = [];
    for (let i = a; i <= b; i++) if (db.ips[D.claveIp(sid, pf + '.' + i)]) ocupadas.push(pf + '.' + i);
    if (ocupadas.length) {
      const ov = db.vlans[db.ips[D.claveIp(sid, ocupadas[0])].vlanId];
      p.classList.add('alerta');
      p.textContent = ocupadas.length + ' de esas IPs ya existen en esta misma sede (por ejemplo ' + ocupadas[0] + ', VLAN ' + (ov ? ov.numero : '?') + '). Dentro de una sede no se pueden repetir: cambia la red o el rango.';
    } else p.textContent = 'Se crearán ' + (b - a + 1) + ' IPs: de ' + pf + '.' + a + ' a ' + pf + '.' + b;
  }
  function modalNuevaIp() {
    const v = db.vlans[ruta.id]; if (!v) return;
    const base = v.subred.replace('.0/24', '.');
    abrir(`<h2>Añadir IPs a VLAN ${esc(v.numero)}</h2><form id="form-nueva-ip"><label>Una IP o un rango<input name="ip" required placeholder="${esc(base)}25  o  ${esc(base)}25-40"><div class="ayuda">Para un rango escribe la primera IP, un guion y el último número.</div></label>
      <div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Añadir</button></div></form>`);
  }
  function modalSwitch(id) {
    const w = db.switches[id]; if (!w) return;
    const otros = switchesDeSede(w.sedeId).filter(x => x.id !== w.id);
    abrir(`<h2>Editar switch</h2><form id="form-switch" data-id="${esc(id)}"><div class="campos">
      <label>Nombre del switch<input name="nombre" required value="${esc(w ? w.nombre : '')}" placeholder="SW07"><div class="ayuda">Como se llama en el equipo o en el rótulo.</div></label>
      <label>Nombre del CRT<input name="ubicacion" value="${esc(crtDe(w))}" placeholder="Ej. OFC-PB" list="ubic-sw"><div class="ayuda">El nombre del CRT donde está el switch, como está rotulado. Puede atender áreas distintas a las del CRT.</div></label>
      <datalist id="ubic-sw">${[...new Set(Object.values(db.switches).map(crtDe).filter(Boolean))].map(u => `<option value="${esc(u)}">`).join('')}</datalist>
      <label>Tipo de puertos<select name="tipoPuertos">${Object.entries(TIPO_SW).map(([k, t]) => `<option value="${k}"${w && w.tipoPuertos === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <div class="ayuda">Fa = FastEthernet (100 Mb) · Gi = GigabitEthernet (1 Gb). Ayuda a elegir el tipo al anotar puertos y avisa si no coincide.</div></label>
      <label>Cantidad de puertos<input name="cantidad" type="number" min="0" max="200" value="${esc(w ? w.cantidad : '')}" placeholder="24"></label>
      <label>Modelo<input name="modelo" value="${esc(w ? w.modelo : '')}" placeholder="Ej. Cisco 2960"></label>
      <label>IP de gestión<input name="ipGestion" value="${esc(w ? w.ipGestion : '')}" placeholder="10.20.100.5"></label>
      ${w && otros.length ? `<label class="todo">…o fusionar con otro switch de esta sede<select name="fusionar"><option value="">(no fusionar)</option>${otros.map(o => `<option value="${esc(o.id)}">${esc(o.nombre)}</option>`).join('')}</select>
        <div class="ayuda">Útil cuando el mismo switch quedó escrito de dos maneras. Todas sus IPs pasan al switch elegido.</div></label>` : ''}
      </div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Guardar</button></div></form>`);
  }
  /* ---------- entrada al módulo ---------- */
  async function preparar(u) {
    yo = u;
    // Modo campo: o se trabaja con la copia de este equipo (sin conexión) o se envían primero los cambios que quedaron sin enviar.
    const previo = window.RedCampo && window.RedCampo.tomarPrevio();
    if (previo) {
      Sync.restaurar(previo.estado);
      window.RedCampo.porEnviar = Sync.pendientes();      // la plataforma avisa cuando todo eso llegue al servidor
      if (previo.enviar || Sync.sucio) Sync.guardar().catch(() => {});
    } else await Sync.cargar();
    Sync.iniciarSondeo(8000);
    if (!previo) Sync.setEstado('ok');
  }
  function detener() { Sync.detener(); yo = null; }

  /* ---------- formularios ---------- */
  async function enviar(form) {
    const f = Object.fromEntries(new FormData(form));
    try {
      switch (form.id) {
        case 'form-ip': return guardarEdicion(form);
        case 'form-exportar': {
          cerrar();
          const libres = f.libres === 'on', al = form.dataset.alcance, id = form.dataset.id;
          return f.formato === 'pdf' ? exportarPdf(al, id, libres) : await exportarExcel(al, id, libres);
        }
        case 'form-sede': return formSede(form, f);
        case 'form-vlan': return formVlan(form, f);
        case 'form-nueva-ip': return formNuevaIp(f);
        case 'form-switch': return guardarSwitch(form, f);
      }
    } catch (e) { errorForm(form, e.message); }
  }
  function formSede(form, f) {
    if (!exigirEdicion()) return;
    if (form.dataset.id) {
      const s = db.sedes[form.dataset.id], nuevoNombre = D.escritura(f.nombre, 'nombre');
      if (!nuevoNombre) throw new Error('Escribe un nombre.');
      anotar('Sede renombrada', '', s.nombre + ' → ' + nuevoNombre); s.nombre = nuevoNombre;
      persistir(); cerrar(); return render();
    }
    f.nombre = D.escritura(f.nombre, 'nombre');
    const sid = D.crearSede(db, f.nombre); anotar('Sede creada', '', f.nombre);
    persistir(); cerrar(); location.hash = '#/mapa/sede/' + sid;
    toast('Sede creada. Agrega sus VLANs cuando quieras.');
  }
  function formVlan(form, f) {
    if (!exigirEdicion()) return;
    if (form.dataset.id) {
      const v = db.vlans[form.dataset.id]; v.nombre = D.escritura(f.nombre, 'oracion'); anotar('VLAN editada', '', 'VLAN ' + v.numero + ': ' + v.nombre);
      persistir(); cerrar(); return render();
    }
    f.nombre = D.escritura(f.nombre, 'oracion');
    const id = D.crearVlan(db, f), n = D.ipsDeVlan(db, id).length;
    anotar('VLAN creada', '', 'VLAN ' + f.numero + ' (' + f.prefijo + '.0/24, ' + n + ' IPs)', f.sedeId);
    persistir(); cerrar(); location.hash = '#/mapa/vlan/' + id;
    toast('VLAN creada con ' + n + ' IPs. Haz clic en una IP para llenar sus datos.');
  }
  function formNuevaIp(f) {
    if (!exigirEdicion()) return;
    const v = db.vlans[ruta.id];
    const m = f.ip.trim().match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/);
    if (!m) throw new Error('Escribe una IP (por ejemplo 10.20.40.25) o un rango (10.20.40.25-40).');
    const a = +m[2], b = m[3] ? +m[3] : a, nuevas = [];
    if (b < a || b > 255 || a > 255) throw new Error('El rango no es válido.');
    for (let i = a; i <= b; i++) {
      const ip = m[1] + '.' + i;
      if (!D.ipValida(ip)) throw new Error('La IP ' + ip + ' no es válida.');
      if (!db.ips[D.claveIp(v.sedeId, ip)]) nuevas.push(ip);
    }
    if (!nuevas.length) throw new Error('Esas IPs ya existen en esta sede.');
    nuevas.forEach(ip => { db.ips[D.claveIp(v.sedeId, ip)] = D.nuevaIp(ip, v.id, v.sedeId); });
    anotar('IP agregada', nuevas.length === 1 ? nuevas[0] : '', nuevas.length === 1 ? 'VLAN ' + v.numero : nuevas.length + ' IPs (' + nuevas[0] + ' a ' + nuevas[nuevas.length - 1] + ') en VLAN ' + v.numero, v.sedeId);
    persistir(); cerrar(); render();
    if (nuevas.length === 1) return modalEditar(D.claveIp(v.sedeId, nuevas[0]));
    toast(nuevas.length + ' IPs agregadas' + (nuevas.length < b - a + 1 ? ' (las demás ya existían).' : '.'));
  }
  function guardarSwitch(form, f) {
    if (!exigirEdicion()) return;
    f.nombre = D.nombreSwitch(f.nombre);
    const extra = { descripcion: '', ubicacion: D.normalizarCrt(f.ubicacion), tipoPuertos: f.tipoPuertos, cantidad: f.cantidad ? +f.cantidad : '', modelo: (f.modelo || '').trim(), ipGestion: (f.ipGestion || '').trim() };
    const w = db.switches[form.dataset.id];
    let destino = f.fusionar || '';
    if (!destino) {
      const nid = D.idSwitch(w.sedeId, f.nombre, extra.ubicacion);
      if (nid !== w.id && db.switches[nid]) {
        if (!confirm('Ya existe el switch ' + f.nombre + (extra.ubicacion ? ' del CRT ' + extra.ubicacion : '') + '. ¿Fusionar «' + w.nombre + '» con él?')) return;
        destino = nid;
      } else if (nid !== w.id) {
        db.switches[nid] = Object.assign({ id: nid, sedeId: w.sedeId, nombre: f.nombre.trim() }, extra);
        destino = nid;
      } else Object.assign(w, { nombre: f.nombre.trim() }, extra);
    }
    if (destino) {
      let n = 0;
      Object.values(db.ips).forEach(r => { if (r.switchId === w.id) { r.switchId = destino; r.updatedAt = D.ahora(); n++; } });
      delete db.switches[w.id];
      anotar('Switch fusionado o renombrado', '', w.nombre + ' → ' + db.switches[destino].nombre + ' (' + n + ' IPs)');
      persistir(); cerrar(); return (location.hash = '#/mapa/switch/' + destino);
    }
    anotar('Switch editado', '', w.nombre); persistir(); cerrar(); render();
  }

  /* ---------- importar / exportar ---------- */
  async function leerArchivoExcel(archivos) {
    importacion = { datos: D.vacia(), avisos: [], archivos: [] };
    let X;
    try { X = await libXlsx(); } catch (e) { importacion = null; return toast('No se pudo cargar el lector de Excel. Recarga la página.', true); }
    await Promise.all(archivos.map(a => new Promise(listo => {
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const wb = X.read(rd.result, { type: 'array', cellDates: true });
          const { datos, avisos } = P.parseLibro(X, wb, a.name);
          D.fusionar(importacion.datos, datos, { soloNuevos: true });
          importacion.avisos.push(...avisos); importacion.archivos.push(a.name);
        } catch (e) { importacion.avisos.push(a.name + ': no se pudo leer (' + e.message + ').'); }
        listo();
      };
      rd.onerror = () => { importacion.avisos.push(a.name + ': error al abrir el archivo.'); listo(); };
      rd.readAsArrayBuffer(a);
    })));
    render();
  }
  function confirmarExcel(modo) {
    if (!importacion || !exigirEdicion()) return;
    if (modo === 'reemplazar' && !confirm('Se reemplazarán los datos de las IPs que ya existan con lo que dice el Excel. ¿Continuar?')) return;
    const r = D.fusionar(db, importacion.datos, { soloNuevos: modo !== 'reemplazar' });
    if (modo === 'reemplazar') Object.values(importacion.datos.ips).forEach(n => { n._rev = (db.ips[n.id] || {})._rev; db.ips[n.id] = n; });
    anotar('Importación Excel', '', importacion.archivos.join(', ') + ' — ' + r.ipsNuevas + ' IPs nuevas, ' + r.ipsIgnoradas + ' ya existían');
    importacion = null; persistir(); render();
    toast('Importado: ' + r.ipsNuevas + ' IPs nuevas, ' + r.vlansNuevas + ' VLANs, ' + r.switchesNuevos + ' switches.');
  }
  function leerJson(archivo) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const otro = JSON.parse(rd.result);
        if (!otro || !otro.ips || !otro.vlans) throw new Error('No parece un respaldo de esta página.');
        const r = D.fusionar(db, otro);
        anotar('Importación respaldo', '', archivo.name + ' — ' + r.ipsNuevas + ' IPs nuevas, ' + r.ipsActualizadas + ' actualizadas');
        persistir(); render(); toast('Combinado: ' + r.ipsNuevas + ' IPs nuevas, ' + r.ipsActualizadas + ' actualizadas.');
      } catch (e) { toast('No se pudo importar: ' + e.message, true); }
    };
    rd.readAsText(archivo);
  }
  async function descargarRespaldo() {
    try {
      const r = await Api.llamar('GET', 'respaldo');
      descargar('respaldo-mapa-de-red-' + D.ahora().slice(0, 10) + '.json', JSON.stringify(r), 'application/json');
      toast('Respaldo descargado. Guárdalo en un lugar seguro: contiene datos de la red.');
    } catch (e) { toast(e.message, true); }
  }
  const filaExcel = r => {
    const v = db.vlans[r.vlanId] || {}, w = db.switches[r.switchId] || {};
    return { Sede: (db.sedes[r.sedeId] || {}).nombre, VLAN: v.numero, IP: r.ip, Estado: r.estado, Tipo: r.tipo, 'Usuario / equipo': r.nombre,
      Inventario: r.inventario, Departamento: r.departamento, Switch: w.nombre || '', Puerto: r.puerto,
      'IP anterior': r.ipAnterior, 'Por qué sigue pendiente': r.estado === 'pendiente' ? motivoDe(r) : '', Fecha: r.fecha, Responsable: r.responsable, Nota: r.nota };
  };
  const nombreHoja = s => s.replace(/[\\/?*[\]:]/g, '-').slice(0, 31);
  const esVacia = r => r.estado === 'libre' || (r.estado === 'sin revisar' && !r.nombre && !r.inventario);
  // Qué VLANs y qué filas entran según el alcance elegido (una VLAN, una sede o todo).
  function alcanceDatos(alcance, id, libres) {
    const vlans = (alcance === 'vlan' ? [db.vlans[id]] : alcance === 'sede' ? vlansDeSede(id)
      : Object.values(db.vlans).sort((a, b) => D.natural(a.sedeId, b.sedeId) || D.natural(a.numero, b.numero))).filter(Boolean);
    const sedeIds = new Set(vlans.map(v => v.sedeId));
    const filas = vlans.flatMap(v => ipsVlan(v.id)).filter(r => libres || !esVacia(r));
    const switches = Object.values(db.switches).filter(w => (alcance === 'todo' || sedeIds.has(w.sedeId)) && (alcance !== 'vlan' || filas.some(r => r.switchId === w.id)));
    return { vlans, filas, switches };
  }
  function nombreAlcance(alcance, id) {
    if (alcance === 'vlan') { const v = db.vlans[id]; return (db.sedes[v.sedeId] || {}).nombre + ' - VLAN ' + v.numero; }
    return alcance === 'sede' ? db.sedes[id].nombre : 'Todas las sedes';
  }
  async function exportarExcel(alcance, id, libres) {
    let X;
    try { X = await libXlsx(); } catch (e) { return toast('No se pudo cargar el generador de Excel. Recarga la página.', true); }
    const { vlans, filas, switches } = alcanceDatos(alcance, id, libres), wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(filas.slice().sort(indices().porIp).map(filaExcel)), 'Todo');
    const puertos = filas.filter(r => db.switches[r.switchId]).map(r => ({ Sede: (db.sedes[r.sedeId] || {}).nombre, Switch: db.switches[r.switchId].nombre,
      CRT: crtDe(db.switches[r.switchId]), 'Tipo de puertos': TIPO_SW[db.switches[r.switchId].tipoPuertos] || '', Puerto: r.puerto,
      'Nombre completo del puerto': D.nombreLargoPuerto(r.puerto), IP: r.ip, 'Usuario / equipo': r.nombre, Inventario: r.inventario, VLAN: (db.vlans[r.vlanId] || {}).numero }));
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(puertos), 'Switches y puertos');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(switches.map(w => ({ Sede: (db.sedes[w.sedeId] || {}).nombre, Switch: w.nombre, CRT: crtDe(w), 'Áreas que atiende': textoAreas(w.id),
      Descripción: w.descripcion, 'Tipo de puertos': TIPO_SW[w.tipoPuertos] || '', 'Cantidad de puertos': w.cantidad, Modelo: w.modelo, 'IP de gestión': w.ipGestion }))), 'Switches');
    vlans.forEach(v => {
      let n = nombreHoja((db.sedes[v.sedeId] || {}).nombre + ' V' + v.numero), k = 2;
      while (wb.SheetNames.includes(n)) n = nombreHoja(n.slice(0, 28) + '-' + k++);
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(filas.filter(r => r.vlanId === v.id).map(filaExcel)), n);
    });
    X.writeFile(wb, 'mapa-de-red-' + nombreAlcance(alcance, id).replace(/[^\w-]+/g, '_') + '-' + D.ahora().slice(0, 10) + '.xlsx');
  }
  // PDF: se arma un informe limpio y se abre el cuadro de impresión del navegador (elegir «Guardar como PDF»).
  function informeHtml(alcance, id, libres) {
    const { vlans, filas, switches } = alcanceDatos(alcance, id, libres);
    const secciones = vlans.map(v => {
      const c = D.contar(ipsVlan(v.id)), l = filas.filter(r => r.vlanId === v.id);
      return `<section><h2>${esc((db.sedes[v.sedeId] || {}).nombre)} · ${esc(nombreVlan(v))}</h2>
        <p>Red ${esc(v.subred)} · ${c['en uso']} en uso · ${c.libre} ${pl(c.libre, 'libres')} · ${c['sin revisar']} por revisar (de ${c.total})</p>
        ${l.length ? `<table><thead><tr><th>IP</th><th>Estado</th><th>Tipo</th><th>Usuario / equipo</th><th>Inventario</th><th>Departamento</th><th>Switch</th><th>Puerto</th></tr></thead><tbody>${l.map(r =>
          `<tr><td>${esc(r.ip)}</td><td>${esc(r.estado)}</td><td>${esc(r.tipo)}</td><td>${esc(r.nombre)}</td><td>${esc(r.inventario)}</td><td>${esc(r.departamento)}</td><td>${esc((db.switches[r.switchId] || {}).nombre || '')}</td><td>${esc(r.puerto)}</td></tr>`).join('')}</tbody></table>` : '<p>Sin direcciones para mostrar.</p>'}</section>`;
    }).join('');
    const sw = switches.length ? `<section><h2>Switches</h2><table><thead><tr><th>Sede</th><th>Switch</th><th>CRT</th><th>Áreas que atiende</th><th>Tipo de puertos</th><th>Puertos</th><th>Modelo</th><th>IP de gestión</th></tr></thead><tbody>${switches.map(w =>
      `<tr><td>${esc((db.sedes[w.sedeId] || {}).nombre)}</td><td>${esc(w.nombre)}</td><td>${esc(crtDe(w))}</td><td>${esc(textoAreas(w.id))}</td><td>${esc(TIPO_SW[w.tipoPuertos] || '')}</td><td>${esc(w.cantidad)}</td><td>${esc(w.modelo)}</td><td>${esc(w.ipGestion)}</td></tr>`).join('')}</tbody></table></section>` : '';
    return `<h1>Mapa de red · Direccionamiento IP</h1><p><b>${esc(nombreAlcance(alcance, id))}</b> · ${esc(new Date().toLocaleDateString('es-HN', { dateStyle: 'long' }))} · preparado por ${esc(yo.nombre)}</p>
      ${secciones}${sw}<p class="pie-inf">Fa = FastEthernet (100 Mb) · Gi = GigabitEthernet (1 Gb). ${libres ? '' : 'No se incluyen IPs libres ni sin datos.'}</p>`;
  }
  function exportarPdf(alcance, id, libres) {
    const inf = $('#informe');
    inf.innerHTML = informeHtml(alcance, id, libres);
    document.body.classList.add('imprimiendo');
    const fin = () => { document.body.classList.remove('imprimiendo'); inf.innerHTML = ''; window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    setTimeout(fin, 180000);
    setTimeout(() => window.print(), 60);
    toast('En el cuadro de impresión elige «Guardar como PDF».');
  }
  function modalExportar(alcance, id) {
    abrir(`<h2>Exportar</h2><p class="suave">${esc(nombreAlcance(alcance, id))}</p>
      <form id="form-exportar" data-alcance="${esc(alcance)}" data-id="${esc(id)}"><div class="campos">
        <label class="todo">Formato<select name="formato"><option value="excel">Excel</option><option value="pdf">PDF</option></select></label>
        <label class="todo" style="display:flex;gap:8px;align-items:center;color:var(--texto);font-size:14px"><input type="checkbox" name="libres" checked> Incluir IPs libres y sin datos</label>
      </div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario" type="submit">Exportar</button></div></form>`);
  }

  /* ---------- acciones por clic ---------- */
  const acciones = {
    'mapa-volver': () => {
      const v = destinoVolver(); if (!v) return;
      volviendo = true;
      if (v.atras) history.back(); else location.replace(v.hash);   // entró directo: sube sin dejar un paso de más
    },
    editar: el => modalEditar(el.dataset.rid),
    'guardar-siguiente': el => { const f = el.closest('form'); f.dataset.siguiente = '1'; if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); },
    'cambio-hecho': el => marcarCambio(el.dataset.rid, el.checked),
    'hoja-cambios': hojaCambios,
    'marcar-hecho': el => { const f = el.closest('form'); f.querySelector('[name=estado]').value = 'en uso'; f.querySelector('[name=fecha]').value = hoy(); f.querySelector('[name=motivo]').value = ''; f.requestSubmit(); },
    ir: el => { location.hash = el.dataset.hash; },
    'nueva-sede': () => exigirEdicion() && modalSede(),
    'editar-sede': () => exigirEdicion() && modalSede(ruta.id),
    // Borrar una sede se lleva todo lo que tiene (VLANs, IPs y switches). Si tiene datos, se confirma escribiendo su nombre.
    'eliminar-sede': el => {
      if (!esAdmin()) return;
      const s = db.sedes[(el && el.dataset && el.dataset.id) || ruta.id]; if (!s) return;
      const vs = vlansDeSede(s.id), sws = switchesDeSede(s.id), ips = ipsSede(s.id).slice(), enUso = ips.filter(r => !esVacia(r)).length;
      if (enUso || sws.length) {
        const resp = prompt('Vas a eliminar la sede ' + s.nombre + ' con todo lo que tiene: ' + vs.length + ' VLANs, ' + ips.length + ' IPs (' + enUso + ' con datos) y ' + sws.length + ' switches.\n' +
          'Esto no se puede deshacer desde la página (hay respaldos diarios).\nEscribe el nombre de la sede para confirmar:');
        if (resp === null) return;
        if (D.quitarTildes(resp).trim().toLowerCase() !== D.quitarTildes(s.nombre).trim().toLowerCase()) return toast('El nombre no coincide. No se eliminó nada.', true);
      } else if (!confirm('¿Eliminar la sede ' + s.nombre + '?' + (vs.length ? ' Sus ' + vs.length + ' VLANs no tienen IPs con datos.' : ' Está vacía.'))) return;
      ips.forEach(r => { delete db.ips[r.id]; }); vs.forEach(v => { delete db.vlans[v.id]; }); sws.forEach(w => { delete db.switches[w.id]; });
      delete db.sedes[s.id];
      anotar('Sede eliminada', '', s.nombre + (vs.length ? ' (con ' + vs.length + ' VLANs, ' + ips.length + ' IPs y ' + sws.length + ' switches)' : ''), s.id);
      persistir(); toast('Sede ' + s.nombre + ' eliminada.');
      if (ruta.vista === 'sede' && ruta.id === s.id) location.hash = '#/mapa'; else render();   // desde la lista de sedes te quedas ahí
    },
    exportar: el => modalExportar(el.dataset.alcance, el.dataset.id),
    'nueva-vlan': el => exigirEdicion() && modalNuevaVlan(null, el && el.dataset && el.dataset.sede),
    'editar-vlan': () => exigirEdicion() && modalNuevaVlan(ruta.id),
    'nueva-ip': () => exigirEdicion() && modalNuevaIp(),
    'editar-switch': el => exigirEdicion() && modalSwitch(el.dataset.id),
    'ver-switch': el => { location.hash = '#/mapa/switch/' + el.dataset.id; },
    'siguiente-libre': () => {
      const r = ipsVlan(ruta.id).find(esVacia);
      if (r) modalEditar(r.id); else toast('Esta VLAN no tiene IPs por llenar.', true);
    },
    liberar: el => {
      if (!exigirEdicion()) return;
      const r = db.ips[el.dataset.rid];
      if (!confirm('¿Liberar ' + r.ip + '? Se borran usuario, inventario, switch y puerto (queda anotado en la actividad).')) return;
      anotar('Liberada', r.ip, [r.nombre, r.inventario, (db.switches[r.switchId] || {}).nombre, r.puerto].filter(Boolean).join(' · '), r.sedeId);
      Object.assign(r, { estado: 'libre', tipo: 'Sin clasificar', nombre: '', inventario: '', responsable: '', switchId: '', puerto: '', puertoCrudo: '', ipAnterior: '', nota: '', updatedAt: D.ahora() });
      persistir(); cerrar(); render(); toast(r.ip + ' liberada.');
    },
    'eliminar-vlan': el => {
      if (!esAdmin()) return;
      const v = db.vlans[(el && el.dataset && el.dataset.id) || ruta.id]; if (!v) return;
      const ocupadas = ipsVlan(v.id).filter(r => !esVacia(r)).length;
      if (ocupadas) {   // con datos: se confirma escribiendo el número; vacía: basta un sí
        const resp = prompt('Vas a eliminar la VLAN ' + v.numero + ' con ' + ocupadas + ' IPs con datos. Esto no se puede deshacer desde la página (hay respaldos diarios).\nEscribe el número de la VLAN para confirmar:');
        if (resp === null) return;
        if (resp.trim() !== v.numero) return toast('El número no coincide. No se eliminó nada.', true);
      } else if (!confirm('¿Eliminar la VLAN ' + v.numero + '? No tiene IPs con datos.')) return;
      ipsVlan(v.id).slice().forEach(r => { delete db.ips[r.id]; });
      delete db.vlans[v.id]; anotar('VLAN eliminada', '', 'VLAN ' + v.numero + ' (' + ocupadas + ' IPs con datos)', v.sedeId);
      persistir(); toast('VLAN ' + v.numero + ' eliminada.');
      if (ruta.vista === 'vlan' && ruta.id === v.id) location.hash = '#/mapa/sede/' + v.sedeId; else render();
    },
    'eliminar-switch': el => {
      if (!exigirEdicion()) return;
      const w = db.switches[el.dataset.id], l = ipsDeSwitch(w.id).slice();
      if (!confirm('¿Eliminar el switch ' + w.nombre + (crtDe(w) ? ' (' + crtDe(w) + ')' : '') + '? Sus ' + l.length + ' IPs quedarán sin switch (conservan el número de puerto).')) return;
      l.forEach(r => { r.switchId = ''; r.updatedAt = D.ahora(); });
      delete db.switches[w.id]; anotar('Switch eliminado', '', w.nombre + (crtDe(w) ? ' ' + crtDe(w) : ''), w.sedeId); persistir();
      if (ruta.vista === 'switch') location.hash = '#/mapa/switches'; else render();
    },
    respaldo: descargarRespaldo,
    'confirmar-excel': el => confirmarExcel(el.dataset.modo),
    'cancelar-excel': () => { importacion = null; render(); },
    'filtrar-por': el => { filtros.historial.por = el.dataset.por; render(); },
    'quitar-por': () => { filtros.historial.por = ''; render(); },
  };

  Object.assign(Plat.acciones, acciones);

  /* ---------- eventos ---------- */
  let esperaFiltro;
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.name === 'numero' && t.closest('#form-vlan') && !t.readOnly) {
      const pf = t.closest('form').querySelector('[name=prefijo]'), n = parseInt(t.value, 10);
      if (pf && !pf.dataset.manual && n > 0) pf.value = '10.20.' + (n % 100);
    }
    if (t.name === 'prefijo') t.dataset.manual = '1';
    if (t.closest && t.closest('#form-vlan')) previsualizarVlan();
    const f = t.dataset && t.dataset.f;
    if (!f || t.type === 'checkbox' || t.tagName === 'SELECT' || !enMapa() || !filtros[ruta.vista]) return;
    filtros[ruta.vista][f] = t.value;
    clearTimeout(esperaFiltro); esperaFiltro = setTimeout(pintarTabla, 100);          // se espera un instante a que termines de escribir
  });
  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset && t.dataset.f && enMapa() && filtros[ruta.vista]) {
      filtros[ruta.vista][t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
      if (ruta.vista === 'completar') return render();                       // cambian también las cifras de arriba
      return ['pendientes', 'vlan'].includes(ruta.vista) ? pintarTabla() : undefined;
    }
    if (t.name === 'prefijo') { const num = t.parentElement.querySelector('input'); if (num) num.placeholder = ejemploPuerto(t.value); }   // el ejemplo cambia según Fa o Gi
    if (t.name === 'formato' && t.closest('#form-exportar')) t.closest('form').querySelector('[name=libres]').checked = t.value === 'excel';
    if (t.name === 'estado' && t.closest('#form-ip')) mostrarMotivo(t.closest('form'));
    if (t.name === 'switchNombre' && t.closest('#form-ip')) {
      const rid = t.closest('form').dataset.rid, mismos = switchesDeSede((db.ips[rid] || {}).sedeId).filter(w => w.nombre === D.nombreSwitch(t.value));
      const sw = mismos.length === 1 ? mismos[0] : null, tp = sw && sw.tipoPuertos, pr = t.closest('form').querySelector('[name=prefijo]');
      t.value = D.nombreSwitch(t.value) || t.value;
      if (sw || !mismos.length) t.closest('form').querySelector('[name=crt]').value = crtDe(sw);   // varios con ese nombre: que elija el CRT
      if ((tp === 'Fa' || tp === 'Gi') && !pr.value) { pr.value = tp; pr.parentElement.querySelector('input').placeholder = ejemploPuerto(tp); }
    }
    if (t.id === 'archivo-excel' && t.files.length) leerArchivoExcel([...t.files]);
    if (t.id === 'archivo-json' && t.files.length) leerJson(t.files[0]);
  });

  /* Cambios hechos por otras personas: se pintan cuando no estorban a quien está escribiendo. */
  const escribiendo = () => { const a = document.activeElement; return !!a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && !!a.closest('#vista'); };
  Sync.onRemoto = () => { idx = null; if (!enMapa()) return Plat.alCambiarDatos(); if ($('#modal').open || escribiendo()) renderPendiente = true; else render(); };
  document.addEventListener('focusout', () => setTimeout(() => { if (renderPendiente && enMapa() && !$('#modal').open && !escribiendo()) { renderPendiente = false; render(); } }, 60));
  $('#modal').addEventListener('close', () => { if (renderPendiente && enMapa()) { renderPendiente = false; render(); } });
  Sync.onEstado = e => {
    const s = $('#sync'); s.className = 'sync ' + e;
    const n = e === 'sinconexion' ? Sync.pendientes() : 0;
    s.textContent = { ok: 'Guardado', guardando: 'Guardando', sinconexion: 'Sin conexión' + (n ? ' · ' + n + (n === 1 ? ' cambio por enviar' : ' cambios por enviar') : '') }[e] || '';
  };
  /* ---------- registro en la plataforma ----------
     La plataforma pide aquí lo que muestra fuera del módulo: el título de la barra, los números del menú y el resumen del inicio. */
  const TITULOS = { '': 'Sedes', pendientes: 'Pendientes', completar: 'Por completar', switches: 'Switches', historial: 'Historial', datos: 'Importar y exportar', buscar: 'Búsqueda' };
  function titulo(resto) {
    const [v, id] = [resto.split('/')[0], resto.split('/').slice(1).join('/')];
    if (v === 'sede') return (db.sedes[id] || {}).nombre || 'Sede';
    if (v === 'vlan') { const x = db.vlans[id]; return x ? (db.sedes[x.sedeId] || {}).nombre + ' / VLAN ' + x.numero : 'VLAN'; }
    if (v === 'switch') return (db.switches[id] || {}).nombre || 'Switch';
    return TITULOS[v] || '';
  }
  function contadores() {
    let pendientes = 0, completar = 0;
    for (const r of Object.values(db.ips)) { if (porCambiar(r)) pendientes++; if (faltantes(r).length) completar++; }
    return { pendientes, completar };
  }
  function resumen() {
    const todas = Object.values(db.ips), c = D.contar(todas), k = contadores();
    return { total: todas.length, enUso: c['en uso'], libres: c.libre, pendientes: k.pendientes, completar: k.completar,
      sedes: sedesOrdenadas().map(s => { const cs = D.contar(ipsSede(s.id)); return { id: s.id, nombre: s.nombre, total: cs.total, enUso: cs['en uso'] }; }) };
  }
  /* Datos para el módulo «Comandos de switches»: los switches por sede y, de uno, sus VLAN y sus puertos con quién los usa. */
  function switchesPorSede() {
    return sedesOrdenadas().map(s => ({ id: s.id, nombre: s.nombre,
      switches: switchesDeSede(s.id).map(w => ({ id: w.id, nombre: w.nombre, crt: crtDe(w), ips: ipsDeSwitch(w.id).length })) })).filter(s => s.switches.length);
  }
  function datosSwitch(id, soloPuerto) {
    const w = db.switches[id]; if (!w) return null;
    const porPuerto = new Map(), vlans = new Map();
    ipsDeSwitch(id).forEach(r => {
      if (r.estado !== 'en uso' && r.estado !== 'pendiente') return;           // las libres no llevan configuración
      const v = db.vlans[r.vlanId]; if (v) vlans.set(v.numero, { numero: v.numero, nombre: v.nombre });
      if (!r.puerto || (soloPuerto && r.puerto !== soloPuerto)) return;
      if (!porPuerto.has(r.puerto)) porPuerto.set(r.puerto, []);
      porPuerto.get(r.puerto).push({ ip: r.ip, nombre: r.nombre || r.inventario, tipo: r.tipo, vlan: v ? v.numero : '' });
    });
    return { id, nombre: w.nombre, crt: crtDe(w), sedeId: w.sedeId, sede: (db.sedes[w.sedeId] || {}).nombre || '', ipGestion: w.ipGestion || '', tipoPuertos: w.tipoPuertos || '',
      vlans: [...vlans.values()], puertos: [...porPuerto].map(([puerto, ips]) => ({ puerto, ips })) };
  }
  // Comandos de un puerto, para mostrar en la ventana de su IP (necesita el switch y el puerto con Fa/Gi).
  function comandosDePuerto(r) {
    const d = r.switchId && r.puerto ? datosSwitch(r.switchId, r.puerto) : null;
    const p = d && window.ComandosGen.desdeMapa(d).puertos[0];
    return window.Comandos.puertoHtml(p || null);
  }
  Plat.modulo({ id: 'mapa', nombre: 'Mapa de red', preparar, detener, enviar, titulo, contadores, resumen, switchesPorSede, datosSwitch,
    render: (resto, arriba) => render(arriba),
    sedes: () => Object.fromEntries(Object.values(db.sedes).map(s => [s.id, s.nombre])),
    vlans: () => Object.values(db.vlans).map(v => ({ id: v.id, numero: v.numero, nombre: v.nombre, subred: v.subred, sede: (db.sedes[v.sedeId] || {}).nombre || '', ips: ipsVlan(v.id).length })) });

  if (window.__PRUEBAS__) { // solo para las pruebas automáticas
    window.__red = { get yo() { return Plat.yo(); }, db, Sync, acciones: Plat.acciones, modalEditar, render, cargarXlsx: libXlsx,
      enviar: f => (Plat.formularios[f.id] ? Plat.enviar(f) : enviar(f)),
      importar: d => { importacion = d; confirmarExcel('nuevos'); } };
  }
})();
