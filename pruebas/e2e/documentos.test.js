/* Prueba del módulo «Gestor de documentos» en un navegador simulado: cada cuenta con su espacio, carpetas dentro de carpetas, subir varios
   (con errores), buscar sin perder el foco, vistas previas (texto, CSV, Excel) sin colar código, editar texto, versiones y
   conflictos, compartir (ver / editar) con el jefe, mover, papelera por lotes, bitácora con filtros y PDF, y que la página no salte. */
const { JSDOM, VirtualConsole } = require('jsdom');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
const XLSX = require(raiz + 'web/lib/xlsx.full.min.js');
const PUERTO = 8798, BASE = 'http://127.0.0.1:' + PUERTO;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-docs-'));
const srv = spawn('python3', [raiz + 'servidor.py', '--puerto', String(PUERTO)], { env: Object.assign({}, process.env, { RED_DATOS: tmp }), stdio: ['ignore', 'ignore', 'pipe'] });
let srvErr = ''; srv.stderr.on('data', d => srvErr += d);
const pausa = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };
const errores = [], descargas = [];

async function abrir(nombre) {
  const jar = {}; const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/scrollTo|Could not load|Not implemented: HTMLCanvasElement/.test(e.message)) errores.push(nombre + ': ' + e.message); });
  vc.on('error', e => errores.push(nombre + ' console.error: ' + e));
  const dom = await JSDOM.fromURL(BASE + '/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { if (this.hasAttribute('open')) { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); } };
      w.fetch = async (url, o = {}) => {
        const h = Object.assign({}, o.headers); const c = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '); if (c) h.Cookie = c;
        const r = await fetch(new URL(url, BASE), Object.assign({}, o, { headers: h, signal: undefined }));
        (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(sc => { const [kv] = sc.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar[kv.slice(0, i)] = v; else delete jar[kv.slice(0, i)]; });
        return r;
      };
      w.URL.createObjectURL = b => { descargas.push({ quien: nombre, tam: b.size }); return 'blob:prueba'; };
      w.URL.revokeObjectURL = () => {};
      w.TextDecoder = TextDecoder;          // jsdom no lo trae; los navegadores sí
      w.HTMLAnchorElement.prototype.click = function () { if (this.download) descargas[descargas.length - 1].nombre = this.download; };
      w.__PRUEBAS__ = true; w.confirm = () => true;
    } });
  const w = dom.window;
  await new Promise(r => w.addEventListener('load', r)); await pausa(400);
  return { w, doc: w.document, nombre,
    vista: () => w.document.querySelector('#vista').textContent,
    $: s => w.document.querySelector(s), $$: s => [...w.document.querySelectorAll(s)],
    ir: async (h, ms) => { w.location.hash = h; await pausa(ms || 450); },
    accion: async (a, datos) => { const el = w.document.createElement('button'); Object.assign(el.dataset, datos || {}); await w.Plataforma.acciones[a](el); await pausa(400); },
    clic: async (sel, ms) => { w.document.querySelector(sel).click(); await pausa(ms || 500); },
    enviar: async (formSel, campos, ms) => { const f = w.document.querySelector(formSel); Object.entries(campos || {}).forEach(([k, v]) => { f.querySelector('[name=' + k + ']').value = v; }); f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await pausa(ms || 800); },
    toasts: () => [...w.document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ') };
}
const elegir = (P, sel, archivos) => {
  const inp = P.$(sel);
  Object.defineProperty(inp, 'files', { configurable: true, value: archivos.map(([n, contenido, tipo]) => new P.w.File([contenido], n, { type: tipo || '' })) });
  inp.dispatchEvent(new P.w.Event('change', { bubbles: true }));
};
const fila = (P, texto) => P.$$('tr[data-a="doc-ir"]').find(tr => tr.textContent.includes(texto));
const carpeta = (P, nombre) => P.$$('tr[data-a="doc-ir"]').find(tr => tr.dataset.href.includes('/c/') && tr.querySelector('b').textContent === nombre);
const idDe = (P, texto) => fila(P, texto).dataset.href.split('/').pop();
const libro = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Equipo', 'Serie'], ['SW-01', 'FOC1234'], ['<b>SW-02</b>', 'FOC5678']]), 'Switches'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Otra hoja']]), 'Notas'); return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); };

