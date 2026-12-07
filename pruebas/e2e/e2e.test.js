const { JSDOM, VirtualConsole } = require('jsdom');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
const XLSX = require(raiz + 'web/lib/xlsx.full.min.js'), P = require(raiz + 'web/js/parser.js'), D = require(raiz + 'web/js/db.js');

const crypto = require('crypto');
const b32 = x => { const al = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of x.replace(/=+$/, '')) bits += al.indexOf(c).toString(2).padStart(5, '0'); const b = []; for (let i = 0; i + 8 <= bits.length; i += 8) b.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(b); };
const totp = (sec, paso) => { const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(paso)); const h = crypto.createHmac('sha1', b32(sec)).update(buf).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };
const PUERTO = 8792, BASE = 'http://127.0.0.1:' + PUERTO;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
const srv = spawn('python3', [raiz + 'servidor.py', '--puerto', String(PUERTO)], { env: Object.assign({}, process.env, { RED_DATOS: tmp }), stdio: ['ignore', 'ignore', 'pipe'] });
let srvErr = ''; srv.stderr.on('data', d => srvErr += d);
const pausa = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };
const errores = [];

async function abrir(nombre) {
  const jar = {}; const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/scrollTo/.test(e.message)) errores.push(nombre + ': ' + e.message); });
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
      w.__PRUEBAS__ = true; w.confirm = () => true; w.prompt = () => 'BORRAR';
    } });
  const w = dom.window;
  await new Promise(r => w.addEventListener('load', r)); await pausa(400);
  const ctx = { w, doc: w.document, nombre,
    vista: () => w.document.querySelector('#vista').textContent,
    ir: async h => { w.location.hash = h; await pausa(120); },
    enviar: async (formSel, campos) => { const f = w.document.querySelector(formSel); Object.entries(campos || {}).forEach(([k, v]) => { f.querySelector('[name=' + k + ']').value = v; }); f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await pausa(500); },
    toasts: () => [...w.document.querySelectorAll('.toast')].map(t => t.textContent) };
  return ctx;
}

