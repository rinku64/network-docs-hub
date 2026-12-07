/* parser.js — lee los Excel "Direccionamiento IP <sede>.xlsx" y los convierte
   al formato de la app. Es tolerante: lo que no entiende lo deja en la nota y lo avisa. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./db.js') : root.RedDB;
  const norm = s => D.quitarTildes(s).toLowerCase().replace(/\s+/g, ' ').trim();

  function texto(v) {
    if (v instanceof Date) return fechaIso(v);
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function fechaIso(d) {
    if (isNaN(d)) return '';
    // SheetJS entrega las fechas a medianoche UTC; sumamos 12 h para evitar corrimientos de zona horaria.
    const x = new Date(d.getTime() + 12 * 3600 * 1000);
    return x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0') + '-' + String(x.getUTCDate()).padStart(2, '0');
  }

  const COLUMNAS = {
    ipAnt: /^(direccion )?ip anterior$/, usuario: /^usuario asignado$/, depto: /^departamento$/, estacion: /^estacion$/,
    ubic: /^ubicacion$/, resp: /^responsable$/, fecha: /^fecha$/, ip: /^direccion ip nueva$/, obs: /^observacion$/,
    coment: /^comentario$/, sw: /^switch y puerto$/
  };
  const SIN_PUERTO = /^(impresora|wifi|pendiente|disponible|libre|pendiente( de)? cambio|ocupada.*|puertos? (de red|libre)|\.+)$/i;

  /* "SW06 FA0/19", "Puerto 40 SW2 analisis", "SW02.CEN-PTEC-GIG0/10" ... → { switchKey, desc, puerto } */
  function parsePuerto(crudo) {
    const r = { switchKey: '', desc: '', puerto: '', crudo };
    if (!crudo) return r;
    if (SIN_PUERTO.test(crudo)) { r.nota = crudo; return r; }
    let s = crudo, m;
    if ((m = s.match(/^puerto\s+([\d/]+)\s*(.*)$/i))) {
      r.puerto = D.normalizarPuerto(m[1]); s = m[2];
    } else if ((m = s.match(/(?<![a-z])(fa(?:st)?(?:ethernet)?|gi(?:g(?:abit)?)?(?:ethernet)?)\s*(\/?\d+(?:\/\d+)*)\s*\.?$/i))) {
      r.puerto = D.normalizarPuerto((/^f/i.test(m[1]) ? 'Fa' : 'Gi') + m[2]); s = s.slice(0, m.index);
    } else if ((m = s.match(/(?:^|[\s._-])(\d+(?:\/\d+)+)\s*$/))) {
      r.puerto = D.normalizarPuerto(m[1]); s = s.slice(0, m.index);
    }
    s = s.replace(/^[\s._-]+|[\s._-]+$/g, '');
    if (s) {
      if ((m = s.match(/^(?:sw|s)[\s_-]*0*(\d+)(?!\d)[\s._-]*(.*)$/i))) { r.switchKey = D.nombreSwitch('SW' + m[1]); r.desc = D.normalizarCrt(m[2].replace(/[\s._-]+$/, '')); }
      else if ((m = s.match(/^sw[\s._-]*(.+)$/i))) { r.switchKey = D.nombreSwitch('SW ' + m[1].trim()); }
    }
    return r;
  }

  function detectaTipo(t, nombre) {
    if (/impresora/i.test(t)) return 'Impresora';
    if (/tel[eé]fono/i.test(t)) return 'Teléfono IP';
    if (/servidor/i.test(t)) return 'Servidor';
    if (/wifi|access point/i.test(t)) return 'WiFi / AP';
    if (/c[aá]mara/i.test(t)) return 'Cámara';
    return nombre ? 'PC' : 'Sin clasificar';
  }

  /* rows: matriz de la hoja (sheet_to_json con header:1). Devuelve { vlan, ips, switches, avisos } o null. */
  function parseHoja(sede, nombreHoja, rows) {
    const avisos = [];
    const aviso = m => avisos.push(sede.nombre + ' / ' + nombreHoja + ': ' + m);
    let hi = -1, extras = [];
    const col = {};
    for (let i = 0; i < rows.length && hi < 0; i++) {
      const hs = (rows[i] || []).map(c => norm(texto(c)));
      if (hs.some(h => COLUMNAS.ip.test(h))) {
        hi = i;
        Object.entries(COLUMNAS).forEach(([k, re]) => { col[k] = hs.findIndex(h => re.test(h)); });
        // Columnas que la gente agregó sin nombre («Columna 1»…): lo que escriban ahí no se pierde, se guarda como comentario.
        const usadas = new Set(Object.values(col));
        extras = rows.reduce((m, r) => Math.max(m, (r || []).length), 0) > 0 ? [...Array(rows.reduce((m, r) => Math.max(m, (r || []).length), 0)).keys()]
          .filter(c => !usadas.has(c) && (!hs[c] || /^columna \d+$/.test(hs[c]))) : [];
      }
    }
    if (hi < 0) { aviso('hoja sin encabezados reconocibles, se omitió.'); return null; }
    const mv = nombreHoja.match(/(\d{2,4})/);
    if (!mv) { aviso('no se pudo saber el número de VLAN por el nombre de la hoja, se omitió.'); return null; }
    const numero = mv[1];
    const vlanId = sede.id + '-' + numero;
    const get = (r, k) => (col[k] >= 0 && col[k] < r.length) ? texto(r[col[k]]) : '';

    const ips = {}, switches = {}, deptos = {}, terceros = {}, lista = [];
    const libre = /(punto |puerto )?libre|disponible/i;
    // Las IP viejas y las nuevas son listas distintas: que la IP nueva de alguien haya sido la IP vieja de otro es el reordenamiento, no un choque.
    // Lo que sí indica un problema es una IP NUEVA repetida: desde esa fila empieza una «lista aparte» (personas anotadas debajo de la tabla).
    let vistas = 0, enLista = false;
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const ip = get(r, 'ip');
      if (!ip) continue;
      vistas++;
      if (!D.ipValida(ip)) { aviso('fila ' + (i + 1) + ': "' + ip + '" no parece una IP, se omitió.'); continue; }
      const quien = get(r, 'usuario'), persona = !!quien && !libre.test(quien);
      if (ips[ip] && ips[ip].estado === 'libre' && persona && !enLista) { ips[ip] = armar(ip, r); continue; }   // la IP estaba «disponible»: se le da a esta persona
      if (!enLista && ips[ip] && persona) enLista = true;
      if (enLista) { if (persona) lista.push({ fila: i + 1, ip, r }); continue; }
      if (ips[ip]) { aviso('fila ' + (i + 1) + ': la IP ' + ip + ' está repetida en la hoja, se conservó la primera.'); continue; }
      ips[ip] = armar(ip, r);
    }
    // Regla del equipo: a cada persona de la lista aparte le toca, en orden, la IP que sigue a la última de la tabla (la tabla llegó a la .33 → .34, .35…),
    // saltando las que ya tengan dueño. La IP que anotaron es su IP vieja. No se sabe si el cambio se hizo: queda como cambiada (en uso) y se corrige después.
    if (lista.length) {
      const nums = Object.keys(ips).map(D.ipNum), mayor = Object.keys(ips).find(k => D.ipNum(k) === Math.max(...nums));
      const base = mayor.split('.').slice(0, 3).join('.');
      let n = +mayor.split('.')[3] + 1;
      // Sin fecha anotada: seguramente se hizo el mismo día que lo último que se llenó en la hoja, así que se usa la fecha más reciente.
      const ultimaFecha = Object.values(ips).map(o => o.fecha).filter(Boolean).sort().pop() || '';
      lista.forEach(x => {
        while (n < 255 && ips[base + '.' + n] && ips[base + '.' + n].estado !== 'libre') n++;
        if (n >= 255) { aviso('fila ' + x.fila + ': no quedan IPs en la red para «' + get(x.r, 'usuario') + '», se omitió.'); return; }
        const nueva = base + '.' + n++, rec = armar(nueva, x.r);
        Object.assign(rec, { estado: rec.estado === 'pendiente' ? 'pendiente' : 'en uso', ipAnterior: x.ip, fecha: rec.fecha || ultimaFecha });
        ips[nueva] = rec;
        aviso('fila ' + x.fila + ': «' + get(x.r, 'usuario') + '» estaba debajo de la tabla con la ' + x.ip + '; le toca la ' + nueva + ' (la ' + x.ip + ' queda como su IP vieja).');
      });
    }

    function armar(ip, r) {
      const usuario = get(r, 'usuario'), ipAntTxt = get(r, 'ipAnt'), obs = get(r, 'obs');
      const coment = [get(r, 'coment'), ...extras.filter(c => texto(r[c])).map(c => (texto(rows[hi][c]) || 'Columna sin nombre') + ': ' + texto(r[c]))].filter(Boolean).join(' · ');
      const swTxt = get(r, 'sw');
      let nombre = D.escritura(usuario, 'nombre'), inventario = '';
      const mi = usuario.match(/^(\d{4})[- ]?(\d{4})(?:\.0)?$/);
      if (mi) { inventario = mi[1] + '-' + mi[2]; nombre = ''; }

      const soloPendiente = /^pendiente$/i;
      const notas = [];
      // La IP vieja es solo un registro (un usuario nuevo no la tiene): que falte, o que diga solo «pendiente», no es un problema.
      // Una frase más larga que diga «pendiente» («Pendiente computadora mala») sí es un cambio sin hacer; otras descripciones («Impresora HP») no.
      // Un dato que falte (puerto, switch, departamento…) nunca cambia el estado: la página lo marca en rojo y ya.
      const fraseAnt = ipAntTxt && !D.ipValida(ipAntTxt) && !soloPendiente.test(ipAntTxt) && !libre.test(ipAntTxt) ? ipAntTxt : '';
      const hechoTxt = /se cambi[oó]/i.test(obs + ' ' + coment + ' ' + swTxt);
      // «Pendiente (no se encontró en el switch)» es un dato que falta, no un cambio de IP; si la observación dice «Listo», el cambio ya se hizo.
      const sobreCambio = t => /pendiente|falta( de)? cambi|falta liberar|contrase|no permite cambiar/i.test(t) && !/no se encontr/i.test(t);
      const pideCambio = !hechoTxt && !/^listo$/i.test(obs) && (sobreCambio(usuario + ' ' + obs + ' ' + coment)
        || (/cambi/i.test(swTxt) && /pendiente|falta/i.test(swTxt)));
      let estado;
      if (libre.test(usuario) || libre.test(ipAntTxt)) estado = 'libre';
      else if (soloPendiente.test(usuario)) { estado = 'libre'; notas.push('Usuario anotado en el Excel: ' + usuario + ' (revisar)'); }   // sin persona asignada: queda libre, con lo que anotaron
      else if (pideCambio) estado = 'pendiente';
      else if (/pendiente/i.test(fraseAnt)) estado = 'pendiente';   // «Pendiente computadora mala»: el cambio no se ha podido hacer
      else if (!nombre && !inventario) estado = 'libre';   // IP sin nada anotado = punto libre (a veces se dejan varios por si se conecta algo a futuro)
      else estado = 'en uso';
      if (estado === 'libre') { nombre = ''; inventario = ''; }

      const pp = parsePuerto(swTxt);
      let switchId = '';
      const puerto = pp.puerto;
      // Regla del equipo: si el switch está escrito igual (sin importar mayúsculas), es el mismo; si está escrito distinto, queda aparte
      // y se corrige después. El nombre sí se lleva a una sola forma (SW01, Sw 1, S1 → SW-01); lo que va después es su CRT.
      if (pp.switchKey) {
        switchId = D.idSwitch(sede.id, pp.switchKey, pp.desc);
        if (!switches[switchId]) switches[switchId] = { id: switchId, sedeId: sede.id, nombre: pp.switchKey, descripcion: '', ubicacion: pp.desc, tipoPuertos: '', cantidad: '', modelo: '', ipGestion: '' };
      }
      const sinEntender = swTxt && !pp.nota && (!pp.switchKey || !pp.puerto);
      if (sinEntender) { notas.push('Switch/puerto original: ' + swTxt); }
      if (pp.nota && !/^\.+$/.test(pp.nota)) notas.push('Columna switch: ' + pp.nota);
      if (obs && !/^listo$/i.test(obs)) notas.push(D.escritura(obs, 'primera'));
      if (coment) notas.push(D.escritura(coment, 'primera'));
      const ipAnt = D.ipValida(ipAntTxt) ? ipAntTxt : '';
      // por qué sigue pendiente: lo que escribieron en observación/comentario, o en la columna de IP anterior si ahí pusieron una frase
      const motivo = estado !== 'pendiente' && estado !== 'sin revisar' ? '' : [obs, coment, fraseAnt].filter(x => x && !/^listo$/i.test(x)).map(x => D.escritura(x, 'primera')).join(' · ');
      if (fraseAnt) notas.push('IP anterior: ' + fraseAnt);

      const dep = D.escritura(get(r, 'depto'), 'oracion'), resp = D.escritura(get(r, 'resp'), 'nombre');
      if (dep) deptos[dep] = (deptos[dep] || 0) + 1;
      const t3 = ip.split('.').slice(0, 3).join('.');
      terceros[t3] = (terceros[t3] || 0) + 1;

      return D.nuevaIp(ip, vlanId, sede.id, {
        estado, tipo: detectaTipo(usuario + ' ' + obs + ' ' + swTxt, nombre), nombre, inventario, departamento: dep,
        ubicacion: D.escritura(get(r, 'ubic'), 'nombre'), estacion: D.escritura(get(r, 'estacion'), 'oracion'),
        responsable: resp && resp !== nombre && !/^(usado|puerto libre|punto libre|impresora.*)$/i.test(resp) ? resp : '',
        switchId, puerto, puertoCrudo: sinEntender ? swTxt : '', ipAnterior: ipAnt, motivo, fecha: /^\d{4}-\d{2}-\d{2}$/.test(get(r, 'fecha')) ? get(r, 'fecha') : '',
        nota: notas.join(' · ')
      });
    }
    if (!vistas) { aviso('sin direcciones IP, se omitió.'); return null; }
    const top = obj => Object.entries(obj).sort((a, b) => b[1] - a[1])[0];
    const prefijo = top(terceros)[0];
    const esperado = (+numero % 100);
    if (prefijo.split('.')[2] !== String(esperado)) aviso('la red ' + prefijo + '.x no coincide con el patrón de la VLAN ' + numero + ' (revisar).');
    const nomVlan = deptos && Object.keys(deptos).length ? top(deptos)[0] : '';
    return { vlan: { id: vlanId, sedeId: sede.id, numero, nombre: nomVlan, subred: prefijo + '.0/24' }, ips, switches, avisos };
  }

  /* XLSX: la librería SheetJS; wb: libro leído con cellDates:true; nombreArchivo: "Direccionamiento IP Centro.xlsx" */
  function parseLibro(XLSX, wb, nombreArchivo) {
    const base = nombreArchivo.replace(/\.[^.]+$/, '').replace(/^\s*direccionamiento\s*ip\s*/i, '').trim() || nombreArchivo;
    const sede = { id: D.slug(base), nombre: base };
    const out = D.vacia();
    out.sedes[sede.id] = sede;
    const avisos = [];
    wb.SheetNames.forEach(n => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
      const h = parseHoja(sede, n, rows);
      if (!h) { avisos.push(sede.nombre + ' / ' + n + ': hoja vacía u omitida.'); return; }
      avisos.push(...h.avisos);
      if (out.vlans[h.vlan.id]) { avisos.push(sede.nombre + ' / ' + n + ': VLAN ' + h.vlan.numero + ' repetida, se omitió.'); return; }
      out.vlans[h.vlan.id] = h.vlan;
      Object.assign(out.switches, h.switches);
      Object.values(h.ips).forEach(r => {
        if (out.ips[r.id]) avisos.push(sede.nombre + ' / ' + n + ': la IP ' + r.ip + ' ya existe en otra hoja de esta sede (VLAN ' + out.vlans[out.ips[r.id].vlanId].numero + '), se conservó la primera.');
        else out.ips[r.id] = r;
      });
    });
    // Fa = FastEthernet, Gi = GigabitEthernet: se deduce de los puertos ya anotados en cada switch.
    Object.values(out.switches).forEach(w => {
      const tipos = new Set(Object.values(out.ips).filter(r => r.switchId === w.id).map(r => D.prefijoDe(r.puerto)).filter(Boolean));
      w.tipoPuertos = tipos.size === 1 ? [...tipos][0] : tipos.size > 1 ? 'mixto' : '';
    });
    return { datos: out, avisos };
  }

  const api = { parsePuerto, parseHoja, parseLibro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RedParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
