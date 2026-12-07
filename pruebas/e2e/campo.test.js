/* Prueba del modo campo (campo.js + la parte de api.js que lo acompaña): copia cifrada, abrirla sin conexión, enviar al volver y proteger lo ajeno.
   Corre en Node con el cifrado real del navegador (WebCrypto) y un almacén en memoria; no necesita servidor. */
const path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
globalThis.window = globalThis;
const mem = new Map();
globalThis.__CAMPO_ALMACEN__ = { get: async k => mem.get(k), set: async (k, v) => { mem.set(k, v); }, del: async k => { mem.delete(k); } };
const ses = new Map();
globalThis.sessionStorage = { getItem: k => (ses.has(k) ? ses.get(k) : null), setItem: (k, v) => ses.set(k, String(v)), removeItem: k => ses.delete(k) };
require(raiz + 'web/js/api.js');
const Sync = globalThis.RedSync, Api = globalThis.RedApi;
const Campo = require(raiz + 'web/js/campo.js');
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };
const pausa = ms => new Promise(r => setTimeout(r, ms));
const vaciar = () => ['sedes', 'vlans', 'switches', 'ips'].forEach(c => { Object.keys(Sync.db[c]).forEach(k => delete Sync.db[c][k]); Object.keys(Sync.snap[c]).forEach(k => delete Sync.snap[c][k]); });
// «el servidor» tiene estos datos; la página los trae con cargar()
function servidor(extra) {
  const base = { sedes: [{ id: 'norte', nombre: 'Agencia Norte', _rev: 1 }], vlans: [{ id: 'norte-117', numero: '117', _rev: 1 }], switches: [],
    ips: [1, 2, 3, 4, 5].map(n => ({ id: 'norte|10.20.17.' + n, ip: '10.20.17.' + n, nombre: n === 3 ? 'Persona Secreta' : '', estado: n === 3 ? 'en uso' : 'libre', _rev: 1 })) };
  return Object.assign(base, extra || {});
}
async function cargarDelServidor(reg) { Api.llamar = async () => ({ registros: reg || servidor(), borrados: [], rev: 10 }); await Sync.cargar(); }
const diffTxt = () => JSON.stringify(Sync.diff());

