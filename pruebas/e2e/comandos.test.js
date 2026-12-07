/* Prueba del módulo «Comandos de switches»: el generador de configuración, sus avisos, la conexión con el Mapa de red y el catálogo de la guía. */
const path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
const G = require(raiz + 'web/js/comandos-gen.js'), DATOS = require(raiz + 'web/js/comandos-datos.js');
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };
const texto = (r, oculto) => r.bloques.map(b => G.textoBloque(b, oculto)).join('\n');
const base = () => Object.assign(G.estadoInicial(), { hostname: 'sw 1', dominio: 'empresa.local', secreto: 'Clave-segura-91', usuario: 'admin', claveUsuario: 'Otra-clave-55' });

// ---- configuración completa ----
const o = base();
Object.assign(o, { gestIp: '10.20.100.5', gestMascara: '/24', gestGateway: '10.20.100.1', gestVlan: '100', vlansTexto: '100 Gestion\n117 Tesorería\n118 Telefonia', sinUso: 'Fa0/21 - 24', portSecurity: true });
o.acceso = [{ rango: 'fa0/1 - 20', vlan: '117', voz: '118', desc: 'Oficina Tesorería?' }];
o.trunks = [{ rango: 'Gi0/1', permitidas: '100,117,118', nativa: '999', desc: 'hacia SW-02' }];
const r = G.generar(o), t = texto(r, false);
ok(r.avisos.every(a => a.nivel === 'aviso') && /SW-01/.test(t) && /^hostname SW-01$/m.test(t), 'el nombre «sw 1» queda como SW-01 y no hay errores');
ok(/interface vlan 100\n ip address 10\.20\.100\.5 255\.255\.255\.0/.test(t) && /ip default-gateway 10\.20\.100\.1/.test(t), 'IP de gestión: la máscara /24 se convierte y el gateway se pone');
ok(/interface range FastEthernet0\/1 - 20\n description Oficina Tesoreria\n/.test(t), 'puertos de acceso en rango, con descripción sin tildes ni signos que el switch no acepta');
ok(/switchport voice vlan 118/.test(t) && /spanning-tree bpduguard enable/.test(t) && /port-security maximum 3/.test(t), 'VLAN de voz, BPDU guard y port-security se incluyen');
ok(/switchport mode trunk\n switchport trunk allowed vlan 100,117,118\n switchport trunk native vlan 999/.test(t) && !/encapsulation/.test(t), 'troncal con VLAN permitidas y nativa, y sin «encapsulation» (2950 y 2960 solo tienen 802.1Q)');
ok(/vlan 999\n name SIN_USO/.test(t) && /switchport access vlan 999\n shutdown/.test(t), 'los puertos sin uso se apagan y la VLAN 999 se crea sola');
ok(t.indexOf('vlan 117') < t.indexOf('switchport access vlan 117'), 'las VLAN se crean antes de usarse en los puertos');
ok(/^enable secret Clave-segura-91$/m.test(t) && !/Clave-segura-91/.test(texto(r, true)) && /enable secret ••••••••/.test(texto(r, true)), 'las contraseñas salen ocultas en pantalla (••••) pero se copian reales');
ok(!/Clave-segura-91|Otra-clave-55/.test(G.textoArchivo(r, o)) && /<contraseña>/.test(G.textoArchivo(r, o)), 'el archivo para descargar NUNCA lleva las contraseñas');
ok(/crypto key generate rsa modulus 2048/.test(t) && /ip ssh version 2/.test(t) && /transport input ssh\b/.test(t) && /clock timezone CST -6/.test(t), 'SSH con 2048 bits y la hora de Honduras (UTC-6)');
ok(/^end\ncopy running-config startup-config$/m.test(t), 'termina guardando la configuración');
ok(r.verificar.some(l => l.t === 'show interfaces trunk') && r.verificar.some(l => l.t === 'ping 10.20.100.1'), 'ofrece comandos para comprobar, ajustados a lo configurado');
const o50 = base(); o50.familia = '2950'; o50.rapid = true;
ok(/modulus 1024/.test(texto(G.generar(o50))) && G.generar(o50).avisos.some(a => /rápido/.test(a.texto)), 'en un 2950 usa 1024 bits y avisa del spanning-tree rápido');

