/* Prueba de las reglas de estado al importar un Excel: qué cuenta como pendiente, por revisar, libre o en uso. */
const path = require('path');
const raiz = path.resolve(__dirname, '..', '..') + '/';
const P = require(raiz + 'web/js/parser.js');
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };

const enc = ['Dirección IP Anterior', 'Usuario Asignado', 'Departamento', 'Fecha', 'Direccion IP Nueva', 'Observación', 'Comentario', 'Switch Y Puerto'];
const fila = (ant, usuario, ip, obs = '', coment = '', sw = '') => [ant, usuario, 'Contabilidad', '', ip, obs, coment, sw];
const filas = [enc,
  fila('', 'Ana Perez', '10.20.8.3'),                                         // usuario nuevo, sin IP vieja: todo bien
  fila('Pendiente', 'Laura Aceituno', '10.20.8.4'),                           // «Pendiente» en IP anterior: solo falta la IP vieja
  fila('10.20.8.40', 'Pedro Ruiz', '10.20.8.5', 'pendiente de cambio de ip'),  // falta cambiar
  fila('', 'Impresora', '10.20.8.6', 'falta de cambio'),                      // falta cambiar sin decir «pendiente»
  fila('10.20.8.41', 'Mario Mejia', '10.20.8.7', 'se cambio el dia 20/08/2026', '', 'pendiente de cambio'),   // ya se cambió
  fila('Pendiente computadora mala', 'Marta Lopez', '10.20.8.8'),             // cambio sin hacer por equipo dañado
  fila('10.20.8.42', 'Raul Cardona', '10.20.8.9', '', '', 'pendiente'),        // puerto sin anotar: sigue en uso
  fila('', 'PENDIENTE', '10.20.8.10'),                                        // sin persona asignada: libre, conserva lo anotado
  fila('10.20.8.43', 'Sara Flores', '10.20.8.11', 'Pendiente', 'PC con contraseña')];
const r = P.parseHoja({ id: 'prueba', nombre: 'Prueba' }, 'VLAN-108', filas);
const e = ip => r.ips['10.20.8.' + ip];
ok(e(3).estado === 'en uso', 'un usuario sin IP vieja queda en uso');
ok(e(4).estado === 'en uso' && !e(4).motivo, '«Pendiente» en la columna IP anterior no lo vuelve pendiente');
ok(e(5).estado === 'pendiente' && e(5).ipAnterior === '10.20.8.40', '«pendiente de cambio» queda pendiente y guarda la IP vieja');
ok(e(6).estado === 'pendiente', '«falta de cambio» también queda pendiente');
ok(e(7).estado === 'en uso', 'si dice «se cambió el día…» no queda pendiente');
ok(e(8).estado === 'pendiente' && /computadora mala/.test(e(8).motivo), '«Pendiente computadora mala» en IP anterior es un cambio sin hacer, con su motivo');
ok(e(9).estado === 'en uso' && !e(9).motivo, 'un puerto «pendiente» o sin anotar no cambia el estado: sigue en uso (se marca en rojo en la página)');
ok(e(10).estado === 'libre' && /PENDIENTE/.test(e(10).nota) && !e(10).nombre, 'usuario «PENDIENTE» queda libre y conserva lo que anotaron');
ok(e(11).estado === 'pendiente' && /contraseña/.test(e(11).motivo), 'cambio trabado por contraseña queda pendiente con su motivo');

// Lista aparte debajo de la tabla: a cada persona le toca en orden la IP que sigue a la última de la tabla; la anotada es su IP vieja
const enc2 = ['Dirección IP Anterior', 'Usuario Asignado', 'Departamento', 'Fecha', 'Direccion IP Nueva'];
const h2 = [enc2,
  ['10.20.14.53', 'Alejandro Díaz', 'Liquidaciones', '2026-10-20', '10.20.14.4'],
  ['10.20.14.4', 'Yeni Patricia López', 'Liquidaciones', '2026-10-20', '10.20.14.5'],   // la IP vieja de Yeni es la nueva de Alejandro: no es choque
  ['', 'Disponible', 'Liquidaciones', '', '10.20.14.6'],
  [], ['', 'Alejandro Díaz', '', '', '10.20.14.4'], ['', 'Yeni Patrica', '', '', '10.20.14.57'], ['', 'Marco Alemán', '', '', '10.20.14.5']];
const r2 = P.parseHoja({ id: 'prueba', nombre: 'Prueba' }, 'VLAN 114', h2), i2 = n => r2.ips['10.20.14.' + n];
ok(i2(4).nombre === 'Alejandro Díaz' && i2(5).nombre === 'Yeni Patricia López' && i2(5).ipAnterior === '10.20.14.4', 'una IP nueva que fue la IP vieja de otra persona se conserva (es el reordenamiento)');
ok(i2(7).nombre === 'Alejandro Díaz' && i2(7).ipAnterior === '10.20.14.4' && i2(7).estado === 'en uso', 'lista aparte: el primero recibe la que sigue a la última de la tabla, queda en uso y la anotada pasa a IP vieja');
ok(i2(8).nombre === 'Yeni Patrica' && i2(8).ipAnterior === '10.20.14.57' && i2(9).nombre === 'Marco Alemán', 'los demás siguen en orden y no se omite a nadie');
ok(i2(7).fecha === '2026-10-20' && i2(9).fecha === '2026-10-20', 'sin fecha anotada, toman la fecha más reciente de la hoja');
ok(i2(6).estado === 'libre' && !i2(57), 'no se crean IP con lo que se tomó como IP vieja');

