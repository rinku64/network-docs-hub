/* db.js — datos de la app: sedes, VLANs, switches y direcciones IP.
   Las funciones de aquí no guardan nada: el guardado lo hace api.js contra el servidor. */
(function (root) {
  'use strict';

  const ESTADOS = ['en uso', 'libre', 'pendiente', 'sin revisar'];
  const TIPOS = ['PC', 'Impresora', 'Teléfono IP', 'Servidor', 'Switch / red', 'WiFi / AP', 'Cámara', 'Otro', 'Sin clasificar'];

  const ahora = () => new Date().toISOString();
  const quitarTildes = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const slug = s => quitarTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const ipNum = ip => String(ip).split('.').reduce((a, o) => a * 256 + (+o || 0), 0);
  const ipValida = ip => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every(o => +o <= 255);
  /* Una misma IP puede existir en sedes distintas (cada sede es una red aparte): el identificador es sede + IP. */
  const claveIp = (sedeId, ip) => sedeId + '|' + ip;
  const colador = new Intl.Collator('es', { numeric: true }); // uno solo para todo: crear uno por comparación es lento
  const natural = (a, b) => colador.compare(String(a), String(b));

  const vacia = () => ({ sedes: {}, vlans: {}, switches: {}, ips: {} });

  const ipsDeVlan = (db, vlanId) =>
    Object.values(db.ips).filter(r => r.vlanId === vlanId).sort((a, b) => ipNum(a.ip) - ipNum(b.ip));

  function contar(lista) {
    const c = { total: lista.length };
    ESTADOS.forEach(e => { c[e] = 0; });
    lista.forEach(r => { c[r.estado] = (c[r.estado] || 0) + 1; });
    return c;
  }

  function nuevaIp(ip, vlanId, sedeId, extra) {
    return Object.assign({ id: claveIp(sedeId, ip), ip, vlanId, sedeId, estado: 'sin revisar', tipo: 'Sin clasificar', nombre: '',
      inventario: '', departamento: '', ubicacion: '', estacion: '', responsable: '', switchId: '', puerto: '',
      puertoCrudo: '', ipAnterior: '', motivo: '', fecha: '', nota: '', updatedAt: ahora() }, extra || {});
  }

  function crearSede(db, nombre) {
    const id = slug(nombre);
    if (!id) throw new Error('Escribe un nombre para la sede.');
    if (db.sedes[id]) throw new Error('Ya existe una sede con ese nombre.');
    db.sedes[id] = { id, nombre: nombre.trim() };
    return id;
  }

  /* Tipos de puerto: Fa = FastEthernet (100 Mb), Gi = GigabitEthernet (1 Gb), Te = TenGigabitEthernet (10 Gb). */
  const TIPOS_PUERTO = [{ pref: 'Fa', nombre: 'FastEthernet' }, { pref: 'Gi', nombre: 'GigabitEthernet' }, { pref: 'Te', nombre: 'TenGigabitEthernet' }];
  const prefijoDe = p => { const m = String(p || '').match(/^(Fa|Gi|Te)/); return m ? m[1] : ''; };
  const nombreLargoPuerto = p => {
    const t = TIPOS_PUERTO.find(x => x.pref === prefijoDe(p));
    return t ? t.nombre + String(p).slice(2) : String(p || '');
  };
  /* Puerto escrito de cualquier manera → forma única: sin ceros de más ("0/04" → "0/4", "Fa/09" → "Fa0/9")
     y, si solo pusieron el número, es el 0/N ("4" → "0/4", "Gi 15" → "Gi0/15"). Si no dice Fa o Gi, se deja sin tipo (la página lo marca en rojo). */
  function normalizarPuerto(p) {
    const s = String(p || '').trim();
    if (!s) return '';
    const pref = prefijoDe(s), partes = s.slice(pref.length).trim().replace(/^\/+/, '').split('/');
    if (!partes.every(x => /^\d+$/.test(x.trim()))) return s;      // algo raro: se deja tal cual
    const n = partes.map(x => String(+x)).join('/');
    return pref + (partes.length === 1 ? '0/' + n : n);
  }
  /* Une el tipo (Fa/Gi/Te) y el número; si escriben "Gi0/5" o "fast 0/5" en el número, lo entiende. */
  function armarPuerto(prefijo, numero) {
    let n = String(numero || '').trim(), pref = prefijo || '';
    const m = n.match(/^(fa(?:st)?(?:ethernet)?|gi(?:g(?:abit)?)?(?:ethernet)?|te(?:n(?:gig(?:abit)?)?)?(?:ethernet)?)\s*(.*)$/i);
    if (m) { pref = /^f/i.test(m[1]) ? 'Fa' : /^g/i.test(m[1]) ? 'Gi' : 'Te'; n = m[2].trim(); }
    return n ? normalizarPuerto(pref + n) : '';
  }
  /* Nombre del switch en forma única: "SW06", "Sw 6", "S6", "sw-06" → "SW-06"; "SW_TTHH" → "SW-TTHH". Otro nombre se deja como está. */
  function nombreSwitch(t) {
    const s = String(t || '').trim().replace(/\s+/g, ' ');
    if (!s) return '';
    let m = s.match(/^s(?:w)?[\s_.-]*0*(\d+)$/i);
    if (m) return 'SW-' + m[1].padStart(2, '0');
    m = s.match(/^sw[\s_.-]*(.+)$/i);
    if (m) { const r = m[1].replace(/_/g, ' ').trim(); return 'SW-' + (r === r.toUpperCase() ? r : r[0].toUpperCase() + r.slice(1)); }
    return s;
  }
  /* Mayúsculas y minúsculas uniformes, como manda la escritura: solo las siglas (y lo que lleva números, como PRTCONT16C o «3° piso») van en mayúsculas.
     · nombre:  cada palabra con mayúscula, salvo «de, del, la, y…» (personas, equipos, lugares)  →  «Marco Alemán», «Centro/ Palacios»
     · oracion: solo la primera letra (departamentos, áreas)                                        →  «Plan médico», «CENCAPH salón 1»
     · primera: solo se pone en mayúscula la primera letra y el resto se respeta (notas, texto libre) */
  const SIGLAS = new Set(['AP', 'CCTV', 'CENCAPH', 'CPU', 'CRT', 'DHCP', 'DNS', 'DVR', 'HP', 'ID', 'IP', 'LAN', 'NOC', 'NVR', 'OMC', 'PC', 'POS', 'PRI', 'PRTG',
    'RRHH', 'SICO', 'SIMS', 'SOC', 'TI', 'TTHH', 'TV', 'UPEG', 'UPS', 'USB', 'VLAN', 'VPN', 'WAN']);
  // Dentro de un nombre van en minúscula: las palabras de enlace y las que describen cosas, que nunca son nombre de persona («PC compartida», «Reloj marcador»).
  const MENORES = new Set(['a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los', 'o', 'para', 'por', 'sin', 'todos', 'u', 'y',
    'compartida', 'compartido', 'data', 'impresora', 'juntas', 'marcador', 'pantalla', 'sala', 'server', 'trabajo']);
  const mayuscula = w => w.charAt(0).toUpperCase() + w.slice(1);
  function escritura(texto, modo) {
    const s = String(texto == null ? '' : texto).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (modo === 'primera') return mayuscula(s);
    if (modo === 'nombre' && /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i.test(s)) return s.toLowerCase();   // usuario de dominio (juan.gomez): va en minúscula
    let primera = true;
    return s.replace(/[\p{L}\p{N}°ºª]+/gu, (w, pos) => {
      const inicio = primera; primera = false;
      if (/\d/.test(w)) return w;
      if (SIGLAS.has(w.toUpperCase())) return w.toUpperCase();
      const min = w.toLowerCase();
      if (inicio) return mayuscula(min);
      if (s[pos - 1] === '(' && w !== w.toUpperCase()) return w;            // entre paréntesis se respeta («(Linux)», «(encargado)»)
      if (modo === 'oracion' || MENORES.has(min)) return min;
      return mayuscula(min);
    });
  }
  // CRT en mayúsculas, como está rotulado ("cen-inf.tgu" → "CEN-INF.TGU").
  const normalizarCrt = t => String(t || '').trim().replace(/\s+/g, ' ').toUpperCase();
  // Un switch es su nombre + su CRT: el SW-01 de un CRT no es el SW-01 de otro.
  const idSwitch = (sedeId, nombre, crt) => sedeId + '--' + slug(nombre + (crt ? ' ' + crt : ''));

  function crearSwitch(db, sedeId, nombre, extra) {
    const e = extra || {}, n = nombreSwitch(nombre), crt = normalizarCrt(e.ubicacion);
    let id = idSwitch(sedeId, n, crt), k = 2;
    const mismo = w => w.nombre === n && normalizarCrt(w.ubicacion || w.descripcion) === crt;
    while (db.switches[id] && !mismo(db.switches[id])) id = idSwitch(sedeId, n, crt) + '-' + k++;   // ese id lo tiene otro switch (al que le cambiaron el CRT)
    if (!db.switches[id]) {
      db.switches[id] = { id, sedeId, nombre: n, descripcion: e.descripcion || '', ubicacion: crt, tipoPuertos: e.tipoPuertos || '',
        cantidad: e.cantidad || '', modelo: e.modelo || '', ipGestion: e.ipGestion || '' };
    }
    return id;
  }

  /* Crea una VLAN /24 y sus IPs (por defecto .1 a .254; la .1 queda para la puerta de enlace). */
  function crearVlan(db, { sedeId, numero, nombre, prefijo, desde, hasta }) {
    numero = String(numero).trim();
    if (!/^\d{1,4}$/.test(numero)) throw new Error('El número de VLAN debe ser un número.');
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(prefijo)) throw new Error('El prefijo de red debe verse así: 10.20.23');
    const id = sedeId + '-' + numero;
    if (db.vlans[id]) throw new Error('Esa sede ya tiene la VLAN ' + numero + '.');
    const a = desde === undefined || desde === '' ? 1 : +desde, b = hasta === undefined || hasta === '' ? 254 : +hasta;
    if (!(a >= 1 && b <= 254 && a <= b)) throw new Error('El rango de IPs debe estar entre 1 y 254 (por ejemplo de 2 a 254).');
    const choques = [];
    for (let i = a; i <= b; i++) if (db.ips[claveIp(sedeId, prefijo + '.' + i)]) choques.push(prefijo + '.' + i);
    if (choques.length) {
      const o = db.ips[claveIp(sedeId, choques[0])], ov = db.vlans[o.vlanId];
      throw new Error('No se creó la VLAN: ' + choques.length + ' de esas IPs ya existen en esta misma sede (por ejemplo ' + choques[0] + ', en la VLAN ' +
        (ov ? ov.numero : '?') + '). Dentro de una sede una IP no puede estar en dos VLANs. Elige otra red u otro rango.');
    }
    db.vlans[id] = { id, sedeId, numero, nombre: (nombre || '').trim(), subred: prefijo + '.0/24' };
    for (let i = a; i <= b; i++) {
      const ip = prefijo + '.' + i;
      db.ips[claveIp(sedeId, ip)] = nuevaIp(ip, id, sedeId, i === 1 ? { estado: 'en uso', tipo: 'Switch / red', nombre: 'Puerta de enlace' } : {});
    }
    return id;
  }

  /* Combina otra copia de los datos dentro de db.
     soloNuevos=true: no toca lo que ya existe. Si no, gana el registro más reciente. */
  function fusionar(db, otro, { soloNuevos } = {}) {
    const r = { ipsNuevas: 0, ipsActualizadas: 0, ipsIgnoradas: 0, vlansNuevas: 0, sedesNuevas: 0, switchesNuevos: 0 };
    Object.values(otro.sedes || {}).forEach(s => { if (!db.sedes[s.id]) { db.sedes[s.id] = s; r.sedesNuevas++; } });
    Object.values(otro.vlans || {}).forEach(v => { if (!db.vlans[v.id]) { db.vlans[v.id] = v; r.vlansNuevas++; } });
    Object.values(otro.switches || {}).forEach(s => { if (!db.switches[s.id]) { db.switches[s.id] = s; r.switchesNuevos++; } });
    Object.values(otro.ips || {}).forEach(n => {
      if (!n.id) n.id = claveIp(n.sedeId, n.ip); // respaldos de versiones anteriores
      const a = db.ips[n.id];
      if (!a) { db.ips[n.id] = n; r.ipsNuevas++; }
      else if (!soloNuevos && String(n.updatedAt) > String(a.updatedAt)) { if (a._rev) n._rev = a._rev; db.ips[n.id] = n; r.ipsActualizadas++; }
      else r.ipsIgnoradas++;
    });
    return r;
  }

  const api = { claveIp, ESTADOS, TIPOS, TIPOS_PUERTO, prefijoDe, nombreLargoPuerto, armarPuerto, ahora, slug, quitarTildes, ipNum, ipValida, natural, vacia,
    ipsDeVlan, contar, nuevaIp, crearSede, crearSwitch, crearVlan, fusionar, normalizarPuerto, nombreSwitch, normalizarCrt, idSwitch, escritura };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RedDB = api;
})(typeof window !== 'undefined' ? window : globalThis);