(async () => {
  await pausa(1500);
  const A = await abrir('admin');
  ok(/Primera configuración/.test(A.vista()), 'primer arranque pide crear el administrador');
  await A.enviar('#form-config', { nombre: 'Prueba Admin', usuario: 'prueba.admin', clave: 'Una-clave-larga-93', repetir: 'distinta-clave-0' });
  ok(/no coinciden/.test(A.doc.querySelector('#error-form').textContent), 'avisa si las contraseñas no coinciden');
  await A.enviar('#form-config', { nombre: 'Prueba Admin', usuario: 'prueba.admin', clave: 'Una-clave-larga-93', repetir: 'Una-clave-larga-93' });
  ok(!A.doc.querySelector('#barra').hidden && /Te damos la bienvenida/.test(A.vista()), 'administrador entra y ve la bienvenida de la plataforma');
  ok(!A.doc.querySelector('#nav-usuarios').hidden, 'el administrador ve el menú Usuarios');

  // importar Excel de ejemplo (ficticios, ver fixtures.js)
  const total = D.vacia();
  Object.entries(require('./fixtures').libros()).forEach(([nombre, wb]) => D.fusionar(total, P.parseLibro(XLSX, wb, nombre).datos, { soloNuevos: true }));
  const nIps = Object.keys(total.ips).length, nVlans = Object.keys(total.vlans).length;
  A.w.__red.importar({ datos: JSON.parse(JSON.stringify(total)), avisos: [], archivos: ['prueba'] });
  await pausa(1500);

  // inicio limpio y menú con opciones que se despliegan
  ok(!/Actividad reciente/.test(A.vista()) && !A.doc.querySelector('#actividad'), 'el inicio ya no muestra «Actividad reciente»');
  const caja = k => A.doc.querySelector('.plegable[data-k="' + k + '"]');
  const abierta = k => caja(k).classList.contains('abierto') && !caja(k).querySelector('.sub-items').hidden && caja(k).querySelector('.plegar').getAttribute('aria-expanded') === 'true';
  const cerrada = k => !caja(k).classList.contains('abierto') && caja(k).querySelector('.sub-items').hidden && caja(k).querySelector('.plegar').getAttribute('aria-expanded') === 'false';
  ok(A.doc.querySelectorAll('.plegable').length === 3 && cerrada('mapa') && cerrada('comandos') && cerrada('mod-documentos'), 'en el inicio, Mapa de red, Comandos de switches y Documentos están recogidos');
  await A.ir('#/mapa'); await pausa(300);
  ok(abierta('mapa') && cerrada('comandos'), 'al entrar al Mapa de red se despliegan sus opciones y las demás siguen recogidas');
  caja('mapa').querySelector('.plegar').click(); await pausa(50);
  ok(cerrada('mapa') && caja('mapa').querySelector('.item.actual'), 'se puede recoger; el título sigue marcado para saber dónde estás');
  await A.ir('#/mapa/switches'); await pausa(300);
  ok(cerrada('mapa'), 'moverse dentro de la misma sección respeta lo que elegiste (no se reabre)');
  caja('mapa').querySelector('.plegar').click(); await pausa(50);
  ok(abierta('mapa') && A.doc.querySelector('.plegable[data-k="mapa"] .sub-items .item.activo'), 'se vuelve a desplegar y marca la opción actual');
  ok(JSON.parse(A.w.localStorage.getItem('menu-abierto')).includes('mapa'), 'recuerda lo desplegado en este navegador');
  await A.ir('#/comandos'); await pausa(300);
  ok(abierta('comandos') && abierta('mapa'), 'Comandos de switches se despliega al entrar y no recoge lo demás');
  await A.ir('#/'); await pausa(300);
  // un módulo nuevo con sub-opciones se despliega solo, sin tocar plataforma.js
  A.w.Plataforma.modulo({ id: 'prueba-sub', nombre: 'Prueba sub', seccion: 'prueba-sub', menu: { grupo: 'Pruebas', texto: 'Prueba sub', icono: 'archivos',
    sub: r => [{ href: '#/prueba-sub', texto: 'Uno', activo: r.seccion === 'prueba-sub' && !r.resto }, { href: '#/prueba-sub/dos', texto: 'Dos', activo: r.resto === 'dos' }] },
    puedeVer: () => true, vista: () => '<h1>Prueba sub</h1>' });
  A.w.Plataforma.render(); await pausa(100);
  ok(cerrada('mod-prueba-sub'), 'un módulo con sub-opciones aparece plegable y recogido');
  await A.ir('#/prueba-sub/dos'); await pausa(300);
  ok(abierta('mod-prueba-sub') && /Dos/.test(caja('mod-prueba-sub').querySelector('.item.activo').textContent), 'al entrar a su página se despliega y marca la sub-opción actual');
  await A.ir('#/'); await pausa(300);
  ok(A.doc.querySelector('#sync').textContent === 'Guardado', 'indicador: Guardado');
  const r1 = await A.w.fetch('/api/datos?desde=0').then(r => r.json());
  ok(r1.registros.ips.length === nIps && r1.registros.vlans.length === nVlans, 'el servidor recibió las ' + nIps + ' IPs y ' + nVlans + ' VLANs');
  ok(r1.registros.ips.every(x => x._rev > 0) && Object.keys(A.w.__red.db.ips).length === nIps, 'el cliente conserva la revisión de cada IP');

  // crear técnico y jefe
  await A.ir('#/usuarios'); ok(/Añadir usuario/.test(A.vista()), 'pantalla de usuarios');
  A.w.__red.acciones['nuevo-usuario'](); await A.enviar('#form-usuario', { nombre: 'Técnico Uno', usuario: 'tec1', rol: 'tecnico' });
  const cod1 = A.doc.querySelector('.codigo').textContent; ok(cod1.length >= 8, 'se muestra el código temporal del técnico');
  A.w.__red.acciones.cerrar();
  A.w.__red.acciones['nuevo-usuario'](); await A.enviar('#form-usuario', { nombre: 'Jefe Área', usuario: 'jefe', rol: 'lector' });
  const cod2 = A.doc.querySelector('.codigo').textContent;

  // el técnico entra
  const T = await abrir('tecnico');
  ok(/Entra con tu usuario/.test(T.vista()), 'sin sesión se ve el login');
  await T.enviar('#form-login', { usuario: 'tec1', clave: 'mala-mala-mala' });
  ok(/incorrectos/.test(T.doc.querySelector('#error-form').textContent), 'login incorrecto muestra error');
  await T.enviar('#form-login', { usuario: 'tec1', clave: cod1 });
  ok(/Elige tu contraseña/.test(T.vista()), 'primer ingreso obliga a elegir contraseña');
  await T.enviar('#form-clave', { actual: cod1, nueva: 'Mi-clave-propia-77', repetir: 'Mi-clave-propia-77' });
  ok(!T.doc.querySelector('#barra').hidden && !T.doc.querySelector('#nav-usuarios'), 'usuario (técnico) entra y NO ve Usuarios ni Equipo');
  ok(Object.keys(T.w.__red.db.ips).length === nIps, 'el técnico recibe los ' + nIps + ' registros');

  // el jefe (solo lectura)
  const J = await abrir('jefe');
  await J.enviar('#form-login', { usuario: 'jefe', clave: cod2 });
  await J.enviar('#form-clave', { actual: cod2, nueva: 'Otra-clave-segura-55', repetir: 'Otra-clave-segura-55' });
  ok(!J.doc.querySelector('#barra').hidden, 'el jefe entra');
  await J.ir('#/'); ok(!/Añadir sede|Añadir VLAN/.test(J.vista()), 'el jefe NO ve botones de crear');
  await J.ir('#/vlan/centro-123'); ok(!/Siguiente IP|Eliminar VLAN|llenar/.test(J.vista()) && !J.doc.querySelector('.zona-peligro'), 'el jefe NO ve botones de edición ni de eliminar en una VLAN');
  J.w.__red.modalEditar('centro|10.20.23.3'); ok(!!J.doc.querySelector('#form-ip fieldset[disabled]') && !J.doc.querySelector('#form-ip button[type=submit]'), 'el jefe ve la ficha en solo lectura (sin Guardar)');
  J.w.__red.acciones.cerrar();
  await J.ir('#/datos'); ok(!/Importar desde Excel|Respaldo/.test(J.vista()), 'el jefe NO ve importar ni respaldo');
  // intento de escribir saltándose la interfaz
  const hack = await J.w.fetch('/api/cambios', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Red': '1' }, body: JSON.stringify({ upserts: [{ col: 'sedes', id: 'x', data: { id: 'x', nombre: 'x' }, base: 0 }] }) });
  ok(hack.status === 403, 'aunque el jefe fuerce la petición, el servidor la rechaza (403)');

  // captura rápida del técnico
  await T.ir('#/vlan/centro-130'); ok(T.doc.querySelectorAll('#tabla tbody tr').length > 30 && !T.doc.querySelector('.cap'), 'la VLAN se ve como tabla limpia (sin casillas)');
  ok(/Haz clic en una IP/.test(T.vista()) && /Guardar y siguiente|llenar/.test(T.vista()), 'la VLAN explica cómo llenar los datos');
  T.doc.querySelector('#tabla tbody tr[data-rid="centro|10.20.30.9"]').click(); await pausa(200);
  const fm = T.doc.querySelector('#form-ip'); ok(!!fm && T.doc.querySelector('#modal').open, 'al hacer clic en una IP se abre la ventana para llenar los datos');
  ok(T.doc.activeElement && T.doc.activeElement.name === 'nombre', 'el cursor queda listo en “Usuario o descripción”');
  fm.querySelector('[name=nombre]').value = 'Equipo de prueba'; fm.querySelector('[name=inventario]').value = '1190-5555';
  const swGi = Object.values(T.w.__red.db.switches).find(w => w.sedeId === 'centro' && w.tipoPuertos === 'Gi');
  fm.querySelector('[name=switchNombre]').value = swGi.nombre; fm.querySelector('[name=switchNombre]').dispatchEvent(new T.w.Event('change', { bubbles: true }));
  ok(fm.querySelector('[name=prefijo]').value === 'Gi', 'al elegir un switch Gigabit se sugiere Gi');
  fm.querySelector('[name=puertoNum]').value = '1/0/7';
  const antesSig = [...T.doc.querySelectorAll('#tabla tbody tr')].map(t => t.dataset.rid); const idxSig = antesSig.indexOf('centro|10.20.30.9');
  T.w.__red.acciones['guardar-siguiente']({ closest: () => fm }); await pausa(1200);
  const rr = T.w.__red.db.ips['centro|10.20.30.9'];
  ok(rr.nombre === 'Equipo de Prueba' && rr.inventario === '1190-5555' && rr.puerto === 'Gi1/0/7' && rr.estado === 'en uso', 'ventana: IP guardada (puerto Gi1/0/7, estado en uso automático)');
  ok(T.doc.querySelector('#modal').open && T.doc.querySelector('#form-ip').dataset.rid === antesSig[idxSig + 1], '“Guardar y siguiente” abre la ficha de la IP que sigue (' + (T.doc.querySelector('#form-ip') || { dataset: {} }).dataset.rid + ')');
  T.w.__red.acciones.cerrar();
  const srvIp = (await A.w.fetch('/api/datos?desde=0').then(r => r.json())).registros.ips.find(x => x.ip === '10.20.30.9');
  ok(srvIp && srvIp.puerto === 'Gi1/0/7', 'el servidor tiene el cambio del técnico');

  // sincronización hacia el admin y el jefe
  await A.w.__red.Sync.sondear(); await J.w.__red.Sync.sondear();
  ok(A.w.__red.db.ips['centro|10.20.30.9'].puerto === 'Gi1/0/7' && J.w.__red.db.ips['centro|10.20.30.9'].inventario === '1190-5555', 'admin y jefe ven el cambio sin recargar');

  await J.ir('#/historial'); await pausa(600); ok(/Técnico Uno/.test(J.vista()) && /Últimos 7 días/.test(J.vista()) && J.doc.querySelectorAll('#tabla tbody tr').length > 0, 'el jefe ve la actividad por persona (quién hizo cuántos cambios)');
  // conflicto: admin y técnico editan la misma IP
  A.w.__red.modalEditar('centro|10.20.30.9'); T.w.__red.modalEditar('centro|10.20.30.9');
  const fa = A.doc.querySelector('#form-ip'); fa.querySelector('[name=nombre]').value = 'Edición del admin';
  const ft = T.doc.querySelector('#form-ip'); ft.querySelector('[name=nombre]').value = 'Edición del técnico';
  fa.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(900);
  ft.dispatchEvent(new T.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(900);
  ok(T.toasts().some(t => /Otra persona cambió/.test(t)), 'el técnico recibe aviso de conflicto');
  ok(T.w.__red.db.ips['centro|10.20.30.9'].nombre === 'Edición del Admin', 'el técnico ve la versión que ganó (la del admin)');

  // historial con usuario real
  const h = await A.w.fetch('/api/historial?ip=10.20.30.9').then(r => r.json());
  ok(h.items.some(i => i.por === 'Técnico Uno') && h.items.some(i => i.por === 'Prueba Admin'), 'el historial registra a cada persona con su cuenta');

  // mapa de puertos, switches
  await A.ir('#/switches'); ok(/Tipo de puertos/.test(A.vista()) && /GigabitEthernet|FastEthernet/.test(A.vista()), 'lista de switches con tipo de puertos');
  A.doc.querySelector('[data-a=ver-switch]').click(); await pausa(150);
  ok(A.doc.querySelectorAll('.pto.usado').length > 0 && /Mapa de puertos/.test(A.vista()), 'mapa de puertos con puertos ocupados');
  // nuevo switch con tipo Fa
  const sw77 = A.w.RedDB.crearSwitch(A.w.__red.db, 'centro', 'SW77', { descripcion: 'Prueba', tipoPuertos: 'Fa', cantidad: 24, modelo: 'X', ipGestion: '10.20.1.77' });
  ok(A.w.__red.db.switches[sw77] && A.w.__red.db.switches[sw77].nombre === 'SW-77' && A.w.__red.db.switches[sw77].tipoPuertos === 'Fa', 'switch nuevo con tipo Fa y 24 puertos (el nombre queda SW-77)');
  await pausa(800);
  // aviso de tipo incorrecto en modal
  let preguntas = []; A.w.confirm = m => { preguntas.push(m); return false; };
  A.w.__red.modalEditar('centro|10.20.30.10'); const f2 = A.doc.querySelector('#form-ip');
  f2.querySelector('[name=switchNombre]').value = 'sw77'; f2.querySelector('[name=prefijo]').value = 'Gi'; f2.querySelector('[name=puertoNum]').value = '0/3'; f2.querySelector('[name=nombre]').value = 'x';
  f2.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(300);
  ok(preguntas.length === 1 && /FastEthernet/.test(preguntas[0]), 'avisa si el puerto Gi no coincide con un switch FastEthernet');
  A.w.__red.acciones.cerrar();

  // lector no puede escribir ni por consola de la app
  const antes = J.w.__red.db.ips['centro|10.20.30.11'].nombre;
  J.w.__red.db.ips['centro|10.20.30.11'].nombre = 'manipulado'; await J.w.__red.Sync.guardar().catch(() => {}); await pausa(300);
  const srv11 = (await A.w.fetch('/api/datos?desde=0').then(r => r.json())).registros.ips.find(x => x.ip === '10.20.30.11');
  ok(srv11.nombre === antes, 'manipular los datos desde el navegador del jefe no cambia nada en el servidor');
  ok(J.w.__red.db.ips['centro|10.20.30.11'].nombre === antes, 'y su copia local se vuelve a alinear con el servidor');


  // ----- flujo nuevo: sede → VLAN → IPs, todo desde la página -----
  A.w.__red.acciones['nueva-sede'](); await A.enviar('#form-sede', { nombre: 'Sagüera' }); await pausa(500);
  ok(A.w.location.hash === '#/mapa/sede/saguera' && /Sagüera/.test(A.vista()), 'al crear la sede se abre su página');
  ok(/Para documentar esta sede/.test(A.vista()), 'la sede vacía muestra la guía de pasos');
  ok(!A.doc.querySelector('#form-vlan') && !A.doc.querySelector('#modal').open, 'crear la sede solo guarda el nombre: no se abre nada más');
  A.w.__red.acciones['nueva-vlan']({ dataset: { sede: 'saguera' } });
  const fv = A.doc.querySelector('#form-vlan'); ok(!!fv && fv.querySelector('[name=sedeId]').value === 'saguera', 'el botón + VLAN de la sede abre el formulario con la sede ya elegida');
  ok(fv.querySelector('[name=desde]').value === '3' && fv.querySelector('[name=hasta]').value === '254', 'por defecto las IPs empiezan en la .3 y terminan en la .254');
  const nv = fv.querySelector('[name=numero]'); nv.value = '140'; nv.dispatchEvent(new A.w.Event('input', { bubbles: true }));
  ok(fv.querySelector('[name=prefijo]').value === '10.20.40', 'sugiere la red 10.20.40 según el número de VLAN');
  ok(/252 IPs: de 10\.20\.40\.3 a 10\.20\.40\.254/.test(A.doc.querySelector('#prev-vlan').textContent), 'vista previa: ' + A.doc.querySelector('#prev-vlan').textContent);
  await A.enviar('#form-vlan', { nombre: 'Oficinas', desde: '2', hasta: '30' });
  ok(A.w.location.hash === '#/mapa/vlan/saguera-140', 'después de crear la VLAN se abre la vista normal de la VLAN');
  ok(Object.values(A.w.__red.db.ips).filter(x => x.vlanId === 'saguera-140').length === 29 && !A.w.__red.db.ips['saguera|10.20.40.1'], 'VLAN con el rango pedido (29 IPs, de .2 a .30)');
  ok(A.doc.querySelectorAll('#tabla tbody tr').length === 29, 'la VLAN muestra esas 29 filas listas para llenar');
  A.w.__red.acciones['nueva-ip'](); await A.enviar('#form-nueva-ip', { ip: '10.20.40.100-105' });
  ok(A.w.__red.db.ips['saguera|10.20.40.105'] && A.doc.querySelectorAll('#tabla tbody tr').length === 35, 'agregar un rango de IPs (6 nuevas)');
  A.w.__red.acciones['nueva-ip'](); await A.enviar('#form-nueva-ip', { ip: 'hola' }); ok(/Escribe una IP/.test(A.doc.querySelector('.toast.mal') ? [...A.doc.querySelectorAll('.toast.mal')].map(t => t.textContent).join() : ''), 'IP escrita mal: mensaje claro');
  A.w.__red.acciones.cerrar();
  await pausa(900);
  const srvV = (await A.w.fetch('/api/datos?desde=0').then(r => r.json())).registros;
  ok(srvV.sedes.some(x => x.id === 'saguera') && srvV.ips.filter(x => x.vlanId === 'saguera-140').length === 35, 'el servidor guardó la sede nueva con sus 35 IPs');
  A.w.__red.acciones['nueva-vlan']({ dataset: { sede: 'saguera' } });
  const nv2 = A.doc.querySelector('#form-vlan [name=numero]'); nv2.value = '141'; nv2.dispatchEvent(new A.w.Event('input', { bubbles: true }));
  await A.enviar('#form-vlan', { nombre: '' });
  const v141 = Object.values(A.w.__red.db.ips).filter(x => x.vlanId === 'saguera-141');
  ok(v141.length === 252 && A.w.__red.db.ips['saguera|10.20.41.3'] && !A.w.__red.db.ips['saguera|10.20.41.2'] && A.w.__red.db.ips['saguera|10.20.41.254'], 'VLAN 141 con valores por defecto: 252 IPs, de .3 a .254 (nombre del área se pone después)');
  // la MISMA red en OTRA sede es válida: cada sede es una red aparte (VLAN 119 en Norte y en Sagüera)
  const centro130 = JSON.stringify(A.w.__red.db.ips['centro|10.20.30.9']); const nCentro = Object.values(A.w.__red.db.ips).filter(x => x.sedeId === 'centro').length;
  A.w.__red.acciones['nueva-vlan']({ dataset: { sede: 'saguera' } });
  const nv3 = A.doc.querySelector('#form-vlan [name=numero]'); nv3.value = '130'; nv3.dispatchEvent(new A.w.Event('input', { bubbles: true }));
  ok(/Se crearán 252 IPs/.test(A.doc.querySelector('#prev-vlan').textContent) && !A.doc.querySelector('#prev-vlan').classList.contains('alerta'), 'la misma red 10.20.30.x en otra sede no da aviso: ' + A.doc.querySelector('#prev-vlan').textContent);
  await A.enviar('#form-vlan', { nombre: 'Misma red que Centro' });
  ok(A.w.__red.db.vlans['saguera-130'] && A.w.__red.db.ips['saguera|10.20.30.3'] && Object.values(A.w.__red.db.ips).filter(x => x.vlanId === 'saguera-130').length === 252, 'VLAN 130 y las mismas IPs creadas también en la otra sede');
  ok(JSON.stringify(A.w.__red.db.ips['centro|10.20.30.9']) === centro130 && Object.values(A.w.__red.db.ips).filter(x => x.sedeId === 'centro').length === nCentro, 'y la sede Centro no se tocó');
  await A.ir('#/buscar/10.20.30.9'); ok(/Centro/.test(A.vista()) && /Sagüer/.test(A.vista()), 'al buscar una IP aparecen las dos sedes: ' + (A.vista().match(/\d+ direcciones/) || [''])[0]);
  // dentro de la MISMA sede sí hay choque
  A.w.__red.acciones['nueva-vlan']({ dataset: { sede: 'saguera' } });
  const nv4 = A.doc.querySelector('#form-vlan [name=numero]'); nv4.value = '143'; nv4.dispatchEvent(new A.w.Event('input', { bubbles: true }));
  const pf4 = A.doc.querySelector('#form-vlan [name=prefijo]'); pf4.value = '10.20.40'; pf4.dispatchEvent(new A.w.Event('input', { bubbles: true }));
  ok(/misma sede/.test(A.doc.querySelector('#prev-vlan').textContent) && A.doc.querySelector('#prev-vlan').classList.contains('alerta'), 'dentro de la misma sede la vista previa avisa del choque');
  await A.enviar('#form-vlan', { nombre: 'Choque' });
  ok(!A.w.__red.db.vlans['saguera-143'] && [...A.doc.querySelectorAll('.toast.mal')].some(t => /No se creó la VLAN/.test(t.textContent) && /misma sede/.test(t.textContent)), 'dentro de la misma sede no se crea nada a medias');
  A.w.__red.acciones.cerrar();
  const swC = A.w.RedDB.crearSwitch(A.w.__red.db, 'saguera', 'SW1', { ubicacion: 'Documentación, piso 2', tipoPuertos: 'Gi', cantidad: 24 });
  ok(A.w.__red.db.switches[swC].ubicacion === 'DOCUMENTACIÓN, PISO 2' && A.w.__red.db.switches[swC].nombre === 'SW-01', 'el switch guarda su CRT (en mayúsculas) y su nombre en forma única');
  ['10.20.40.5', '10.20.40.6', '10.20.40.7'].forEach((ip, i) => Object.assign(A.w.__red.db.ips['saguera|' + ip], { switchId: swC, puerto: 'Gi1/0/' + (i + 1), departamento: i < 2 ? 'Tesorería' : 'Documentación', nombre: 'x' + i, estado: 'en uso' }));
  await A.w.__red.Sync.guardar();
  await A.ir('#/switch/' + swC); A.w.__red.render();
  ok(/CRT: DOCUMENTACIÓN, PISO 2/.test(A.vista()) && /Atiende: Tesorería \(2\), Documentación \(1\)/.test(A.vista()), 'el switch muestra dónde está y qué áreas atiende: ' + (A.vista().match(/CRT:[^]*?Puertos/) || [''])[0].slice(0, 120));
  await A.ir('#/switches'); ok(/CRT/.test(A.vista()) && /Áreas que atiende/.test(A.vista()) && /DOCUMENTACIÓN, PISO 2/.test(A.vista()), 'la lista de switches muestra ubicación y áreas');
  A.w.__red.modalEditar('saguera|10.20.40.20'); const fp = A.doc.querySelector('#form-ip'), pn = fp.querySelector('[name=puertoNum]');
  fp.querySelector('[name=prefijo]').value = 'Fa'; fp.querySelector('[name=prefijo]').dispatchEvent(new A.w.Event('change', { bubbles: true })); const ejFa = pn.placeholder;
  fp.querySelector('[name=prefijo]').value = 'Gi'; fp.querySelector('[name=prefijo]').dispatchEvent(new A.w.Event('change', { bubbles: true })); const ejGi = pn.placeholder;
  ok(ejFa === '0/9' && ejGi === '1/0/3', 'el ejemplo de puerto cambia: Fa → ' + ejFa + ' · Gi → ' + ejGi);
  let pregSw = []; A.w.confirm = m => { pregSw.push(m); return true; };
  fp.querySelector('[name=switchNombre]').value = 'sw 07'; fp.querySelector('[name=puertoNum]').value = '1/0/3';
  fp.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(400);
  const sw07 = Object.values(A.w.__red.db.switches).find(w => w.sedeId === 'saguera' && w.nombre === 'SW-07');
  ok(pregSw.length === 1 && /SW-07/.test(pregSw[0]) && sw07 && A.w.__red.db.ips['saguera|10.20.40.20'].switchId === sw07.id && A.w.__red.db.ips['saguera|10.20.40.20'].puerto === 'Gi1/0/3', 'al escribir un switch que no existe se pregunta y se añade (puerto Gi1/0/3)');
  A.w.__red.modalEditar('saguera|10.20.40.20'); const fmo = A.doc.querySelector('#form-ip'), cm = () => fmo.querySelector('#caja-motivo');
  const poner = v => { fmo.querySelector('[name=estado]').value = v; fmo.querySelector('[name=estado]').dispatchEvent(new A.w.Event('change', { bubbles: true })); };
  poner('en uso'); const oculto = cm().hidden; poner('pendiente'); const pend = !cm().hidden && /sigue pendiente/.test(cm().textContent); poner('sin revisar'); const rev = !cm().hidden && /no se ha revisado/.test(cm().textContent);
  ok(oculto && pend && rev, 'la casilla del motivo solo sale con «pendiente» y «sin revisar», con su propio texto');
  A.w.__red.acciones.cerrar();
  A.w.__red.modalEditar('saguera|10.20.40.5'); const fc = A.doc.querySelector('#form-ip');
  const crtAntes = fc.querySelector('[name=crt]').value; fc.querySelector('[name=crt]').value = 'Archivo, sótano';
  fc.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(300);
  ok(crtAntes === 'DOCUMENTACIÓN, PISO 2' && A.w.__red.db.switches[swC].ubicacion === 'ARCHIVO, SÓTANO', 'el CRT se ve y se cambia desde la ventana de la IP (queda en el switch)');
  A.w.__red.modalEditar('saguera|10.20.40.21'); const fq = A.doc.querySelector('#form-ip'); let avisos2 = []; A.w.confirm = m => { avisos2.push(m); return false; };
  fq.querySelector('[name=puertoNum]').value = 'abc'; fq.querySelector('[name=prefijo]').value = 'Fa';
  fq.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(200);
  ok(avisos2.length === 1 && /no parece un número de puerto/.test(avisos2[0]), 'avisa si el puerto está escrito raro');
  A.w.confirm = () => true; A.w.__red.acciones.cerrar();
  await A.ir('#/sede/saguera'); ok(/VLAN 140/.test(A.vista()) && /switch(es)? en esta sede/.test(A.vista()) && !!A.doc.querySelector('a[href="#/mapa/switches"]'), 'la página de la sede lista su VLAN y enlaza a sus switches (sin repetir la tabla)');
  Object.assign(A.w.__red.db.ips['saguera|10.20.40.30'], { estado: 'pendiente', ipAnterior: '192.168.1.30', fecha: '', nombre: 'Prueba cambio', motivo: 'PC con contraseña', switchId: '', puerto: '' });
  await A.ir('#/revisar'); A.w.__red.render();
  ok(A.w.location.hash === '#/mapa/pendientes' && /Pendientes/.test(A.vista()), 'el enlace viejo #/revisar lleva a Pendientes');
  ok(/192\.168\.1\.30 → 10\.20\.40\.30/.test(A.vista()) && /PC con contraseña/.test(A.vista()), 'Pendientes muestra IP vieja → IP nueva y el motivo');
  ok(!!A.doc.querySelector('tr[data-rid="saguera|10.20.40.30"] .falta'), 'un dato que falta (switch y puerto) se marca en rojo sin cambiar el estado');
  A.w.__red.db.ips['saguera|10.20.40.30'].ipAnterior = ''; A.w.__red.render();
  ok(/10\.20\.40\.30/.test(A.vista()) && !/falta<\/span>\s*→/.test(A.doc.querySelector('#tabla').innerHTML), 'sin IP vieja no se marca nada: solo se muestra la IP nueva');
  A.w.__red.acciones['cambio-hecho']({ dataset: { rid: 'saguera|10.20.40.30' }, checked: true }); await pausa(300);
  const ch = A.w.__red.db.ips['saguera|10.20.40.30'];
  ok(ch.estado === 'en uso' && ch.fecha === new Date().toISOString().slice(0, 10) && ch.motivo === '', 'marcar la casilla deja la IP en uso con la fecha de hoy y sin motivo');
  await A.ir('#/sede/saguera');
  A.w.__red.acciones['editar-sede'](); await A.enviar('#form-sede', { nombre: 'Sagüera Centro' });
  ok(A.w.__red.db.sedes.saguera.nombre === 'Sagüera Centro', 'se puede cambiar el nombre de la sede');
  A.w.__red.acciones['eliminar-sede'](); ok([...A.doc.querySelectorAll('.toast.mal')].some(t => /no coincide/.test(t.textContent)) && A.w.__red.db.sedes.saguera, 'una sede con datos no se borra si no se escribe bien su nombre');

  // ----- borrar sin perder el lugar -----
  const R = A.w.RedDB, dbx = A.w.__red.db, sb = R.crearSede(dbx, 'Sede Borrar');
  R.crearVlan(dbx, { sedeId: sb, numero: '150', nombre: 'Uno', prefijo: '10.20.50', desde: 3, hasta: 10 });
  R.crearVlan(dbx, { sedeId: sb, numero: '151', nombre: 'Dos', prefijo: '10.20.51', desde: 3, hasta: 10 });
  const swb = R.crearSwitch(dbx, sb, 'SW1', { ubicacion: 'X-1' }); dbx.ips[sb + '|10.20.51.3'].switchId = swb; await A.w.__red.Sync.guardar();
  await A.ir('#/sede/' + sb); A.w.confirm = () => true;
  ok(!!A.doc.querySelector('.zona-peligro [data-a="eliminar-sede"]') && /2 VLANs/.test(A.doc.querySelector('.zona-peligro').textContent) && !/Eliminar sede/.test(A.doc.querySelector('details.mas').textContent), 'la página de la sede muestra «Eliminar sede» en una zona de peligro a la vista, con lo que se borraría');
  A.doc.querySelector('[data-a="eliminar-vlan"][data-id="' + sb + '-150"]').click(); await pausa(300);
  ok(A.w.location.hash === '#/mapa/sede/' + sb && !dbx.vlans[sb + '-150'] && /VLAN 151/.test(A.vista()) && !/VLAN 150/.test(A.vista()), 'borrar una VLAN desde su sede te deja en la sede, con la lista al día');
  await A.ir('#/vlan/' + sb + '-151'); const pr0 = A.w.prompt; A.w.prompt = () => '151';
  ok(!!A.doc.querySelector('.zona-peligro [data-a="eliminar-vlan"]'), 'la página de la VLAN muestra «Eliminar VLAN» en una zona de peligro a la vista');
  A.doc.querySelector('.zona-peligro [data-a="eliminar-vlan"]').click(); await pausa(300);
  ok(A.w.location.hash === '#/mapa/sede/' + sb && !dbx.vlans[sb + '-151'], 'borrar una VLAN desde su página te lleva a su sede, no al inicio');
  R.crearVlan(dbx, { sedeId: sb, numero: '152', nombre: 'Tres', prefijo: '10.20.52', desde: 3, hasta: 10 }); dbx.ips[sb + '|10.20.52.3'].nombre = 'Alguien'; dbx.ips[sb + '|10.20.52.3'].estado = 'en uso';
  await A.ir('#/mapa'); A.w.prompt = () => 'sede borrar';
  A.doc.querySelector('[data-a="eliminar-sede"][data-id="' + sb + '"]').click(); await pausa(300);
  ok(A.w.location.hash === '#/mapa' && !dbx.sedes[sb] && !Object.values(dbx.vlans).some(v => v.sedeId === sb) && !Object.values(dbx.ips).some(r => r.sedeId === sb) && !dbx.switches[swb],
    'borrar una sede con datos (escribiendo su nombre) se lleva sus VLANs, IPs y switches, y te deja en la lista de sedes');
  A.w.prompt = pr0;

  // ----- exportar -----
  await A.w.__red.cargarXlsx(); // la librería de Excel se carga solo cuando se necesita
  let libro; A.w.XLSX.writeFile = (wb, nombre) => { libro = { wb, nombre }; };
  A.w.__red.acciones.exportar({ dataset: { alcance: 'sede', id: 'saguera' } });
  await A.enviar('#form-exportar', { formato: 'excel' });
  ok(libro && ['Todo', 'Switches y puertos', 'Switches'].every(n => libro.wb.SheetNames.includes(n)) && libro.wb.SheetNames.length === 6, 'Excel de la sede: ' + (libro && libro.wb.SheetNames.join(', ')));
  ok(/Sag/.test(libro.nombre), 'nombre del archivo: ' + libro.nombre);
  let impreso = 0; A.w.print = () => { impreso++; };
  A.w.__red.acciones.exportar({ dataset: { alcance: 'vlan', id: 'centro-130' } });
  const fe = A.doc.querySelector('#form-exportar'); fe.querySelector('[name=formato]').value = 'pdf'; fe.querySelector('[name=formato]').dispatchEvent(new A.w.Event('change', { bubbles: true }));
  ok(fe.querySelector('[name=libres]').checked === false, 'al elegir PDF se desmarcan las IPs libres por defecto');
  fe.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(300);
  const inf = A.doc.querySelector('#informe');
  ok(impreso === 1 && A.doc.body.classList.contains('imprimiendo') && /Direccionamiento IP/.test(inf.textContent) && /VLAN 130/.test(inf.textContent), 'PDF: informe armado y cuadro de impresión abierto');
  ok(!/Punto libre/i.test(inf.textContent) && inf.querySelectorAll('tbody tr').length < 37 && inf.querySelectorAll('tbody tr').length > 0, 'el PDF sin libres trae solo las IPs con datos (' + inf.querySelectorAll('tbody tr').length + ' filas)');
  A.w.dispatchEvent(new A.w.Event('afterprint')); ok(!A.doc.body.classList.contains('imprimiendo') && inf.innerHTML === '', 'al cerrar la impresión la página vuelve a la normalidad');
  // el jefe también puede exportar
  J.w.__red.acciones.exportar({ dataset: { alcance: 'todo', id: '' } }); ok(!!J.doc.querySelector('#form-exportar'), 'el jefe (solo lectura) puede exportar');
  J.w.__red.acciones.cerrar();


  // ----- seguridad en la interfaz: bitácora, dos pasos, aviso al administrador -----
  await A.ir('#/usuarios'); await pausa(500);
  ok(/Bitácora de seguridad/.test(A.vista()) && /Entró/.test(A.doc.querySelector('#eventos-tabla').textContent) && /Intento fallido/.test(A.doc.querySelector('#eventos-tabla').textContent), 'el administrador ve la bitácora de seguridad (accesos e intentos fallidos)');
  await A.ir('#/'); ok(/Recomendado: activa la verificación en dos pasos/.test(A.doc.querySelector('#aviso').textContent), 'el administrador sin dos pasos ve la recomendación');
  await A.w.__red.acciones['2fa-activar'](); await pausa(600);
  const secTxt = A.doc.querySelector('.secreto').textContent.replace(/\s+/g, '');
  ok(!!A.doc.querySelector('.qr svg') && /^[A-Z2-7]{32}$/.test(secTxt), 'dos pasos: se muestra el código QR y la clave manual');
  const paso0 = Math.floor(Date.now() / 30000);
  await A.enviar('#form-2fa-activar', { codigo: '000000' }); ok(!!A.doc.querySelector('#form-2fa-activar') && A.w.__red.yo.dosPasos === false, 'dos pasos: un código falso no activa nada');
  await A.enviar('#form-2fa-activar', { codigo: totp(secTxt, paso0) }); ok(A.w.__red.yo.dosPasos === true && !/Recomendado/.test(A.doc.querySelector('#aviso').textContent), 'dos pasos: se activa con el código de la app y desaparece la recomendación');
  await A.w.__red.acciones.salir(); await pausa(300);
  const L1 = A.doc.querySelector('#form-login'); L1.querySelector('[name=usuario]').value = 'prueba.admin'; L1.querySelector('[name=clave]').value = 'Una-clave-larga-93';
  L1.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(700);
  ok(!A.doc.querySelector('#campo-codigo').hidden && /código/i.test(A.doc.querySelector('#error-form').textContent), 'login: pide el código de la app después de la contraseña');
  const L2 = A.doc.querySelector('#form-login'); L2.querySelector('[name=codigo]').value = totp(secTxt, paso0 + 1);
  L2.dispatchEvent(new A.w.Event('submit', { bubbles: true, cancelable: true })); await pausa(1200);
  ok(!A.doc.querySelector('#barra').hidden && A.w.__red.yo.dosPasos === true, 'login: con contraseña y código entra');
  await A.ir('#/usuarios'); await pausa(500); ok(/Quitar dos pasos|sí/.test(A.vista()), 'la lista de usuarios muestra quién tiene dos pasos');

  // ----- plataforma: menú, inicio, módulos y ajustes -----
  await A.ir('#/');
  const menuTxt = A.doc.querySelector('#menu-lateral').textContent;
  ok(!A.doc.querySelector('#lateral').hidden && /Mapa de red/.test(menuTxt) && /Calculadora de subredes/.test(menuTxt) && /Ajustes/.test(menuTxt), 'el menú lateral muestra los módulos de la plataforma');
  ok(!!A.doc.querySelector('.metricas') && /IPs registradas/.test(A.vista()) && /datos por completar/.test(A.vista()), 'el inicio muestra el resumen del Mapa de red');
  await A.ir('#/vlan/centro-123'); ok(A.w.location.hash === '#/mapa/vlan/centro-123' && /VLAN 123/.test(A.vista()), 'los enlaces viejos del Mapa (#/vlan/…) se abren en #/mapa/…');
  ok(A.doc.querySelector('#menu-lateral .item.activo') && /Sedes/.test(A.doc.querySelector('#menu-lateral .item.activo').textContent) && /Mapa de red/.test(A.doc.querySelector('#titulo-barra').textContent), 'el menú marca dónde estás y la barra dice el módulo');
  const ipC = Object.values(A.w.__red.db.ips).find(r => r.estado === 'en uso');
  Object.assign(ipC, { switchId: '', puerto: '', departamento: 'Prueba' }); A.w.__red.render();
  await A.ir('#/mapa/completar'); ok(/Por completar/.test(A.vista()) && !!A.doc.querySelector('tr[data-rid="' + ipC.id + '"] .falta'), '«Por completar» lista la IP en uso sin switch ni puerto, marcada en rojo');
  ok(ipC.estado === 'en uso', 'el dato que falta no le cambia el estado');
  await A.ir('#/herramientas/subredes'); const cr = A.doc.querySelector('#calc-red'); cr.value = '10.20.30.77/26'; cr.dispatchEvent(new A.w.Event('input', { bubbles: true })); await pausa(100);
  ok(/10\.20\.30\.64\/26/.test(A.vista()) && /255\.255\.255\.192/.test(A.vista()) && /62 equipos/.test(A.vista()), 'la calculadora da red, máscara y equipos de una /26');
  ok(/VLAN 130/.test(A.vista()), 'la calculadora encuentra la VLAN del Mapa que usa esa red');
  cr.value = '10.20.30.5 255.255.0.255'; cr.dispatchEvent(new A.w.Event('input', { bubbles: true })); await pausa(100);
  ok(/no es válida/.test(A.vista()), 'la calculadora avisa si la máscara no es válida');
  await A.ir('#/ajustes'); ok(/Actualizar contraseña/.test(A.vista()) && !!A.doc.querySelector('#form-clave') && /Apariencia/.test(A.vista()), 'Ajustes tiene la cuenta, la contraseña y la apariencia');
  A.w.__red.acciones['tema-elegir']({ dataset: { tema: 'oscuro' } }); ok(A.doc.documentElement.getAttribute('data-tema') === 'oscuro', 'se puede elegir el modo oscuro');
  A.w.__red.acciones['tema-elegir']({ dataset: { tema: 'sistema' } }); ok(!A.doc.documentElement.hasAttribute('data-tema'), 'y volver al del sistema');

  // ----- comandos de switches -----
  const fire = (el, tipo = 'input') => el.dispatchEvent(new A.w.Event(tipo, { bubbles: true }));
  await A.ir('#/comandos');
  ok(/Guía de los Catalyst/.test(A.vista()) && A.doc.querySelectorAll('.cmd-bloque').length > 30 && /Comandos de switches/.test(A.doc.querySelector('#menu-lateral').textContent), 'la guía de comandos se muestra completa y está en el menú');
  const busca = A.doc.querySelector('#cmd-buscar'); busca.value = 'flash_init'; fire(busca);
  const nBl = A.doc.querySelectorAll('.cmd-bloque').length;
  ok(nBl > 0 && nBl < 8 && /flash_init/.test(A.doc.querySelector('#cmd-lista').textContent), 'el buscador filtra la guía (flash_init → ' + nBl + ' bloques)');
  busca.value = 'zzzz'; fire(busca); ok(/No hay comandos que coincidan/.test(A.doc.querySelector('#cmd-lista').textContent), 'una búsqueda sin resultados lo dice');
  busca.value = ''; fire(busca);
  A.w.__red.acciones['cmd-seccion']({ dataset: { s: 'vlans' } }); await pausa(150);
  ok(A.doc.querySelectorAll('.cmd-sec').length === 1 && /Crear y nombrar una VLAN/.test(A.vista()) && A.w.location.hash === '#/comandos/seccion/vlans', 'se puede ver una sola sección (y queda en la dirección, para «atrás»)');
  const bcopia = A.doc.querySelector('.cmd-bloque .btn-copiar'); await A.w.__red.acciones.copiar(bcopia);
  ok(/Copiado|Selecciónalo/.test(bcopia.textContent), 'copiar da respuesta en el botón (sin portapapeles moderno avisa cómo copiar a mano)');

  await A.ir('#/comandos/configurar'); A.w.__red.acciones['gen-limpiar']();
  A.w.__red.acciones['gen-ejemplo']();
  const sec = A.doc.querySelector('[data-g=secreto]'); sec.value = 'Zz-clave-larga-77'; fire(sec);
  const cu = A.doc.querySelector('[data-g=claveUsuario]'); cu.value = 'Yy-otra-clave-88'; fire(cu); await pausa(250);
  ok(/Resultado · \d+ bloques/.test(A.doc.querySelector('#gen-tab-res').textContent), 'el resultado se va actualizando mientras se escribe');
  A.w.__red.acciones['gen-pestana']({ dataset: { p: 'resultado' } }); await pausa(150);
  ok(/hostname SW-01/.test(A.vista()) && /interface range FastEthernet0\/1 - 20/.test(A.vista()) && A.doc.querySelectorAll('.cmd-bloque').length >= 8, 'el resultado trae la configuración en bloques');
  ok(!A.vista().includes('Zz-clave-larga-77') && /enable secret ••••••••/.test(A.vista()), 'las contraseñas no se ven en pantalla');
  const ver = A.doc.querySelector('[data-gv]'); ver.checked = true; fire(ver, 'change');
  ok(A.vista().includes('Zz-clave-larga-77'), 'con «Mostrar contraseñas» sí se ven');
  A.w.history.back(); await pausa(250);
  ok(A.w.location.hash === '#/comandos/configurar' && !!A.doc.querySelector('[data-g=hostname]'), '«Regresar» desde el resultado vuelve a los datos');
  const hn = A.doc.querySelector('[data-g=hostname]'); hn.value = ''; fire(hn); await pausa(250);
  ok(hn.classList.contains('falta-campo') && /por revisar/.test(A.doc.querySelector('#gen-tab-res').textContent), 'lo que falta se marca en rojo y se cuenta en la pestaña');
  A.w.__red.acciones['gen-fila-mas']({ dataset: { g: 'acceso' } }); ok(A.doc.querySelectorAll('.gen-fila[data-fila^="acceso"]').length === 2, 'se pueden añadir filas de puertos');
  A.w.__red.acciones['gen-fila-menos']({ dataset: { g: 'acceso', i: '1' } }); ok(A.doc.querySelectorAll('.gen-fila[data-fila^="acceso"]').length === 1, 'y quitarlas');

  await A.ir('#/comandos/configurar/' + swC); await pausa(200);
  ok(!!A.doc.querySelector('.gen-mapa') && /puertos/.test(A.doc.querySelector('.gen-mapa').textContent), 'desde la página de un switch del Mapa se cargan sus puertos y VLAN');
  A.w.__red.acciones['gen-pestana']({ dataset: { p: 'resultado' } }); await pausa(150);
  ok(/interface GigabitEthernet1\/0\/1\n description 10\.20\.40\.5 /.test(A.vista()) && /switchport access vlan 140/.test(A.vista()), 'cada puerto del Mapa sale con su VLAN y su descripción');
  await A.ir('#/switch/' + swC); ok(!!A.doc.querySelector('a[href^="#/comandos/configurar/"]'), 'la página de cada switch tiene el botón «Generar configuración»');
  A.w.__red.modalEditar('saguera|10.20.40.5');
  ok(!!A.doc.querySelector('.cmd-puerto') && /GigabitEthernet1\/0\/1/.test(A.doc.querySelector('.cmd-puerto').textContent), 'la ventana de cada IP trae los comandos de su puerto');
  A.w.__red.acciones.cerrar();
  A.w.Plataforma.modulos.comandos.detener(); await A.ir('#/comandos/configurar');
  ok(A.doc.querySelector('[data-g=secreto]').value === '' && !A.doc.querySelector('.gen-mapa'), 'al cerrar sesión se borran las contraseñas y los datos cargados');
  A.w.__red.acciones['gen-ejemplo'](); await A.ir('#/comandos');
  A.w.Plataforma.modulos.comandos.detener();

  // cierre de sesión
  await T.w.__red.acciones.salir(); await pausa(300);
  ok(/Entra con tu usuario/.test(T.vista()) && T.doc.querySelector('#barra').hidden, 'cerrar sesión vuelve al login');
  const sinSes = await T.w.fetch('/api/datos'); ok(sinSes.status === 401, 'tras cerrar sesión el servidor responde 401');

  console.log('\nErrores de JS/consola en las páginas:', errores.length); errores.forEach(e => console.log('  ', e));
  if (/Traceback|ERROR|Error interno/.test(srvErr)) { console.log('STDERR del servidor:\n' + srvErr); fallas++; }
  console.log('FALLAS:', fallas + errores.length);
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fallas + errores.length ? 1 : 0);
})().catch(e => { console.error('ERROR DE LA PRUEBA', e); srv.kill(); process.exit(2); });