// Switch y puerto escritos de distintas maneras → una sola forma
const Dd = require(raiz + 'web/js/db.js');
ok(['SW06', 'sw 6', 'S6', 'Sw-06', 'SW_06'].every(x => Dd.nombreSwitch(x) === 'SW-06') && Dd.nombreSwitch('SW_TTHH') === 'SW-TTHH' && Dd.nombreSwitch('SWSOPORTE') === 'SW-SOPORTE', 'nombres de switch: SW06, sw 6, S6… → SW-06; con nombre → SW-NOMBRE');
ok(Dd.normalizarPuerto('4') === '0/4' && Dd.normalizarPuerto('0/04') === '0/4' && Dd.normalizarPuerto('Fa/09') === 'Fa0/9' && Dd.normalizarPuerto('Gi15') === 'Gi0/15' && Dd.normalizarPuerto('Gi1/0/03') === 'Gi1/0/3', 'puertos: 4 → 0/4, 0/04 → 0/4, Fa/09 → Fa0/9, Gi15 → Gi0/15');
const pp = t => { const x = P.parsePuerto(t); return x.switchKey + '|' + x.puerto + '|' + (x.desc || ''); };
ok(pp('Puerto 40 SW2 analisis') === 'SW-02|0/40|ANALISIS' && pp('SW06 FA/09') === 'SW-06|Fa0/9|' && pp('SW2-PISO4 Gi 15') === 'SW-02|Gi0/15|PISO4' && pp('Sw01.ADM-SOP Gig 1/0/15') === 'SW-01|Gi1/0/15|ADM-SOP', 'el importador entiende las formas reales de escribir switch y puerto');
const h3 = [['Direccion IP Nueva', 'Usuario Asignado', 'Departamento', 'Observación', 'Switch Y Puerto', 'Columna 1'],
  ['10.20.22.3', 'Ana', 'Soporte', '', 'Sw01.ADM-SOP Gig 1/0/15', ''], ['10.20.22.4', 'Luis', 'Soporte', '', 'SW1-PISO4 Gi 11', ''],
  ['10.20.22.5', 'Rosa', 'Soporte', '', 'SW01 0/7', ''], ['10.20.22.6', 'Pedro', 'Soporte', 'Listo', '', 'pendiente'], ['10.20.22.7', 'Leyla', 'Soporte', '', '', 'Falta liberar la 51']];
const r3 = P.parseHoja({ id: 'g', nombre: 'G' }, 'Vlan 122', h3), i3 = n => r3.ips['10.20.22.' + n];
ok(i3(3).switchId !== i3(4).switchId && i3(5).switchId !== i3(3).switchId && Object.keys(r3.switches).length === 3, 'un switch es su nombre + su CRT: el SW-01 de ADM-SOP no se mezcla con el de PISO4 ni con uno sin CRT');
ok(i3(5).puerto === '0/7' && !Dd.prefijoDe(i3(5).puerto), 'un puerto sin Fa/Gi queda sin tipo (la página lo marca en rojo)');
ok(/Columna 1: pendiente/.test(i3(6).nota) && i3(6).estado === 'en uso', 'lo escrito en una columna sin nombre se guarda; con «Listo» no se vuelve pendiente');
ok(i3(7).estado === 'pendiente' && /Falta liberar/.test(i3(7).motivo), '«Falta liberar…» en una columna sin nombre es un cambio pendiente');

// Mayúsculas uniformes: nombres con cada palabra en mayúscula, departamentos solo la primera; siglas y códigos tal cual
ok(Dd.escritura('marco alemán', 'nombre') === 'Marco Alemán' && Dd.escritura('Yanderi GOnzales', 'nombre') === 'Yanderi Gonzales' && Dd.escritura('juan.gomez', 'nombre') === 'juan.gomez' && Dd.escritura('PRTCONT16C', 'nombre') === 'PRTCONT16C', 'nombres: cada palabra con mayúscula; usuarios de dominio y códigos tal cual');
ok(Dd.escritura('PLAN MÉDICO', 'oracion') === 'Plan médico' && Dd.escritura('CENCAPH SALÓN 1', 'oracion') === 'CENCAPH salón 1' && Dd.escritura('Soporte Técnico', 'oracion') === 'Soporte técnico', 'departamentos: solo la primera letra, las siglas se respetan');
ok(Dd.escritura('falta liberar la 51', 'primera') === 'Falta liberar la 51', 'notas: solo la primera letra');
const h4 = [['Direccion IP Nueva', 'Usuario Asignado', 'Departamento'], ['10.20.8.3', 'JUAN PÉREZ', 'PLAN MÉDICO']];
const r4 = P.parseHoja({ id: 's', nombre: 'S' }, 'VLAN 108', h4).ips['10.20.8.3'];
ok(r4.nombre === 'Juan Pérez' && r4.departamento === 'Plan médico', 'el importador deja los datos con mayúsculas uniformes');
process.exit(fallas ? 1 : 0);
