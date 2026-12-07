/* Datos de ejemplo INVENTADOS (nombres ficticios) con el mismo formato que los Excel "Direccionamiento IP <sede>.xlsx".
   Sirven para las pruebas automáticas sin depender de datos reales. */
const raiz = require('path').resolve(__dirname, '..', '..') + '/';
const XLSX = require(raiz + 'web/lib/xlsx.full.min.js');

const ENCABEZADO = ['Dirección IP Anterior', 'Usuario Asignado', 'Departamento', 'Ubicacion', 'Responsable', 'Fecha', 'Direccion IP Nueva', 'Observación', 'Switch Y Puerto'];
const NOMBRES = ['Ana Pérez', 'Luis Mejía', 'Marta Ruiz', 'José Castro', 'Elena Soto', 'Pablo Reyes', 'Rita Flores', 'Omar Díaz'];

// filas: IPs .desde a .hasta de una red; los datos se reparten de forma predecible
function hoja(prefijo, desde, hasta, depto, sede, opciones = {}) {
  const filas = [['v', '', '', '', prefijo + '.0', '', '', '24.0'], ENCABEZADO];
  for (let i = desde; i <= hasta; i++) {
    const k = i - desde, ip = prefijo + '.' + i;
    let usuario = NOMBRES[k % NOMBRES.length] + ' ' + (k + 1), sw = '', obs = 'Listo';
    if (k % 7 === 5) usuario = '1190-' + String(5000 + k).padStart(4, '0');            // equipo sin persona: número de inventario
    if (k % 9 === 8) { usuario = 'Punto libre'; obs = ''; }
    if (k % 11 === 10) { usuario = ''; obs = ''; }                                       // sin llenar
    if (usuario && !/libre/i.test(usuario) && opciones.switch && k % 2 === 0) sw = opciones.switch(k);
    filas.push(['10.20.9.' + (100 + k), usuario, depto, sede, usuario, new Date(Date.UTC(2026, 8, 17)), ip, obs, sw]);
  }
  return filas;
}

function libro(hojas) {
  const wb = XLSX.utils.book_new();
  Object.entries(hojas).forEach(([nombre, filas]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas), nombre));
  return XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellDates: true });
}

// Dos sedes de ejemplo: Centro (VLAN 123 y 130) y Norte (VLAN 119)
function libros() {
  return {
    'Direccionamiento IP Centro.xlsx': libro({
      'VLAN-123': hoja('10.20.23', 3, 20, 'Contabilidad', 'CENTRO', { switch: k => 'SW06 FA0/' + (10 + k) }),
      'VLAN-130': hoja('10.20.30', 3, 39, 'Televentas', 'CENTRO', { switch: k => 'SW02.CEN-PTEC-GIG0/' + (10 + k) })
    }),
    'Direccionamiento IP Norte.xlsx': libro({
      'Vlan 119': hoja('10.20.19', 3, 14, 'Atención al cliente', 'NORTE', { switch: k => 'SW01-FAST0/' + (1 + k) })
    })
  };
}

module.exports = { libros };
