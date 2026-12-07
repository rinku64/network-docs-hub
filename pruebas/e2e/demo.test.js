/* Prueba del modo demostración: enciende «servidor.py demo» y recorre la página como administrador, técnico y jefe. */
const { JSDOM, VirtualConsole } = require('jsdom');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
const PUERTO = 8795, BASE = 'http://127.0.0.1:' + PUERTO;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-'));
const srv = spawn('python3', [raiz + 'servidor.py', 'demo', '--datos', path.join(tmp, 'demo'), '--puerto', String(PUERTO)], { stdio: ['ignore', 'ignore', 'pipe'] });
let srvErr = ''; srv.stderr.on('data', d => { srvErr += d; });
const pausa = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0; const errores = [];
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };

async function abrir(nombre) {
  const jar = {}; const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/scrollTo/.test(e.message)) errores.push(nombre + ': ' + e.message); });
  const dom = await JSDOM.fromURL(BASE + '/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { if (this.hasAttribute('open')) { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); } };
      w.HTMLFormElement.prototype.requestSubmit = function () { this.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); };
      w.fetch = async (url, o = {}) => {
        const h = Object.assign({}, o.headers); const c = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '); if (c) h.Cookie = c;
        const r = await fetch(new URL(url, BASE), Object.assign({}, o, { headers: h, signal: undefined }));
        (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(sc => { const [kv] = sc.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar[kv.slice(0, i)] = v; else delete jar[kv.slice(0, i)]; });
        return r;
      };
      w.__PRUEBAS__ = true; w.confirm = () => true;
    } });
  const w = dom.window; await new Promise(r => w.addEventListener('load', r)); await pausa(500);
  return { w, doc: w.document, vista: () => w.document.querySelector('#vista').textContent, ir: async h => { w.location.hash = h; await pausa(250); } };
}