// ---- avisos y errores ----
const err = (cambio, patron, nivel) => { const x = base(); cambio(x); return G.generar(x).avisos.some(a => (!nivel || a.nivel === nivel) && patron.test(a.texto)); };
ok(err(x => { x.dominio = ''; }, /SSH hace falta un dominio/, 'error'), 'SSH sin dominio es un error');
ok(err(x => { x.hostname = ''; }, /Falta el nombre/, 'falta'), 'sin nombre de switch: «falta»');
ok(err(x => { x.secreto = ''; }, /Falta la contraseña de administrador/, 'falta'), 'sin contraseña de administrador: «falta»');
ok(err(x => { x.secreto = 'abc?def'; }, /corta|\?/, 'aviso'), 'una contraseña corta o con ? da aviso');
ok(err(x => { x.gestIp = '10.20.100.5'; x.gestGateway = '10.20.200.1'; }, /misma red/, 'error'), 'gateway fuera de la red del switch: error');
ok(err(x => { x.gestIp = '10.20.100.5'; x.gestMascara = '255.0.255.0'; }, /máscara no es válida/, 'error'), 'máscara con ceros en medio: error');
ok(err(x => { x.vlansTexto = '1003 Reservada'; }, /no es válida/, 'error'), 'las VLAN 1002 a 1005 están reservadas');
ok(err(x => { x.acceso = [{ rango: '0/1 - 20', vlan: '117', voz: '', desc: '' }]; }, /falta Fa o Gi/, 'error'), 'un puerto sin Fa/Gi no se adivina: error con el mensaje claro');
ok(err(x => { x.acceso = [{ rango: 'Fa0/1 - 20', vlan: '117', voz: '', desc: '' }]; x.trunks = [{ rango: 'Fa0/20', permitidas: '117', nativa: '', desc: '' }]; }, /Fa0\/20|FastEthernet0\/20/, 'aviso'), 'un puerto repetido entre acceso y troncal se detecta');
ok(err(x => { x.acceso = [{ rango: 'Fa0/1 - 20', vlan: '117', voz: '', desc: '' }]; }, /VLAN 117 no está en la lista/, 'aviso'), 'una VLAN que no se creó avisa (el puerto quedaría «inactive»)');
ok(err(x => { x.banner = 'hola # mundo'; }, /signo #/, 'error'), 'el banner no puede llevar #');
ok(!err(x => { x.acceso = [G.filaAcceso()]; x.trunks = [G.filaTroncal()]; }, /Puertos de acceso|Troncal/), 'las filas vacías no molestan');

// ---- bloques cortos para consolas lentas ----
const grande = base(); grande.acceso = [{ rango: 'Fa0/1 - 24', vlan: '117', voz: '118', desc: 'x' }]; grande.vlansTexto = Array.from({ length: 30 }, (_, i) => (200 + i) + ' V' + i).join('\n') + '\n117 A\n118 B';
const rg = G.generar(grande);
ok(rg.bloques.every(b => b.lineas.length <= G.MAX_BLOQUE + 3), 'ningún bloque es demasiado largo para pegarlo por consola (' + Math.max(...rg.bloques.map(b => b.lineas.length)) + ' líneas como máximo)');
ok(rg.bloques.every(b => !/^\s/.test(b.lineas[0].t)), 'los bloques nunca se cortan a la mitad de un puerto o una VLAN');

// ---- desde el Mapa de red ----
const dm = G.desdeMapa({ nombre: 'SW-01', crt: 'ADM-SOP', vlans: [{ numero: '117', nombre: 'Tesorería' }, { numero: '118', nombre: 'Telefonía' }], puertos: [
  { puerto: 'Fa0/9', ips: [{ ip: '10.20.17.5', nombre: 'Pablo Pineda', tipo: 'PC', vlan: '117' }, { ip: '10.20.18.5', nombre: 'Teléfono Pablo', tipo: 'Teléfono IP', vlan: '118' }] },
  { puerto: 'Fa0/10', ips: [{ ip: '10.20.17.6', nombre: 'Rosa', tipo: 'PC', vlan: '117' }] },
  { puerto: '0/11', ips: [{ ip: '10.20.17.7', nombre: 'Sin tipo', tipo: 'PC', vlan: '117' }] },
  { puerto: 'Gi1/0/3', ips: [{ ip: '10.20.17.8', nombre: 'A', tipo: 'PC', vlan: '117' }, { ip: '10.20.18.8', nombre: 'B', tipo: 'PC', vlan: '118' }] }] });
ok(dm.hostname === 'SW-01-ADM-SOP', 'el nombre sale del switch y su CRT: SW-01-ADM-SOP');
const p9 = dm.puertos.find(p => p.puerto === 'Fa0/9');
ok(p9.vlan === 117 && p9.voz === 118 && /10\.20\.17\.5 Pablo Pineda/.test(p9.desc), 'teléfono y PC en el mismo puerto: datos en la VLAN de la PC y voz en la del teléfono');
ok(dm.puertos.find(p => p.puerto === '0/11').interfaz === null && dm.avisos.some(a => /0\/11/.test(a) && /Fa o Gi/.test(a)), 'un puerto sin Fa/Gi se marca para revisar (no se adivina)');
ok(dm.avisos.some(a => /Gi1\/0\/3/.test(a) && /VLAN distintas/.test(a)), 'dos IPs en VLAN distintas sin teléfono: avisa y usa la primera');
const om = base(); om.mapaPuertos = dm.puertos; om.vlansMapa = dm.vlans; om.hostname = dm.hostname;
const tm = texto(G.generar(om), false);
ok(/interface FastEthernet0\/9\n description 10\.20\.17\.5 Pablo Pineda \/ 10\.20\.18\.5 Telefono Pablo\n switchport mode access\n switchport access vlan 117\n switchport voice vlan 118/.test(tm), 'el puerto del Mapa genera su configuración completa, con voz');
ok(/! 0\/11: falta Fa o Gi/.test(tm) && /vlan 117\n name Tesoreria/.test(tm), 'el puerto sin tipo queda como comentario y las VLAN del Mapa se crean con su nombre');
ok(/^hostname SW-01-ADM-SOP$/m.test(tm), 'el nombre del switch del Mapa se usa como hostname');

// ---- comandos de un puerto ----
const cp = G.comandosPuerto({ puerto: 'Fa0/9', vlan: 117, voz: 118, desc: '10.20.17.5 Pablo' });
ok(cp.interfaz === 'FastEthernet0/9' && /switchport access vlan 117/.test(cp.configurar.map(l => l.t).join('\n')) && /^end$/m.test(cp.apagar.map(l => l.t).join('\n')), 'comandos de un puerto: configurar, apagar y encender');
ok(cp.revisar.some(l => l.t === 'show logging | include FastEthernet0/9'), 'revisar un puerto busca su nombre completo en el historial (así lo escribe el switch)');
ok(G.comandosPuerto({ puerto: '0/9', vlan: 117 }) === null, 'sin Fa/Gi no se arman comandos');

// ---- rangos y listas ----
ok(G.parsearRango('Fa0/1 - 10, Gi0/1').segs.length === 2 && G.parsearRango('gi1/0/3').segs[0].prefijo === '1/0/', 'rangos: varios tramos y puertos de tres números');
ok(G.parsearRango('Fa0/20 - 5').error && G.parsearListaVlan('117,118,120-125').texto === '117,118,120-125' && G.parsearListaVlan('117,abc').error, 'rangos al revés y listas de VLAN inválidas se rechazan');

// ---- catálogo de la guía ----
const ids = new Set(); let lineas = 0, malos = [];
DATOS.SECCIONES.forEach(s => s.bloques.forEach(b => {
  if (ids.has(b.id)) malos.push('id repetido ' + b.id); ids.add(b.id);
  if (b.modo && !DATOS.MODOS[b.modo]) malos.push('modo desconocido en ' + b.id);
  if (!b.titulo) malos.push('sin título ' + b.id);
  (b.lineas || []).forEach(l => { lineas++; if (/trunk encapsulation/.test(l)) malos.push('encapsulation en ' + b.id); });
  (b.items || []).forEach(i => { if (!i.cmd || !i.que) malos.push('item vacío en ' + b.id); });
  if (b.tabla && b.tabla.filas.some(f => f.length !== b.tabla.cabeceras.length)) malos.push('tabla desigual en ' + b.id);
}));
ok(malos.length === 0 && DATOS.SECCIONES.length >= 12 && lineas > 100, 'la guía tiene ' + DATOS.SECCIONES.length + ' secciones y ' + lineas + ' líneas de comandos, sin errores de forma' + (malos.length ? ': ' + malos.join('; ') : ''));
const todo = JSON.stringify(DATOS.SECCIONES);
['flash_init', 'load_helper', 'delete flash:vlan.dat', 'write erase', 'terminal monitor', 'switchport mode trunk', 'switchport voice vlan', 'show interfaces status', 'service timestamps log datetime msec', 'no service password-recovery']
  .forEach(c => ok(todo.includes(c), 'la guía cubre «' + c + '»'));
process.exit(fallas ? 1 : 0);