(async () => {
  await pausa(1500);
  const A = await abrir('desarrollador');
  await A.enviar('#form-config', { nombre: 'Prueba Admin', usuario: 'prueba.admin', clave: 'Una-clave-larga-93', repetir: 'Una-clave-larga-93' });
  ok(!A.$('#barra').hidden && /Gestor de documentos/.test(A.$('#menu-lateral').textContent), 'el menú tiene «Gestor de documentos» (sin tocar plataforma.js)');
  const cuenta = async (usuario, nombre, rol, clave) => {
    A.w.Plataforma.acciones['nuevo-usuario'](); await A.enviar('#form-usuario', { nombre, usuario, rol });
    const cod = A.$('.codigo').textContent; A.w.Plataforma.acciones.cerrar();
    const P = await abrir(rol);
    await P.enviar('#form-login', { usuario, clave: cod });
    await P.enviar('#form-clave', { actual: cod, nueva: clave, repetir: clave });
    return P;
  };
  await A.ir('#/usuarios');
  const T = await cuenta('tec1', 'Técnico Uno', 'tecnico', 'Mi-clave-propia-77');
  const J = await cuenta('jefe', 'Jefe Área', 'lector', 'Otra-clave-segura-55');

  // espacio propio vacío
  await T.ir('#/documentos');
  const menuT = T.$('.plegable[data-k="mod-documentos"]').textContent;
  ok(/Mis documentos/.test(menuT) && /Compartidos/.test(menuT) && /Papelera/.test(menuT) && /Bitácora/.test(menuT) && !/Todos los usuarios/.test(menuT), 'el menú del módulo: Mis documentos, Compartidos, Papelera y Bitácora (sin «Todos los usuarios»)');
  ok(/Mis documentos/.test(T.$('#titulo-barra').textContent) && /Aún no hay documentos/.test(T.vista()) && !!T.$('[data-a="doc-subir"]'), 'el usuario entra a su espacio vacío y ve cómo empezar');
  await J.ir('#/documentos');
  ok(!!J.$('[data-a="doc-subir"]') && !!J.$('[data-a="doc-nueva-carpeta"]'), 'el jefe también tiene su espacio para subir (como en la página original)');

  // carpetas dentro de carpetas
  await T.accion('doc-nueva-carpeta'); await T.enviar('#form-doc-carpeta', { nombre: 'Actas' });
  ok(/Carpeta creada/.test(T.toasts()) && !!fila(T, 'Actas'), 'nueva carpeta');
  await T.ir(fila(T, 'Actas').dataset.href);
  ok(/Actas/.test(T.$('h1').textContent) && /Mis documentos/.test(T.$('.migas').textContent) && /Actas/.test(T.$('#titulo-barra').textContent), 'dentro de la carpeta: título y camino');
  await T.accion('doc-nueva-carpeta');
  ok(/Dentro de Mis documentos › Actas/.test(T.$('.doc-destino').textContent), 'la ventana dice dónde se creará');
  await T.enviar('#form-doc-carpeta', { nombre: '2026' });
  const actasHref = T.w.location.hash;

  // subir varios a la vez, con errores
  await T.accion('doc-subir');
  ok(/Se guardarán en Mis documentos › Actas/.test(T.$('.doc-destino').textContent), 'subir: dice en qué carpeta se guardará');
  elegir(T, '#doc-archivos', [['Inventario 2026.xlsx', libro()], ['Notas de campo.txt', 'Revisar SW-06 Fa0/23\n<script>alert(1)</script>'], ['puertos.csv', 'Puerto;Equipo\nFa0/1;PC Ana\nFa0/2;"Teléfono; Luis"'],
    ['programa.exe', 'MZ'], ['vacio.pdf', '']]);
  ok(T.$$('#doc-elegidos li').length === 5 && /tipo no permitido/.test(T.$('#doc-elegidos').textContent) && /vacío/.test(T.$('#doc-elegidos').textContent), 'la lista marca antes de subir los que no se aceptan');
  ok(T.$('#doc-sub-nombre').hidden, 'el «Nombre (opcional)» solo aparece con un solo archivo');
  await T.enviar('#form-doc-subir', { nota: 'primera carga' }, 1300);
  ok(T.$('#modal').open && /Se subieron 3/.test(T.$('#error-form').textContent) && T.$$('#doc-elegidos li').length === 2, 'sube los 3 válidos y deja en la ventana los 2 que no, con su motivo');
  T.w.Plataforma.acciones.cerrar(); await pausa(500);
  ok(!!fila(T, 'Inventario 2026.xlsx') && !!fila(T, 'Notas de campo.txt') && !!fila(T, 'puertos.csv') && !!fila(T, '2026'), 'la carpeta muestra la subcarpeta y los 3 documentos');
  ok(/creada hace un momento/.test(fila(T, '2026').textContent) && /Creada el/.test(fila(T, '2026').querySelector('[title^="Creada"]').title), 'la carpeta usa el mismo formato de fecha que los documentos y dice «creada»');
  ok(!/Técnico Uno/.test(fila(T, 'puertos.csv').textContent), 'si lo subió el propio dueño, su nombre no se repite en cada fila');
  ok(/Buscar en esta carpeta…/.test(T.$('#doc-buscar').placeholder) && /Actas/.test(T.$('#doc-buscar').title), 'buscador: texto corto que se lee entero; el detalle en el title');
  await T.accion('doc-subir');
  elegir(T, '#doc-archivos', [['scan_0001.pdf', '%PDF-1.4 acta']]);
  ok(!T.$('#doc-sub-nombre').hidden, 'con un solo archivo se puede poner otro nombre');
  await T.enviar('#form-doc-subir', { titulo: 'Acta de entrega Norte' }, 900);
  ok(!T.$('#modal').open && !!fila(T, 'Acta de entrega Norte.pdf'), 'se guarda con el nombre elegido (y su extensión)');

  // buscar sin perder el foco
  await T.ir('#/documentos');
  const b = T.$('#doc-buscar'); b.focus(); b.value = 'invéntario'; b.dispatchEvent(new T.w.Event('input', { bubbles: true })); await pausa(700);
  ok(T.doc.activeElement === b && /Inventario 2026/.test(T.$('#doc-lista').textContent) && /en Actas/.test(T.$('#doc-lista').textContent), 'buscar en todas mis carpetas, sin tildes, dice dónde está y no pierde el foco');
  b.value = 'nada-de-esto'; b.dispatchEvent(new T.w.Event('input', { bubbles: true })); await pausa(700);
  ok(/No se encontró nada con ese nombre/.test(T.$('#doc-lista').textContent), 'sin resultados lo dice claro');
  b.value = 'actas'; b.dispatchEvent(new T.w.Event('input', { bubbles: true })); await pausa(700);
  ok(/Inventario 2026/.test(T.$('#doc-lista').textContent) && !!T.$('#doc-lista a[href^="#/documentos/c/"]'), 'buscar por nombre de carpeta: sale la carpeta y lo que tiene dentro');
  const ft = T.$('#doc-f-tipo'); ft.value = 'pdf'; ft.dispatchEvent(new T.w.Event('change', { bubbles: true })); await pausa(700);
  ok(!/Inventario 2026/.test(T.$('#doc-lista').textContent) && !T.$('#doc-lista a[href^="#/documentos/c/"]'), 'filtro «Tipo»: deja solo ese tipo de archivo');
  await T.accion('doc-limpiar-busqueda'); await pausa(500);
  ok(!!fila(T, 'Actas') && T.$('#doc-buscar').value === '' && T.$('#doc-f-tipo').value === '', '«Quitar búsqueda y filtros» vuelve a la carpeta');

  // vistas previas
  await T.ir(actasHref);
  const txt = idDe(T, 'Notas de campo'), xls = idDe(T, 'Inventario 2026'), csv = idDe(T, 'puertos.csv'), pdf = idDe(T, 'Acta de entrega Norte');
  await T.ir('#/documentos/d/' + txt, 900);
  ok(/Notas de campo\.txt/.test(T.$('#titulo-barra').textContent) && /Propietario/.test(T.vista()), 'la página del documento: nombre y permiso');
  const lineas = T.$$('#doc-previa .doc-texto li').map(li => li.textContent);
  ok(lineas.length === 2 && lineas[1] === '<script>alert(1)</script>' && !T.$('#doc-previa script'), 'vista previa del TXT con números de línea; el código se muestra, no se ejecuta');
  await T.ir('#/documentos/d/' + csv, 900);
  const celdas = T.$$('#doc-previa td').map(td => td.textContent);
  ok(celdas.includes('Fa0/2') && celdas.includes('Teléfono; Luis') && /Separado por «;»/.test(T.$('#doc-previa').textContent), 'vista previa del CSV en tabla (con «;» y comillas)');
  await T.ir('#/documentos/d/' + xls, 1600);
  ok(T.$$('#doc-previa td').some(td => td.textContent === '<b>SW-02</b>') && !T.$('#doc-previa td b'), 'vista previa del Excel: celdas como texto (sin colar HTML)');
  ok(T.$$('#doc-previa .doc-hojas .chip').length === 2 && T.$$('#doc-previa thead th').map(th => th.textContent).join('') === 'AB', 'el Excel muestra sus hojas y las letras de columna');
  await T.clic('#doc-previa [data-a="doc-hoja"][data-i="1"]', 900);
  ok(/Otra hoja/.test(T.$('#doc-previa').textContent), 'se cambia de hoja');
  await T.ir('#/documentos/d/' + pdf, 1500);
  ok(!!T.$('#doc-previa .doc-pdf, #doc-previa [data-a="doc-descargar"]'), 'PDF: si el navegador no puede dibujarlo, ofrece descargarlo en lugar de fallar');

  // editar el texto en la página
  await T.ir('#/documentos/d/' + txt, 900);
  await T.clic('[data-a="doc-editar"]', 600);
  const ta = T.$('#doc-texto');
  ok(ta && /Revisar SW-06/.test(ta.value), 'editar aquí: el texto en un cuadro');
  await T.enviar('#form-doc-texto', { texto: 'Revisado: SW-06 Fa0/23 funciona', nota: 'revisado en sitio' }, 1000);
  ok(/versión 2/.test(T.toasts()) && /funciona/.test(T.$('#doc-previa').textContent) && /revisado en sitio/.test(T.$('.doc-versiones').textContent), 'se guarda como versión 2, con su nota');

  // versión nueva (archivo), conserva el nombre; ver la anterior
  await T.accion('doc-reemplazar');
  elegir(T, '#doc-reemplazo', [['notas-v3.pdf', '%PDF-1.4']]);
  ok(/debe ser \.txt/.test(T.$('#doc-elegido-uno').textContent), 'avisa al elegir un archivo de otro tipo');
  await T.enviar('#form-doc-reemplazar', {});
  ok(/mismo tipo/.test(T.$('#modal #error-form').textContent), 'y no lo deja subir');
  elegir(T, '#doc-reemplazo', [['notas-v3.txt', 'Versión 3: cerrado']]);
  await T.enviar('#form-doc-reemplazar', { nota: 'cierre' }, 1000);
  ok(!T.$('#modal').open && /Versión 3 guardada/.test(T.toasts()) && /Notas de campo\.txt/.test(T.$('h1').textContent) && /notas-v3\.txt/.test(T.$('.doc-versiones').textContent), 'versión 3: el documento conserva su nombre; la versión guarda el del archivo');
  await T.clic('[data-a="doc-ver-version"][data-v="1"]', 800);
  ok(/Versión 1 · anterior/.test(T.$('#doc-previa').textContent) && /script/.test(T.$('#doc-previa').textContent) && !T.$('[data-a="doc-editar"]'), 'ver una versión anterior (sin poder editarla)');

  // compartir con el jefe: solo ver
  await T.ir('#/documentos/d/' + txt, 900);
  const sel = T.$('#doc-personas');
  ok(sel && [...sel.options].map(o => o.textContent).join('|') === 'Elegir persona…|Jefe Área (jefe)|Prueba Admin (prueba.admin)', 'compartir: elige entre las demás cuentas');
  sel.value = [...sel.options].find(o => /Jefe/.test(o.textContent)).value;
  await T.enviar('#form-doc-compartir', { permiso: 'ver' }, 900);
  ok(/Compartido con Jefe Área \(solo ver\)/.test(T.toasts()) && /Jefe Área/.test(T.$('.doc-comp-lista').textContent), 'compartido (solo ver) y aparece en la lista');
  ok(![...T.$('#doc-personas').options].some(o => /Jefe/.test(o.textContent)), 'quien ya lo tiene no vuelve a aparecer para elegir');
  await J.ir('#/documentos/compartidos', 700);
  ok(/Notas de campo\.txt/.test(J.vista()) && /Técnico Uno/.test(J.vista()) && /Solo ver/.test(J.vista()), '«Compartidos conmigo» del jefe: quién y con qué permiso');
  const cq = J.$('#doc-c-q'); cq.value = 'nótas'; cq.dispatchEvent(new J.w.Event('input', { bubbles: true }));
  ok(/Notas de campo\.txt/.test(J.$('#doc-comp-lista').textContent), 'compartidos: buscar sin tildes');
  const cp = J.$('#doc-c-permiso'); cp.value = 'editar'; cp.dispatchEvent(new J.w.Event('change', { bubbles: true }));
  ok(/No se encontró nada con esos filtros/.test(J.$('#doc-comp-lista').textContent), 'compartidos: filtro por permiso');
  cp.value = ''; cp.dispatchEvent(new J.w.Event('change', { bubbles: true })); cq.value = ''; cq.dispatchEvent(new J.w.Event('input', { bubbles: true }));
  await J.ir('#/documentos/d/' + txt, 900);
  ok(!!J.$('[data-a="doc-descargar"]') && !J.$('[data-a="doc-reemplazar"]') && !J.$('[data-a="doc-editar"]') && !J.$('#form-doc-compartir') && !J.$('.zona-peligro'), 'con «solo ver»: descarga y ve versiones, sin botones de cambio');
  ok(/Compartidos conmigo/.test(J.$('.migas').textContent) && !/Actas/.test(J.$('.migas').textContent), 'no ve las carpetas del dueño');
  const rj = await J.w.fetch('/api/documentos/' + txt, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Red': '1' }, body: JSON.stringify({ accion: 'renombrar', nombre: 'x.txt' }) });
  ok(rj.status === 403, 'aunque lo intente por la dirección directa, el servidor se lo impide');

  // cambiar a «puede editar»: el jefe edita; conflicto con el dueño
  const permiso = T.$('select[data-doc-permiso]'); permiso.value = 'editar'; permiso.dispatchEvent(new T.w.Event('change', { bubbles: true })); await pausa(600);
  ok(/puede editar/.test(T.toasts()), 'el dueño cambia el permiso a «puede editar»');
  await J.ir('#/documentos/compartidos', 500); await J.ir('#/documentos/d/' + txt, 900);
  ok(!!J.$('[data-a="doc-reemplazar"]') && !!J.$('[data-a="doc-editar"]') && !J.$('[data-a="doc-mover"]'), 'con «puede editar»: sube versiones y edita, pero no mueve ni comparte');
  await T.accion('doc-reemplazar');
  await J.clic('[data-a="doc-editar"]', 600);
  await J.enviar('#form-doc-texto', { texto: 'Versión del jefe' }, 1000);
  elegir(T, '#doc-reemplazo', [['otra.txt', 'Versión del técnico']]); await T.enviar('#form-doc-reemplazar', {}, 1000);
  ok(T.$('#modal').open && /Otra persona ya cambió/.test(T.$('#modal #error-form').textContent), 'si otra persona guardó primero, el segundo recibe aviso y no pisa nada');
  T.w.Plataforma.acciones.cerrar();
  await T.ir('#/documentos/papelera', 400); await T.ir('#/documentos/d/' + txt, 900);
  ok(/Jefe Área/.test(T.$('.doc-versiones').textContent), 'el dueño ve que la versión 4 la hizo el jefe');
  await T.ir(actasHref, 700);
  ok(/· Jefe Área/.test(fila(T, 'Notas de campo.txt').textContent), 'en la lista sí se dice quién subió la última versión cuando no fue el dueño');
  await T.ir('#/documentos/d/' + txt, 900);   // de vuelta al documento para lo que sigue

  // descargar
  await T.accion('doc-descargar', { id: txt, nombre: 'Notas de campo.txt' });
  ok(descargas.length === 1 && descargas[0].nombre === 'Notas de campo.txt', 'descarga con el nombre del documento');
  await T.accion('doc-descargar', { id: txt, v: '1' });
  ok(descargas.length === 2 && descargas[1].nombre === 'Notas de campo.txt' && descargas[1].tam > 30, 'descarga una versión anterior (con el nombre que tenía)');

  // renombrar y mover sin perder el lugar
  let saltos = 0; const sc = T.w.scrollTo; T.w.scrollTo = () => { saltos++; };
  await T.accion('doc-renombrar');
  ok(/\.txt/.test(T.$('.doc-con-ext').textContent) && T.$('#form-doc-renombrar [name=nombre]').value === 'Notas de campo', 'renombrar: se edita el nombre; la extensión queda fija');
  await T.enviar('#form-doc-renombrar', { nombre: 'Notas SW-06' });
  ok(/Notas SW-06\.txt/.test(T.$('h1').textContent) && saltos === 0, 'renombrado, sin que la página suba al inicio');
  T.w.scrollTo = sc;
  await T.accion('doc-mover');
  const opciones = [...T.$('#form-doc-destino select').options].map(o => o.textContent);
  ok(opciones.join('|') === 'Mis documentos (sin carpeta)|Actas|Actas › 2026', '«Mover»: la raíz y todas mis carpetas con su camino');
  T.$('#form-doc-destino select').value = T.$$('#form-doc-destino option').find(o => o.textContent === 'Actas › 2026').value;
  await T.enviar('#form-doc-destino', {}, 900);
  ok(/Movido a «Actas › 2026»/.test(T.toasts()) && /2026/.test(T.$('.migas').textContent), 'movido (las migas lo muestran)');

  // papelera por lotes
  await T.ir(actasHref, 600);
  await T.accion('doc-quitar-carpeta', { id: carpeta(T, '2026').dataset.href.split('/').pop(), nombre: '2026', n: '1' });
  ok(/papelera/.test(T.toasts()) && !carpeta(T, '2026') && !!fila(T, 'Inventario 2026'), 'la carpeta (con lo que tiene) va a la papelera');
  await J.ir('#/documentos/compartidos', 600);
  ok(!/Notas SW-06/.test(J.vista()), 'lo que está en la papelera deja de verse para a quien se le compartió');
  await T.ir('#/documentos/papelera', 600);
  ok(/2026/.test(T.vista()) && /Carpeta con 1 documento/.test(T.vista()) && /estaba en Actas/.test(T.vista()), 'la papelera dice qué tiene y dónde estaba');
  await T.clic('[data-a="doc-restaurar"]', 900);
  ok(/restaurado/.test(T.toasts()) && /La papelera está vacía/.test(T.vista()), 'restaurar: vuelve todo y la papelera queda vacía');
  await J.ir('#/documentos/papelera', 300); await J.ir('#/documentos/compartidos', 600);
  ok(/Notas SW-06/.test(J.vista()), 'al restaurar, lo compartido vuelve a verse');

  // desarrollador = SuperAdmin
  await A.ir('#/documentos/todos', 700);
  ok(/Actas/.test(A.vista()) && /Técnico Uno/.test(A.vista()) && /Dueño/.test(A.vista()), 'el desarrollador ve las carpetas de todos con su dueño');
  ok(/Todos los usuarios/.test(A.$('.plegable[data-k="mod-documentos"]').textContent), 'y tiene «Todos los usuarios» en el menú');

  // bitácora
  await T.ir('#/documentos/bitacora', 700);
  ok(/Archivo subido/.test(T.vista()) && /Texto editado/.test(T.vista()) && /Documento compartido/.test(T.vista()) && !T.$('[name=u]'), 'bitácora del usuario: lo suyo, sin filtro de persona');
  ok(T.$$('.doc-bitacora-persona, td').every(td => !/^Jefe Área$/.test(td.textContent)), 'no aparece la actividad del jefe');
  T.$('#form-doc-filtros [name=a]').value = 'ARCHIVO_SUBIDO';
  await T.enviar('#form-doc-filtros', {}, 700);
  ok(T.$$('.doc-accion').length === 4 && T.$$('.doc-accion').every(s => s.textContent === 'Archivo subido') && /con estos filtros/.test(T.vista()), 'filtrar por acción');
  await T.accion('doc-exportar', { todo: '0' });
  const pdfDesc = descargas[descargas.length - 1];
  ok(/^bitacora-documentos-.*\.pdf$/.test(pdfDesc.nombre) && pdfDesc.tam > 500, 'exportar a PDF lo filtrado');
  await T.accion('doc-limpiar-filtros'); await pausa(400);
  ok(T.$$('.doc-accion').length > 4 && T.$('#form-doc-filtros [name=a]').value === '', '«Limpiar» quita los filtros');
  await A.ir('#/documentos/bitacora', 700);
  ok(!!A.$('[name=u]') && /Técnico Uno/.test(A.vista()) && /Jefe Área/.test(A.vista()), 'el desarrollador ve la de todos y puede filtrar por persona');

  // volver atrás y pasar de un documento a otro, sin usar los botones del navegador
  const volver = P => (P.$('[data-a="doc-volver"]') || {}).textContent || '';
  await T.ir(actasHref, 700);
  ok(/Volver a la bitácora/.test(volver(T)), '«Volver» dice a dónde lleva (la pantalla anterior)');
  await T.clic('tr[data-a="doc-ir"][data-nombre="puertos.csv"]', 900);
  ok(/Volver a «Actas»/.test(volver(T)) && /\d de 3/.test(T.$('.doc-hermanos').textContent), 'en un documento: «Volver a «Actas»» y su lugar en la lista (de 3)');
  const antes = T.w.history.length, primero = T.w.location.hash;
  await T.clic('[data-a="doc-hermano"]:not(:disabled)', 900);
  ok(T.w.location.hash !== primero && /Volver a «Actas»/.test(volver(T)) && T.w.history.length === antes, '«Anterior / Siguiente» cambia de documento sin llenar el historial');
  T.doc.body.focus(); T.doc.dispatchEvent(new T.w.KeyboardEvent('keydown', { key: T.$('[data-a="doc-hermano"][data-paso="1"]:not(:disabled)') ? 'ArrowRight' : 'ArrowLeft', bubbles: true })); await pausa(900);
  ok(/\/d\//.test(T.w.location.hash) && /Volver a «Actas»/.test(volver(T)), 'también con las flechas del teclado');
  await T.clic('[data-a="doc-volver"]', 900);
  ok(T.w.location.hash === actasHref && !!fila(T, 'puertos.csv'), '«Volver» regresa a la carpeta');
  ok(T.doc.activeElement && T.doc.activeElement.dataset.a === 'doc-volver', 'y el foco queda en «Volver» (se puede seguir con el teclado)');
  const enlace = fila(T, 'puertos.csv').querySelector('a.doc-enlace');
  ok(enlace && enlace.getAttribute('href') === fila(T, 'puertos.csv').dataset.href, 'el nombre es un enlace de verdad (Tab y Enter; Ctrl + clic abre otra pestaña)');
  const ctrl = new T.w.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }); enlace.dispatchEvent(ctrl); await pausa(400);
  ok(!ctrl.defaultPrevented, 'con Ctrl + clic la página no se interpone (el navegador lo abre en otra pestaña)');
  // la búsqueda se conserva al abrir un resultado y volver
  await T.ir('#/documentos', 600);
  const bb = T.$('#doc-buscar'); bb.focus(); bb.value = 'inventario'; bb.dispatchEvent(new T.w.Event('input', { bubbles: true })); await pausa(700);
  await T.clic('#doc-lista tr[data-a="doc-ir"]', 1400);
  ok(/Volver a los resultados/.test(volver(T)), 'desde una búsqueda: «Volver a los resultados»');
  await T.clic('[data-a="doc-volver"]', 900);
  ok(T.$('#doc-buscar').value === 'inventario' && /1 resultado/.test(T.$('#doc-lista').textContent), 'al volver, la búsqueda y sus resultados siguen ahí');
  bb.value = ''; T.$('#doc-buscar').value = ''; T.$('#doc-buscar').dispatchEvent(new T.w.Event('input', { bubbles: true })); await pausa(300);
  await T.ir(actasHref, 500);
  ok(T.$('#doc-buscar').value === '', 'en otra carpeta no queda la búsqueda de antes');
  // entrar directo (un enlace o al recargar): «Volver» sube por las carpetas
  T.w.Plataforma.modulos.documentos.detener(); T.w.history.replaceState(null, ''); await T.ir('#/documentos/d/' + txt, 1100);
  ok(/Volver a «2026»/.test(volver(T)) && !T.$('.doc-hermanos'), 'entrando directo a un documento, «Volver» lleva a su carpeta');
  await T.clic('[data-a="doc-volver"]', 900);
  ok(/2026/.test(T.$('h1').textContent) && /Volver a «Actas»/.test(volver(T)), 'y desde la carpeta, a la de arriba');
  await T.clic('[data-a="doc-volver"]', 900);
  ok(T.w.location.hash === actasHref && /Volver a Mis documentos/.test(volver(T)), 'hasta llegar a Mis documentos');
  await J.ir('#/documentos/compartidos', 500); await J.clic('tr[data-a="doc-ir"]', 900);
  ok(/Volver a Compartidos conmigo/.test(volver(J)), 'a quien le compartieron, «Volver» lo lleva a «Compartidos conmigo»');

  // sin conexión y cerrar sesión
  await T.ir('#/documentos/papelera', 400); T.w.RedCampo.sinServidor = true; await T.ir('#/documentos/c/1', 300);
  ok(/necesita conexión/.test(T.vista()), 'sin conexión (modo campo) avisa en palabras sencillas');
  T.w.RedCampo.sinServidor = false;
  T.w.Plataforma.modulos.documentos.detener(); await T.ir('#/documentos', 700);
  ok(/Actas/.test(T.vista()), 'tras vaciar la memoria (cerrar sesión), vuelve a cargar del servidor');

  console.log('\nErrores de JS/consola en las páginas:', errores.length); errores.forEach(e => console.log('  ', e));
  if (/Traceback|ERROR|Error interno/.test(srvErr)) { console.log('STDERR del servidor:\n' + srvErr); fallas++; }
  console.log('FALLAS:', fallas + errores.length);
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fallas + errores.length ? 1 : 0);
})().catch(e => { console.error('ERROR DE LA PRUEBA', e); srv.kill(); process.exit(2); });