(async () => {
  await pausa(3000);
  const A = await abrir('admin');
  const botones = [...A.doc.querySelectorAll('[data-a=demo-entrar]')];
  ok(botones.length === 3 && /Demostración/.test(A.vista()), 'la pantalla de entrada ofrece los tres roles de la demostración');
  botones.find(b => b.dataset.u === 'admin.demo').click(); await pausa(2500);
  ok(!A.doc.querySelector('#barra').hidden && /modo demostración/i.test(A.doc.querySelector('#aviso').textContent), 'entra como administrador y se ve la franja «datos inventados»');
  ok(!/Recomendado: activa/.test(A.doc.querySelector('#aviso').textContent), 'en la demostración no se molesta con el aviso de dos pasos');
  const ips = Object.values(A.w.__red.db.ips), sedes = Object.values(A.w.__red.db.sedes);
  ok(sedes.length === 3 && ips.length > 150, 'datos de ejemplo: ' + sedes.length + ' sedes y ' + ips.length + ' IPs');
  ok(ips.some(r => r.estado === 'libre') && ips.some(r => r.estado === 'pendiente') && ips.some(r => r.inventario) && ips.some(r => r.nombre && r.puerto), 'hay IPs libres, pendientes, con inventario y con switch y puerto');
  ok(new Set(Object.values(A.w.__red.db.vlans).map(v => v.numero)).size < Object.keys(A.w.__red.db.vlans).length, 'la misma VLAN aparece en varias sedes (cada sede es una red aparte)');
  ok(Object.values(A.w.__red.db.switches).some(w => w.ubicacion && w.tipoPuertos === 'Fa') && Object.values(A.w.__red.db.switches).some(w => w.tipoPuertos === 'Gi'), 'switches con ubicación y tipo Fa y Gi');
  await A.ir('#/historial'); await pausa(600);
  ok(/Usuario Demo/.test(A.vista()) && /Últimos 7 días/.test(A.vista()), 'la actividad ya trae movimientos para enseñar al jefe');
  await A.ir('#/switches'); ok(/OFC-DOC2/.test(A.vista()) && /SW-01/.test(A.vista()) && /Áreas que atiende/.test(A.vista()), 'se ve el CRT de los switches (SW-01, OFC-DOC2…) y qué áreas atienden');
  { // mapa de puertos: puertos por encima de la cantidad del switch en rojo, y varias IPs en un puerto con rayas
    const db = A.w.__red.db, ips = Object.values(db.ips);
    const numPuerto = r => +((r.puerto || '').match(/(\d+)$/) || [0, 0])[1];
    const sw = Object.values(db.switches).find(w => +w.cantidad && ips.some(r => r.switchId === w.id && numPuerto(r) > +w.cantidad));
    await A.ir('#/mapa/switch/' + sw.id); await pausa(300);
    const fuera = A.doc.querySelectorAll('.pto.fuera').length;
    ok(fuera > 0 && /por encima de los \d+ que tiene este switch/.test(A.vista()) && /Rayado: más de una IP/.test(A.vista()), 'puertos que el switch no tiene: en rojo y con aviso (' + fuera + ')');
    const ipDe = ips.find(r => r.switchId === sw.id && numPuerto(r) <= +sw.cantidad);
    const otra = ips.find(r => r.switchId === sw.id && r.id !== ipDe.id && numPuerto(r) <= +sw.cantidad);
    const puertoViejo = otra.puerto; otra.puerto = ipDe.puerto;   // solo en la pantalla: no se guarda
    await A.ir('#/mapa/switches'); await A.ir('#/mapa/switch/' + sw.id); await pausa(300);
    ok(A.doc.querySelectorAll('.pto.doble').length === 1, 'dos IPs en el mismo puerto: se marca ese puerto con rayas');
    otra.puerto = puertoViejo;
    const tel = ips.find(r => r.nombre && r.nombre === r.tipo);
    await A.ir('#/mapa/vlan/' + tel.vlanId); await pausa(300);
    const fila = [...A.doc.querySelectorAll('#tabla tr')].find(tr => tr.textContent.includes(tel.ip + ''));
    ok(fila && fila.textContent.split(tel.tipo).length === 2, 'si el nombre es el mismo tipo de equipo («' + tel.tipo + '»), sale una sola vez');
    // un registro con el formato viejo (con comillas), como los que ya hay en la base real
    await A.w.RedApi.llamar('POST', 'cambios', { historial: [{ accion: 'Editada', ip: '10.9.9.9', detalle: 'nombre: “” → “juan.gomez”' }] });
    await A.ir('#/mapa/historial'); await pausa(600);
    ok(/nombre: \(vacío\) → /.test(A.vista()) && !/[“”]/.test(A.vista()), 'historial en texto limpio: «nombre: (vacío) → …», sin comillas');
    ok(/nombre: \(vacío\) → juan\.gomez/.test(A.vista()), 'los registros viejos con comillas también se ven limpios (juan.gomez)');
    await A.ir('#/mapa/datos'); await pausa(200);
    ok(/Elegir archivos Excel/.test(A.vista()) && A.doc.querySelector('.boton-archivo #archivo-excel'), 'importar con botón propio «Elegir archivos Excel»');
  }
  { // «Volver a …» en el Mapa de red, como en el Gestor de documentos
    const db = A.w.__red.db, v = Object.values(db.vlans)[0], sede = db.sedes[v.sedeId];
    const volver = () => A.doc.querySelector('[data-a="mapa-volver"]');
    const clic = async () => { volver().click(); await pausa(400); };
    await A.ir('#/mapa'); ok(!volver(), 'la lista de sedes (pantalla del menú) no tiene «Volver»');
    await A.ir('#/mapa/sede/' + v.sedeId);
    ok(volver() && /Volver a Sedes/.test(volver().textContent) && /Sedes/.test(A.doc.querySelector('.doc-nav .migas').textContent), 'en una sede: «Volver a Sedes» y el camino sigue al lado');
    await A.ir('#/mapa/vlan/' + v.id);
    ok(/Volver a .*/.test(volver().textContent) && volver().textContent.includes(sede.nombre), 'en una VLAN, viniendo de su sede: «Volver a ' + sede.nombre + '»');
    await clic(); ok(A.w.location.hash === '#/mapa/sede/' + v.sedeId, 'el botón regresa a la sede');
    await A.ir('#/mapa/pendientes'); await A.ir('#/mapa/sede/' + v.sedeId);
    ok(/Volver a Pendientes/.test(volver().textContent), 'dice de dónde vienes: «Volver a Pendientes»');
    await clic(); ok(A.w.location.hash === '#/mapa/pendientes', 'y regresa a Pendientes');
    await A.ir('#/'); await A.ir('#/mapa/vlan/' + v.id);
    ok(volver().textContent.includes(sede.nombre), 'si se entra desde otro módulo, sube un nivel (a la sede de la VLAN)');
    const largo = A.w.history.length; await clic();
    ok(A.w.location.hash === '#/mapa/sede/' + v.sedeId && A.w.history.length === largo, 'subir de nivel no deja un paso de más en el historial');
    await A.ir('#/mapa/vlan/' + v.id); await A.ir('#/mapa/sede/' + v.sedeId);
    const guardada = db.vlans[v.id]; delete db.vlans[v.id]; A.w.Plataforma.render();
    ok(/Volver a Sedes/.test(volver().textContent), 'si la pantalla anterior se borró (la VLAN), no lleva ahí: sube a Sedes');
    db.vlans[v.id] = guardada; A.w.Plataforma.render();
    await A.ir('#/mapa/sede/' + v.sedeId);
    const buscador = A.doc.querySelector('#buscador'), escribir = async t => { buscador.value = t; buscador.dispatchEvent(new A.w.Event('input')); await pausa(500); };
    const antes = A.w.history.length; await escribir('SW'); await escribir('SW-0'); await escribir('SW-01');
    ok(/buscar\/SW-01$/.test(A.w.location.hash) && A.w.history.length === antes + 1, 'escribir en el buscador deja un solo paso en el historial');
    ok(volver().textContent.includes(sede.nombre), 'en los resultados, «Volver» lleva a donde estabas antes de buscar');
    await clic(); ok(A.w.location.hash === '#/mapa/sede/' + v.sedeId, 'y regresa ahí');
    buscador.value = '';
    const conUno = Object.values(db.sedes).find(x => Object.values(db.switches).filter(w => w.sedeId === x.id).length === 1);
    await A.ir('#/mapa/sede/' + conUno.id);
    ok(/1 switch en esta sede/.test(A.vista()) && /y 1 switch\./.test(A.vista()) && !/1 switches/.test(A.vista()), 'plural correcto: «1 switch en esta sede»');
  }
  await A.ir('#/usuarios'); await pausa(500); ok(/Bitácora de seguridad/.test(A.vista()) && /Crear usuarios/.test(A.vista()), 'el desarrollador ve usuarios, bitácora y el permiso de crear usuarios del jefe');
  { // si el servidor no responde, la pantalla lo dice y ofrece reintentar (antes se quedaba en «Cargando…»)
    const fetchReal = A.w.fetch;
    A.w.fetch = async (url, o) => { if (String(url).includes('/api/usuarios')) throw new Error('red caída'); return fetchReal(url, o); };
    await A.ir('#/'); await A.ir('#/usuarios'); await pausa(500);
    const boton = A.doc.querySelector('#usuarios-tabla .error-carga button');
    ok(/No se pudo cargar: Sin conexión con el servidor/.test(A.vista()) && boton && !/Cargando/.test(A.doc.querySelector('#usuarios-tabla').textContent), 'si falla la carga de usuarios, se explica y hay botón Reintentar');
    A.w.fetch = fetchReal; boton.click(); await pausa(800);
    ok(/admin\.demo/.test(A.doc.querySelector('#usuarios-tabla').textContent), 'Reintentar vuelve a cargar la tabla');
    A.w.fetch = async (url, o) => {   // el servidor dice que el último respaldo fue hace 3 días
      const r = await fetchReal(url, o);
      if (!String(url).includes('/api/usuarios')) return r;
      const d = await r.json(); d.ultimoRespaldo = Date.now() / 1000 - 3 * 86400;
      return new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    await A.ir('#/'); await A.ir('#/usuarios'); await pausa(600);
    const aviso = A.doc.querySelector('#respaldo-estado .texto-peligro');
    ok(aviso && /hace más de 2 días/.test(aviso.textContent) && /servidor\.py respaldar/.test(aviso.textContent), 'respaldo atrasado: aviso en rojo que dice qué hacer');
    A.w.fetch = fetchReal; await A.ir('#/'); await A.ir('#/usuarios'); await pausa(600);
  }
  ok(/Último respaldo: \d/.test(A.vista()) && !/más de 2 días|ningún respaldo/.test(A.vista()), 'el desarrollador ve la fecha del último respaldo, sin alarma porque es reciente');
  await A.ir('#/'); await pausa(700); ok(/Próximamente/.test(A.doc.querySelector('#menu-lateral').textContent) && /Novedades/.test(A.vista()) && /Inventario y custodia/.test(A.vista()), 'el desarrollador ve lo que aún no está aplicado (Próximamente y Novedades)');
  // «Ver como»: solo es la pantalla; el servidor sigue viéndolo como desarrollador
  A.w.__red.acciones['ver-como']({ dataset: { rol: 'tecnico' } }); await pausa(500);
  ok(/Vista previa como Usuario/.test(A.doc.querySelector('#aviso').textContent) && !/Próximamente|Usuarios y seguridad|Equipo/.test(A.doc.querySelector('#menu-lateral').textContent) && !/Novedades/.test(A.vista()), 'ver como Usuario: avisa que es vista previa y esconde lo del desarrollador');
  A.w.__red.acciones['ver-como']({ dataset: { rol: 'lector' } }); await pausa(500);
  ok(/Vista previa como Jefe/.test(A.doc.querySelector('#aviso').textContent) && /Equipo/.test(A.doc.querySelector('#menu-lateral').textContent), 'ver como Jefe: ve «Equipo»');
  A.w.__red.acciones['ver-como']({ dataset: { rol: 'admin' } }); await pausa(500);
  ok(!/Vista previa/.test(A.doc.querySelector('#aviso').textContent) && /Usuarios y seguridad/.test(A.doc.querySelector('#menu-lateral').textContent), 'volver a «mi vista» restaura todo');
  const forzar = await A.w.fetch('/api/yo'); ok((await forzar.json()).rol === 'admin', 'la vista previa no cambia lo que el servidor sabe de la cuenta');

  const J = await abrir('jefe');
  [...J.doc.querySelectorAll('[data-a=demo-entrar]')].find(b => b.dataset.u === 'jefe.demo').click(); await pausa(2500);
  ok(!J.doc.querySelector('#barra').hidden && !/Usuarios y seguridad/.test(J.doc.querySelector('#menu-lateral').textContent) && /Equipo/.test(J.doc.querySelector('#menu-lateral').textContent), 'el jefe entra, ve «Equipo» y no «Usuarios y seguridad»');
  await J.ir('#/vlan/oficina-central-118'); ok(!/Siguiente IP|Eliminar VLAN/.test(J.vista()) && /Exportar/.test(J.vista()), 'el jefe ve la VLAN y puede exportar, pero no editar');
  const r = await J.w.fetch('/api/cambios', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Red': '1' }, body: JSON.stringify({ upserts: [{ col: 'sedes', id: 'x', data: { id: 'x', nombre: 'x' }, base: 0 }] }) });
  ok(r.status === 403, 'aunque el jefe fuerce una petición, el servidor la rechaza');

  await J.ir('#/'); await pausa(900);
  ok(!/Próximamente/.test(J.doc.querySelector('#menu-lateral').textContent) && !/Novedades|Inventario y custodia/.test(J.vista()) && !/v\d/.test(J.doc.querySelector('#version-lateral').offsetParent ? J.doc.querySelector('#version-lateral').textContent : ''), 'el jefe NO ve lo que aún no existe (Próximamente, Novedades)');
  ok(/Equipo/.test(J.vista()) && /Jefe Demo|Usuario Demo|Desarrollador Demo/.test(J.doc.querySelector('#equipo-inicio').textContent), 'el jefe ve en su inicio quién forma el equipo');
  await J.ir('#/usuarios'); await pausa(600);
  ok(/Equipo/.test(J.vista()) && /Último ingreso/.test(J.vista()) && !/Bitácora de seguridad|Dos pasos|Reiniciar clave|Desactivar|Añadir usuario/.test(J.vista()), 'el jefe ve el equipo en solo lectura, sin seguridad y sin botones (aún sin permiso de crear)');
  await J.ir('#/ajustes'); ok(/Jefe \(master\)/.test(J.vista()) && /sin cambiar nada/.test(J.vista()), 'Ajustes dice que es Jefe (master) y que no cambia nada');
  const T = await abrir('tecnico');
  [...T.doc.querySelectorAll('[data-a=demo-entrar]')].find(b => b.dataset.u === 'tecnico.demo').click(); await pausa(2500);
  ok(!/Próximamente|Equipo|Usuarios y seguridad/.test(T.doc.querySelector('#menu-lateral').textContent) && !/Novedades|Inventario y custodia/.test(T.vista()), 'el usuario normal no ve Próximamente, Equipo, Usuarios ni Novedades');
  await T.ir('#/usuarios'); ok(/Sin acceso/.test(T.vista()), 'el usuario normal que escribe la dirección de Usuarios recibe «Sin acceso»');
  const rt = await T.w.fetch('/api/usuarios', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Red': '1' }, body: JSON.stringify({ usuario: 'colado', nombre: 'Colado', rol: 'admin' }) });
  ok(rt.status === 403, 'aunque el usuario normal fuerce la creación de un desarrollador, el servidor lo rechaza');

  console.log('\nErrores de JS en las páginas:', errores.length); errores.forEach(e => console.log('  ', e));
  if (/Traceback|ERROR|Error interno/.test(srvErr)) { console.log('STDERR del servidor:\n' + srvErr); fallas++; }
  console.log('FALLAS:', fallas + errores.length);
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fallas + errores.length ? 1 : 0);
})().catch(e => { console.error('ERROR DE LA PRUEBA', e); srv.kill(); process.exit(2); });