(async () => {
  const yo = { usuario: 'sora', nombre: 'Prueba Admin', rol: 'admin' };
  ok(Campo.soporta(), 'el entorno puede guardar copias cifradas');
  await cargarDelServidor();

  // --- preparar la laptop ---
  await Campo.preparar(yo, 'Una-clave-larga-93', { nombre: 'Plataforma de Redes', area: 'Redes', version: '2.1.0' });
  const meta = await Campo.leerMeta(), reg = mem.get('bov');
  ok(meta.usuario === 'sora' && meta.sal instanceof Uint8Array && meta.sal.length === 16, 'la laptop queda preparada para su dueña, con su sal al azar');
  const crudo = Buffer.from(reg.datos).toString('latin1');
  ok(!/Persona Secreta|10\.20\.17|Agencia Norte/.test(crudo) && reg.iv.length === 12, 'lo guardado está cifrado: no se lee ni un nombre ni una IP');
  ok(ses.has('campo-llave'), 'la llave dura solo mientras esa pestaña (recargar no pide la contraseña otra vez)');

  // --- trabajar sin conexión: editar, añadir y borrar ---
  Sync.db.ips['norte|10.20.17.2'].nombre = 'Ana'; Sync.db.ips['norte|10.20.17.2'].estado = 'en uso';
  Sync.db.ips['norte|10.20.17.9'] = { id: 'norte|10.20.17.9', ip: '10.20.17.9', nombre: 'Nueva', estado: 'en uso' };
  delete Sync.db.ips['norte|10.20.17.5'];
  Sync.pendHist.push({ accion: 'Editada', ip: '10.20.17.2', detalle: 'Ana', sede: 'norte', hecho: new Date(Date.now() - 3600000).toISOString() });
  Sync.sucio = true; Sync.avisar('cambio');
  const antes = diffTxt();
  ok(Sync.pendientes() === 3, 'se cuentan los cambios por enviar (1 editado, 1 nuevo, 1 borrado)');
  await pausa(900);
  ok(Campo.meta.ultimaCopia !== null, 'cada cambio se guarda solo en la copia (sin que nadie pulse nada)');

  // --- "se apaga la laptop": otra visita, sin llave ---
  Campo.bloquear(); vaciar(); Sync.pendHist = []; Sync.sucio = false;
  let e1 = null; try { await Campo.desbloquear('contraseña-equivocada-1'); } catch (e) { e1 = e; }
  ok(e1 && e1.codigo === 'clave', 'con una contraseña equivocada la copia no se abre');
  const estado = await Campo.desbloquear('Una-clave-larga-93');
  Sync.restaurar(estado);
  ok(Sync.pendientes() === 3 && diffTxt() === antes, 'con la contraseña correcta vuelve todo igual: mismos cambios por enviar');
  ok(Sync.db.ips['norte|10.20.17.3'].nombre === 'Persona Secreta' && Sync.pendHist.length === 1 && Sync.sucio === true, 'los datos, el historial pendiente y la marca de «sin enviar» regresan');
  Campo.bloquear();
  ok(await Campo.recuperarLlaveSesion() === false, 'al cerrar sesión se borra la llave: hay que escribir la contraseña');

  // --- copia vencida ---
  const m2 = await Campo.leerMeta(); mem.set('meta', Object.assign({}, m2, { ultimoContacto: new Date(Date.now() - 20 * 86400000).toISOString() }));
  let e2 = null; try { await Campo.desbloquear('Una-clave-larga-93'); } catch (e) { e2 = e; }
  ok(e2 && e2.codigo === 'caducada', 'una copia con más de 14 días sin tocar el servidor se bloquea hasta reconectarse');
  mem.set('meta', m2);

  // --- volver a la red: iniciar sesión con la misma persona ---
  Campo.bloquear(); vaciar();
  const r1 = await Campo.alEntrar('Una-clave-larga-93', yo);
  const previo = Campo.tomarPrevio();
  ok(r1.estado === 'abierta' && previo && previo.enviar === true, 'al iniciar sesión se detecta lo que quedó sin enviar');
  Sync.restaurar(previo.estado);
  // el servidor: otra persona cambió la 10.20.17.2 mientras tanto; acepta lo demás
  const llamadas = [];
  Api.llamar = async (met, ruta, cuerpo) => {
    llamadas.push([met, ruta, cuerpo]);
    if (ruta === 'cambios') return { rev: 12, aceptados: 2, conflictos: [{ col: 'ips', id: 'norte|10.20.17.2', actual: { id: 'norte|10.20.17.2', ip: '10.20.17.2', nombre: 'Otra persona', estado: 'en uso', _rev: 5 } }] };
    return { registros: { sedes: [], vlans: [], switches: [], ips: [{ id: 'norte|10.20.17.2', ip: '10.20.17.2', nombre: 'Otra persona', estado: 'en uso', _rev: 5 }, { id: 'norte|10.20.17.9', ip: '10.20.17.9', nombre: 'Nueva', estado: 'en uso', _rev: 12 }] }, borrados: [{ col: 'ips', id: 'norte|10.20.17.5' }], rev: 12 };
  };
  await Sync.guardar();
  const envio = llamadas.find(x => x[1] === 'cambios')[2];
  ok(envio.upserts.length === 2 && envio.deletes.length === 1, 'se envían los 3 cambios hechos sin conexión');
  ok(/hecho sin conexión el /.test(envio.historial[0].detalle) && envio.historial[0].hecho === undefined, 'el historial dice que se hizo sin conexión y cuándo (no parece hecho al enviar)');
  ok(Sync.pendientes() === 0 && Sync.db.ips['norte|10.20.17.2'].nombre === 'Otra persona', 'si alguien cambió lo mismo, gana lo del servidor y no se pisa en silencio');
  const na = Campo.recogerNoAplicados();
  ok(na.length === 1 && na[0].mio.nombre === 'Ana' && na[0].actual.nombre === 'Otra persona', 'tu versión del registro en conflicto se conserva para revisarla');
  await pausa(900); Campo.bloquear(); vaciar();
  await Campo.alEntrar('Una-clave-larga-93', yo);
  ok(Campo.noAplicados.length === 1 && Campo.pendiente === null, 'esa lista sobrevive aunque se cierre el navegador, y ya no quedan cambios sin enviar');

  // --- lo que no es mío no se toca ---
  Campo.bloquear(); vaciar();
  const antesAjena = mem.get('bov');
  const r2 = await Campo.alEntrar('Otra-clave-larga-55', { usuario: 'jefe', nombre: 'Jefe' });
  ok(r2.estado === 'ajena' && Campo.ajena.usuario === 'sora' && !Campo.tieneLlave(), 'la copia de otra persona no se abre ni se sobrescribe');
  ok(mem.get('bov') === antesAjena, 'queda exactamente como estaba');
  const r3 = await Campo.alEntrar('contraseña-que-no-es-1', yo);
  ok(r3.estado === 'clave-distinta' && mem.get('bov') === antesAjena && !Campo.tieneLlave(), 'si la contraseña ya cambió en otro equipo, la copia vieja se conserva sin tocar');
  await Campo.alEntrar('Una-clave-larga-93', yo);

  // --- cambiar la contraseña ---
  await Campo.cambiarClave('Clave-nueva-larga-88');
  Campo.bloquear();
  let e3 = null; try { await Campo.desbloquear('Una-clave-larga-93'); } catch (e) { e3 = e; }
  ok(e3 && e3.codigo === 'clave', 'tras cambiar la contraseña, la anterior ya no abre la copia');
  ok(!!(await Campo.desbloquear('Clave-nueva-larga-88')), 'la nueva sí');

  // --- rechazo del servidor: lo mío no se pierde en silencio ---
  await cargarDelServidor(); Sync.db.ips['norte|10.20.17.1'].nombre = 'X'; Sync.sucio = true;
  Api.llamar = async (met, ruta) => { if (ruta === 'cambios') { const e = new Error('Tu cuenta es de solo lectura.'); e.codigo = 403; throw e; } return { registros: servidor(), borrados: [], rev: 10 }; };
  await Sync.guardar().catch(() => {});
  const rech = Sync.tomarNoAplicados();
  ok(rech.length === 1 && rech[0].mio.nombre === 'X' && /solo lectura/.test(rech[0].motivo), 'si el servidor rechaza un cambio, queda anotado con el motivo');

  // --- sin conexión de verdad ---
  await cargarDelServidor(); Sync.db.ips['norte|10.20.17.1'].nombre = 'Y'; Sync.sucio = true;
  Api.llamar = async () => { const e = new Error('Sin conexión'); e.codigo = 0; throw e; };
  await Sync.guardar().catch(() => {}); clearTimeout(Sync.reintento);
  ok(Sync.estado === 'sinconexion' && Sync.pendientes() === 1, 'sin conexión se queda con lo pendiente y reintentará solo');

  // --- quitar ---
  await Campo.quitar();
  ok(!mem.has('meta') && !mem.has('bov') && !Campo.tieneLlave() && (await Campo.leerMeta()) === null, 'quitar la copia deja la laptop limpia');
  console.log(fallas ? 'FALLAS: ' + fallas : 'FALLAS: 0'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLA error inesperado', e); process.exit(1); });
