/* comandos-gen.js — arma configuraciones y comandos para switches Cisco Catalyst 2950 y 2960.
   No toca la pantalla: recibe datos y devuelve bloques de comandos y avisos (así se puede probar aparte).
   Reglas del equipo: el nombre del switch queda como SW-01; los puertos con su tipo (Fa/Gi); lo que falta o está mal se avisa, nunca se inventa. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./db.js') : root.RedDB;

  const TIPOS = { fa: 'FastEthernet', gi: 'GigabitEthernet', te: 'TenGigabitEthernet' };
  const MAX_BLOQUE = 28;                 // líneas por bloque: la consola de un switch viejo (9600) pierde caracteres si se pega demasiado de una vez
  const MAX_DESC = 60;
  const ascii = t => D.quitarTildes(String(t == null ? '' : t)).replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
  const limpiaDesc = t => ascii(t).replace(/[?#!]/g, '').slice(0, MAX_DESC).trim();

  /* ---------- redes: máscara, IP ---------- */
  function prefijoDe(m) {
    const t = String(m || '').trim();
    if (/^\/?\d{1,2}$/.test(t)) { const n = +t.replace('/', ''); return n >= 0 && n <= 32 ? n : null; }
    if (!D.ipValida(t)) return null;
    const b = D.ipNum(t).toString(2).padStart(32, '0');
    return /^1*0*$/.test(b) ? (b.indexOf('0') < 0 ? 32 : b.indexOf('0')) : null;
  }
  const mascaraDe = p => { const n = p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0; return [24, 16, 8, 0].map(d => (n >>> d) & 255).join('.'); };
  const mismaRed = (a, b, p) => { const m = p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0; return ((D.ipNum(a) & m) >>> 0) === ((D.ipNum(b) & m) >>> 0); };

  /* ---------- nombres ---------- */
  // SW06, sw 6, S6 → SW-06; cualquier otro nombre se deja pero solo con letras, números y guion (lo que acepta el hostname).
  function nombreHost(t) { return ascii(D.nombreSwitch(ascii(t))).replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63); }
  const nombreVlan = t => ascii(t).replace(/\s+/g, '_').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);

  /* ---------- puertos y rangos ---------- */
  // «Fa0/1 - 20», «gi 0/1», «Fa0/1 - 10, Fa0/15» → partes con tipo, prefijo y números. Sin Fa/Gi no se adivina: se avisa.
  function parsearRango(texto) {
    const t = ascii(texto);
    if (!t) return { vacio: true, segs: [] };
    const segs = [];
    for (const parte of t.split(/\s*,\s*/)) {
      const m = parte.match(/^(fa|gi|te)[a-z]*\s*(\d+(?:\/\d+)+)(?:\s*-\s*(\d+))?$/i);
      if (!m) {
        if (/^\d+(\/\d+)+/.test(parte)) return { error: 'A «' + parte + '» le falta Fa o Gi (por ejemplo Fa' + parte + ').', segs: [] };
        return { error: '«' + parte + '» no parece un puerto (ejemplos: Fa0/1 - 20, Gi0/1).', segs: [] };
      }
      const nums = m[2].split('/'), ini = +nums.pop(), fin = m[3] ? +m[3] : ini;
      if (fin < ini) return { error: 'El rango «' + parte + '» va al revés.', segs: [] };
      segs.push({ tipo: TIPOS[m[1].toLowerCase()], prefijo: nums.join('/') + '/', ini, fin });
    }
    return { segs };
  }
  const textoSeg = s => s.tipo + s.prefijo + s.ini + (s.fin > s.ini ? ' - ' + s.fin : '');
  const interfazDe = segs => segs.length === 1 && segs[0].ini === segs[0].fin ? 'interface ' + textoSeg(segs[0]) : 'interface range ' + segs.map(textoSeg).join(' , ');
  const puertosDe = segs => { const s = new Set(); segs.forEach(g => { for (let n = g.ini; n <= g.fin && n < g.ini + 200; n++) s.add(g.tipo + g.prefijo + n); }); return s; };
  // «Fa0/9» → «FastEthernet0/9» (null si no dice si es Fa o Gi)
  function interfazDePuerto(p) {
    const m = String(p || '').match(/^(Fa|Gi|Te)(\d+(?:\/\d+)+)$/);
    return m ? TIPOS[m[1].toLowerCase()] + m[2] : null;
  }

  /* ---------- VLAN ---------- */
  // Líneas «117 Tesoreria», «117, Tesoreria», «117 - Tesoreria».
  function parsearVlans(texto) {
    const vlans = [], errores = [];
    String(texto || '').split(/\r?\n/).forEach((l, i) => {
      if (!l.trim()) return;
      const m = l.trim().match(/^(\d{1,4})\s*[-:,=]?\s*(.*)$/);
      if (!m) return errores.push('Línea ' + (i + 1) + ' de VLAN: debe empezar con el número («' + l.trim().slice(0, 30) + '»).');
      vlans.push({ id: +m[1], nombre: nombreVlan(m[2]) });
    });
    return { vlans, errores };
  }
  function parsearListaVlan(texto) {   // «117,118,120-125»
    const t = String(texto || '').replace(/\s+/g, '');
    if (!t) return { vacio: true, ids: [] };
    const ids = [];
    for (const p of t.split(',')) {
      const m = p.match(/^(\d{1,4})(?:-(\d{1,4}))?$/);
      if (!m) return { error: '«' + p + '» no es una VLAN válida (ejemplo: 117,118,120-125).', ids: [] };
      const a = +m[1], b = m[2] ? +m[2] : a;
      if (a < 1 || b > 4094 || b < a) return { error: 'La lista «' + p + '» está fuera de rango (1 a 4094).', ids: [] };
      ids.push(m[2] ? a + '-' + b : String(a));
    }
    return { ids, texto: ids.join(',') };
  }
  const idVlanValido = n => Number.isInteger(n) && n >= 1 && n <= 4094 && !(n >= 1002 && n <= 1005);

  /* ---------- estado inicial del formulario ---------- */
  const filaAcceso = () => ({ rango: '', vlan: '', voz: '', desc: '' });
  const filaTroncal = () => ({ rango: '', permitidas: '', nativa: '', desc: '' });
  function estadoInicial() {
    return {
      familia: '2960', hostname: '', dominio: '', zona: true, ntp: '', banner: '',
      secreto: '', usuario: 'admin', claveUsuario: '', ssh: true, telnet: false, consolaLogin: true,
      gestVlan: '1', gestIp: '', gestMascara: '255.255.255.0', gestGateway: '',
      vlansTexto: '', acceso: [filaAcceso()], trunks: [filaTroncal()], sinUso: '', vlanSinUso: '999',
      portfast: true, bpduguard: true, portSecurity: false, maxMac: '3', rapid: true, noLookup: true, timestamps: true, noHttp: true,
      vlansMapa: [], mapaPuertos: [], mapaOrigen: null
    };
  }

  /* ---------- análisis: todo lo que se ve, con sus avisos ---------- */
  function analizar(o) {
    const av = [];
    const e = (campo, texto) => av.push({ nivel: 'error', campo, texto });
    const f = (campo, texto) => av.push({ nivel: 'falta', campo, texto });
    const a = (campo, texto) => av.push({ nivel: 'aviso', campo, texto });
    const A = { av, host: nombreHost(o.hostname) };

    if (!A.host) f('hostname', 'Falta el nombre del switch (por ejemplo SW-01).');
    else if (A.host !== ascii(o.hostname)) a('hostname', 'El nombre se escribirá como «' + A.host + '» (solo letras, números y guion).');
    if (o.dominio && !/^[A-Za-z0-9.-]+$/.test(o.dominio.trim())) e('dominio', 'El dominio solo puede llevar letras, números, punto y guion.');
    if (o.banner && /#/.test(o.banner)) e('banner', 'El aviso no puede llevar el signo # (es el que marca el inicio y el final).');
    if (o.ntp && !D.ipValida(o.ntp.trim())) e('ntp', 'La IP del servidor de hora no es válida.');

    // contraseñas
    if (!o.secreto) f('secreto', 'Falta la contraseña de administrador (enable secret).');
    else {
      if (o.secreto.length < 8) a('secreto', 'La contraseña de administrador es corta: usa al menos 8 caracteres.');
      if (/[?\s]/.test(o.secreto)) a('secreto', 'La contraseña tiene un ? o espacios: el switch los toma de otra forma al escribirlos. Mejor evítalos.');
    }
    if ((o.ssh || o.consolaLogin) && (!o.usuario || !o.claveUsuario)) f('claveUsuario', 'Falta el usuario o su contraseña (se usa para entrar por consola y por SSH).');
    if (o.claveUsuario && o.claveUsuario.length < 8) a('claveUsuario', 'La contraseña del usuario es corta: usa al menos 8 caracteres.');
    if (o.claveUsuario && /[?\s]/.test(o.claveUsuario)) a('claveUsuario', 'La contraseña del usuario tiene un ? o espacios: mejor evítalos.');
    if (o.usuario && !/^[A-Za-z0-9._-]+$/.test(o.usuario.trim())) e('usuario', 'El usuario solo puede llevar letras, números, punto, guion y guion bajo.');
    if (o.secreto && o.claveUsuario && o.secreto === o.claveUsuario) a('claveUsuario', 'Conviene que la contraseña del usuario sea distinta de la de administrador.');
    if (o.ssh && (!o.dominio.trim() || !A.host || A.host.toLowerCase() === 'switch')) e('dominio', 'Para SSH hace falta un dominio y un nombre de switch distinto de «Switch».');
    if (!o.ssh && !o.telnet) a('ssh', 'Sin SSH ni Telnet no podrás entrar por red; solo por el cable de consola.');
    if (!o.ssh && o.telnet) a('telnet', 'Telnet envía las contraseñas sin cifrar por la red. Usa SSH si el switch lo permite.');
    if (o.ssh && o.familia === '2950') a('ssh', 'Algunos 2950 antiguos no tienen SSH. Si «crypto key generate» da error, usa Telnet y avísalo.');

    // VLAN
    const lista = parsearVlans(o.vlansTexto);
    lista.errores.forEach(t => e('vlansTexto', t));
    const vlans = new Map();                                  // id → nombre
    (o.vlansMapa || []).forEach(v => vlans.set(v.id, nombreVlan(v.nombre) || 'VLAN' + v.id));
    lista.vlans.forEach(v => {
      if (!idVlanValido(v.id) && v.id !== 1) { e('vlansTexto', 'La VLAN ' + v.id + ' no es válida (1 a 4094; la 1002 a 1005 están reservadas).'); return; }
      if (v.id === 1) { a('vlansTexto', 'La VLAN 1 existe siempre y no se crea ni se nombra: se omitió.'); return; }
      if (vlans.has(v.id) && (o.vlansMapa || []).every(m => m.id !== v.id)) a('vlansTexto', 'La VLAN ' + v.id + ' está repetida en la lista.');
      vlans.set(v.id, v.nombre || 'VLAN' + v.id);
    });
    A.vlans = vlans;
    const conoceVlan = n => n === 1 || vlans.has(n);

    // gestión
    A.gest = null;
    if (o.gestIp.trim()) {
      const g = o.gestVlan.trim() === '' ? 1 : +o.gestVlan;
      const p = prefijoDe(o.gestMascara);
      if (!D.ipValida(o.gestIp.trim())) e('gestIp', 'La IP de gestión no es válida.');
      else if (p === null) e('gestMascara', 'La máscara no es válida (ejemplo: 255.255.255.0 o /24).');
      else if (!idVlanValido(g)) e('gestVlan', 'La VLAN de gestión no es válida.');
      else {
        if (!conoceVlan(g)) a('gestVlan', 'La VLAN de gestión (' + g + ') no está en la lista de VLAN: créala o la interfaz no subirá.');
        if (!o.gestGateway.trim()) a('gestGateway', 'Sin gateway no se podrá administrar el switch desde otra red.');
        else if (!D.ipValida(o.gestGateway.trim())) e('gestGateway', 'El gateway no es una IP válida.');
        else if (!mismaRed(o.gestIp.trim(), o.gestGateway.trim(), p)) e('gestGateway', 'El gateway no está en la misma red que la IP del switch.');
        else if (o.gestGateway.trim() === o.gestIp.trim()) e('gestGateway', 'El gateway no puede ser la misma IP del switch.');
        A.gest = { vlan: g, ip: o.gestIp.trim(), mascara: mascaraDe(p), gateway: D.ipValida(o.gestGateway.trim()) ? o.gestGateway.trim() : '' };
      }
    } else if (o.gestGateway.trim()) a('gestIp', 'Pusiste gateway pero falta la IP del switch.');

    // puertos
    const usados = new Map();                                 // puerto → de dónde viene (para detectar repetidos)
    const registra = (segs, origen, campo) => puertosDe(segs).forEach(p => {
      if (usados.has(p)) a(campo, 'El puerto ' + p + ' aparece en «' + usados.get(p) + '» y en «' + origen + '».'); else usados.set(p, origen);
    });
    (o.mapaPuertos || []).forEach(p => { if (p.interfaz) { const r = parsearRango(p.interfaz); if (!r.error && !r.vacio) registra(r.segs, 'el Mapa de red', 'mapa'); } });
    A.acceso = [];
    o.acceso.forEach((r, i) => {
      const campo = 'acceso.' + i, nom = 'Puertos de acceso #' + (i + 1);
      if (!ascii(r.rango) && !r.vlan && !r.voz && !r.desc) return;                 // fila vacía: no cuenta
      const pr = parsearRango(r.rango);
      if (pr.vacio) return f(campo, nom + ': falta el rango de puertos.');
      if (pr.error) return e(campo, nom + ': ' + pr.error);
      const v = +r.vlan;
      if (!r.vlan) return f(campo, nom + ': falta la VLAN.');
      if (!idVlanValido(v)) return e(campo, nom + ': la VLAN ' + r.vlan + ' no es válida.');
      if (!conoceVlan(v)) a(campo, nom + ': la VLAN ' + v + ' no está en la lista de VLAN; el puerto quedará «inactive» hasta que exista.');
      let voz = 0;
      if (r.voz) { voz = +r.voz; if (!idVlanValido(voz)) return e(campo, nom + ': la VLAN de voz ' + r.voz + ' no es válida.'); if (voz === v) a(campo, nom + ': la VLAN de voz es igual a la de datos.'); else if (!conoceVlan(voz)) a(campo, nom + ': la VLAN de voz ' + voz + ' no está en la lista de VLAN.'); }
      registra(pr.segs, nom, campo);
      A.acceso.push({ segs: pr.segs, vlan: v, voz, desc: limpiaDesc(r.desc) });
    });
    A.trunks = [];
    o.trunks.forEach((r, i) => {
      const campo = 'trunks.' + i, nom = 'Troncal #' + (i + 1);
      if (!ascii(r.rango) && !r.permitidas && !r.nativa && !r.desc) return;
      const pr = parsearRango(r.rango);
      if (pr.vacio) return f(campo, nom + ': falta el puerto.');
      if (pr.error) return e(campo, nom + ': ' + pr.error);
      const pl = parsearListaVlan(r.permitidas);
      if (pl.error) return e(campo, nom + ': ' + pl.error);
      if (pl.vacio) a(campo, nom + ': sin lista de VLAN permitidas pasan todas las VLAN. Es mejor limitarlas.');
      let nativa = 0;
      if (r.nativa) { nativa = +r.nativa; if (!idVlanValido(nativa)) return e(campo, nom + ': la VLAN nativa no es válida.'); }
      registra(pr.segs, nom, campo);
      A.trunks.push({ segs: pr.segs, permitidas: pl.texto || '', nativa, desc: limpiaDesc(r.desc) });
    });
    A.sinUso = null;
    if (ascii(o.sinUso)) {
      const pr = parsearRango(o.sinUso), v = +o.vlanSinUso;
      if (pr.error) e('sinUso', 'Puertos sin uso: ' + pr.error);
      else if (!idVlanValido(v)) e('vlanSinUso', 'La VLAN para los puertos sin uso no es válida.');
      else { registra(pr.segs, 'Puertos sin uso', 'sinUso'); A.sinUso = { segs: pr.segs, vlan: v }; if (!vlans.has(v)) vlans.set(v, 'SIN_USO'); }
    }
    if (o.portSecurity) {
      const n = +o.maxMac;
      if (!Number.isInteger(n) || n < 1 || n > 132) e('maxMac', 'El máximo de equipos por puerto debe ser un número entre 1 y 132.');
      else if (n < 2 && A.acceso.some(r => r.voz)) a('maxMac', 'Con teléfono y PC en el mismo puerto, el máximo debe ser al menos 2 (se recomienda 3).');
    }
    if (o.rapid && o.familia === '2950') a('rapid', 'Spanning-tree rápido depende de la versión del 2950: si da error, quítalo.');
    return A;
  }

  /* ---------- armar los bloques ---------- */
  // Divide un bloque en partes sin cortar a la mitad un puerto o una VLAN.
  function enPartes(lineas) {
    if (lineas.length <= MAX_BLOQUE) return [lineas];
    const grupos = [];
    lineas.forEach(l => { if (!grupos.length || !/^\s/.test(l.t)) grupos.push([l]); else grupos[grupos.length - 1].push(l); });
    const partes = []; let actual = [];
    grupos.forEach(g => { if (actual.length && actual.length + g.length > MAX_BLOQUE) { partes.push(actual); actual = []; } actual = actual.concat(g); });
    if (actual.length) partes.push(actual);
    return partes;
  }
  const L = (t, m) => (m ? { t, m } : { t });             // m = cómo se ve cuando la contraseña va oculta
  const sub = t => L(' ' + t);

  function generar(o) {
    const A = analizar(o), host = A.host || 'Switch', bloques = [], secciones = [];
    const sec = (titulo, nota, lineas, extra) => { if (lineas.length) secciones.push(Object.assign({ titulo, nota, lineas }, extra)); };

    // 1. nombre y ajustes generales
    const g = [L('configure terminal')];
    if (A.host) g.push(L('hostname ' + host));
    if (o.noLookup) g.push(L('no ip domain-lookup'));
    if (o.dominio.trim()) g.push(L('ip domain-name ' + o.dominio.trim()));
    if (o.timestamps) { g.push(L('service timestamps log datetime msec')); g.push(L('service timestamps debug datetime msec')); }
    if (o.zona) g.push(L('clock timezone CST -6'));
    if (o.ntp.trim() && D.ipValida(o.ntp.trim())) g.push(L('ntp server ' + o.ntp.trim()));
    if (o.banner.trim() && !/#/.test(o.banner)) g.push(L('banner motd #' + ascii(o.banner) + '#'));
    sec('Nombre y ajustes generales', 'Se entra al modo de configuración y se le pone nombre, hora y mensajes con fecha.', g);

    // 2. contraseñas y acceso
    const c = [];
    if (o.secreto) { c.push(L('enable secret ' + o.secreto, 'enable secret ••••••••')); c.push(L('service password-encryption')); }
    if (o.usuario.trim() && o.claveUsuario) c.push(L('username ' + o.usuario.trim() + ' privilege 15 secret ' + o.claveUsuario, 'username ' + o.usuario.trim() + ' privilege 15 secret ••••••••'));
    if (o.ssh && o.dominio.trim() && A.host) {
      c.push(L('crypto key generate rsa modulus ' + (o.familia === '2950' ? 1024 : 2048)));
      c.push(L('ip ssh version 2'));
    }
    c.push(L('line console 0'));
    if (o.consolaLogin && o.usuario.trim() && o.claveUsuario) c.push(sub('login local'));
    c.push(sub('exec-timeout 15 0')); c.push(sub('logging synchronous')); c.push(sub('exit'));
    c.push(L('line vty 0 15'));
    if (o.usuario.trim() && o.claveUsuario) c.push(sub('login local'));
    c.push(sub('transport input ' + (o.ssh && o.telnet ? 'ssh telnet' : o.ssh ? 'ssh' : o.telnet ? 'telnet' : 'none')));
    c.push(sub('exec-timeout 15 0')); c.push(sub('logging synchronous')); c.push(sub('exit'));
    if (o.noHttp) c.push(L('no ip http server'));
    sec('Contraseñas y acceso', 'Contraseña de administrador, usuario, SSH y las líneas de consola y acceso remoto.' + (o.ssh ? ' Al generar las claves el switch puede tardar un momento; si ya había claves, pregunta si las reemplaza: responde yes.' : ''), c);

    // 3. VLAN
    const v = [];
    [...A.vlans.keys()].sort((x, y) => x - y).forEach(id => { v.push(L('vlan ' + id)); v.push(sub('name ' + A.vlans.get(id))); v.push(sub('exit')); });
    sec('VLANs', 'Crea cada VLAN con su nombre. Se crean antes de usarlas en los puertos.', v);

    // 4. gestión
    if (A.gest) {
      const m = [L('interface vlan ' + A.gest.vlan), sub('ip address ' + A.gest.ip + ' ' + A.gest.mascara), sub('no shutdown'), sub('exit')];
      if (A.gest.gateway) m.push(L('ip default-gateway ' + A.gest.gateway));
      sec('IP de gestión', 'La IP con la que se administrará el switch desde la red.', m);
    }

    // 5. spanning-tree
    if (o.rapid) sec('Spanning-tree rápido', 'Hace que los puertos se recuperen más rápido ante cambios.', [L('spanning-tree mode rapid-pvst')]);

    // 6. puertos tomados del Mapa de red
    const mp = [];
    (o.mapaPuertos || []).forEach(p => {
      if (!p.interfaz) { mp.push(L('! ' + (p.puerto || '?') + ': falta Fa o Gi, revisa este puerto en el Mapa de red')); return; }
      mp.push(L('interface ' + p.interfaz));
      if (p.desc) mp.push(sub('description ' + limpiaDesc(p.desc)));
      mp.push(sub('switchport mode access'), sub('switchport access vlan ' + p.vlan));
      if (p.voz) mp.push(sub('switchport voice vlan ' + p.voz));
      if (o.portfast) mp.push(sub('spanning-tree portfast'));
      if (o.bpduguard) mp.push(sub('spanning-tree bpduguard enable'));
      if (o.portSecurity) portSec(mp, o);
      mp.push(sub('exit'));
    });
    sec('Puertos del Mapa de red', 'Cada puerto con su VLAN y la descripción de quién lo usa, según lo anotado en el Mapa de red.', mp);

    // 7. puertos de acceso (a mano)
    const pa = [];
    A.acceso.forEach(r => {
      pa.push(L(interfazDe(r.segs)));
      if (r.desc) pa.push(sub('description ' + r.desc));
      pa.push(sub('switchport mode access'), sub('switchport access vlan ' + r.vlan));
      if (r.voz) pa.push(sub('switchport voice vlan ' + r.voz));
      if (o.portfast) pa.push(sub('spanning-tree portfast'));
      if (o.bpduguard) pa.push(sub('spanning-tree bpduguard enable'));
      if (o.portSecurity) portSec(pa, o);
      pa.push(sub('exit'));
    });
    sec('Puertos de acceso', 'Los puertos donde se conectan PCs, teléfonos e impresoras.', pa);

    // 8. troncales
    const tr = [];
    A.trunks.forEach(r => {
      tr.push(L(interfazDe(r.segs)));
      if (r.desc) tr.push(sub('description ' + r.desc));
      tr.push(sub('switchport mode trunk'));
      if (r.permitidas) tr.push(sub('switchport trunk allowed vlan ' + r.permitidas));
      if (r.nativa) tr.push(sub('switchport trunk native vlan ' + r.nativa));
      tr.push(sub('switchport nonegotiate'), sub('exit'));
    });
    sec('Troncales', 'Los puertos que unen este switch con otro. En los 2950 y 2960 no se pone «encapsulation»: solo existe 802.1Q.', tr);

    // 9. sin uso
    if (A.sinUso) sec('Puertos sin uso', 'Apagados y en una VLAN que nadie usa.', [L(interfazDe(A.sinUso.segs)), sub('description SIN USO'), sub('switchport mode access'), sub('switchport access vlan ' + A.sinUso.vlan), sub('shutdown'), sub('exit')]);

    // 10. guardar
    sec('Guardar', 'Sin guardar, todo se pierde al reiniciar. Presiona Enter si pregunta el nombre del archivo.', [L('end'), L('copy running-config startup-config')]);

    // convertir en bloques numerados (y partidos si son largos)
    secciones.forEach(s => {
      const partes = enPartes(s.lineas);
      partes.forEach((p, i) => bloques.push({ titulo: s.titulo + (partes.length > 1 ? ' (parte ' + (i + 1) + ' de ' + partes.length + ')' : ''), nota: i === 0 ? s.nota : '', lineas: p }));
    });
    bloques.forEach((b, i) => { b.n = i + 1; });

    // comprobación, aparte (no es configuración)
    const verif = ['show running-config', 'show vlan brief', 'show interfaces status', 'show ip interface brief'];
    if (A.trunks.length) verif.push('show interfaces trunk');
    if (o.ssh) verif.push('show ip ssh');
    if (A.gest && A.gest.gateway) verif.push('ping ' + A.gest.gateway);
    verif.push('show spanning-tree summary', 'show clock');
    return { bloques, avisos: A.av, verificar: verif.map(t => L(t)), host, nVlans: A.vlans.size };
  }
  function portSec(arr, o) {
    arr.push(sub('switchport port-security'), sub('switchport port-security maximum ' + (+o.maxMac || 3)), sub('switchport port-security violation restrict'), sub('switchport port-security mac-address sticky'));
  }

  /* ---------- texto para copiar ---------- */
  const textoBloque = (b, oculto) => b.lineas.map(l => (oculto && l.m) ? l.m : l.t).join('\n');
  const textoTodo = r => r.bloques.map(b => textoBloque(b)).join('\n');
  // Archivo para guardar: lleva los títulos como comentarios y NUNCA las contraseñas.
  function textoArchivo(r, o) {
    const cab = ['! Configuración generada en la Plataforma de Redes', '! Switch: ' + r.host, '! Pegar bloque por bloque en modo privilegiado (enable). Las contraseñas no se incluyen.', '!'];
    const cuerpo = [];
    r.bloques.forEach(b => { cuerpo.push('! ---- ' + b.n + '. ' + b.titulo + ' ----'); b.lineas.forEach(l => cuerpo.push(l.m ? l.m.replace(/•+/g, '<contraseña>') : l.t)); });
    return cab.concat(cuerpo, ['!', '! ---- Para comprobar después ----'], r.verificar.map(l => '! ' + l.t)).join('\n') + '\n';
  }

  /* ---------- desde el Mapa de red ---------- */
  // datos = { nombre, crt, vlans:[{numero,nombre}], puertos:[{puerto, ips:[{ip,nombre,tipo,vlan}]}] }
  function desdeMapa(datos) {
    const avisos = [], puertos = [], vlans = new Map();
    const esTel = x => x.tipo === 'Teléfono IP' || /tel[eé]fono/i.test(x.nombre || '');
    (datos.vlans || []).forEach(v => { const n = +v.numero; if (idVlanValido(n)) vlans.set(n, nombreVlan(v.nombre) || 'VLAN' + n); });
    const ordenados = (datos.puertos || []).slice().sort((a, b) => D.natural(a.puerto, b.puerto));
    ordenados.forEach(p => {
      const interfaz = interfazDePuerto(p.puerto);
      const ips = p.ips.filter(x => idVlanValido(+x.vlan));
      if (!ips.length) return;
      let acceso = ips[0], voz = 0;
      if (ips.length > 1) {
        const tel = ips.find(esTel), datosIp = ips.find(x => !esTel(x));
        if (tel && datosIp && +tel.vlan !== +datosIp.vlan) { acceso = datosIp; voz = +tel.vlan; }
        else if (new Set(ips.map(x => +x.vlan)).size > 1) avisos.push('El puerto ' + p.puerto + ' tiene ' + ips.length + ' IPs en VLAN distintas y ninguna es un teléfono: se usó la primera (' + acceso.ip + '). Revísalo.');
      }
      const desc = ips.map(x => x.ip + (x.nombre ? ' ' + x.nombre : '')).join(' / ');
      if (!interfaz) avisos.push('El puerto «' + p.puerto + '» no dice si es Fa o Gi: se dejó marcado para revisar.');
      puertos.push({ puerto: p.puerto, interfaz, desc: limpiaDesc(desc), vlan: +acceso.vlan, voz });
    });
    const sinVlan = (datos.puertos || []).reduce((n, p) => n + p.ips.filter(x => !idVlanValido(+x.vlan)).length, 0);
    if (sinVlan) avisos.push(sinVlan + ' IP(s) no tienen una VLAN válida y no se incluyeron.');
    const hostname = nombreHost(datos.nombre + (datos.crt ? '-' + datos.crt : ''));
    return { hostname, vlans: [...vlans].map(([id, nombre]) => ({ id, nombre })), puertos, avisos, total: puertos.length };
  }

  /* ---------- comandos de un puerto (ventana de cada IP) ---------- */
  // info = { puerto:'Fa0/9', vlan:117, voz?:118, desc? }
  function comandosPuerto(info) {
    const i = interfazDePuerto(info.puerto);
    if (!i) return null;
    const cfg = [L('configure terminal'), L('interface ' + i)];
    if (info.desc) cfg.push(sub('description ' + limpiaDesc(info.desc)));
    cfg.push(sub('switchport mode access'));
    if (idVlanValido(+info.vlan)) cfg.push(sub('switchport access vlan ' + info.vlan));
    if (info.voz && idVlanValido(+info.voz)) cfg.push(sub('switchport voice vlan ' + info.voz));
    cfg.push(sub('spanning-tree portfast'), L('end'));
    return {
      interfaz: i,
      configurar: cfg,
      apagar: [L('configure terminal'), L('interface ' + i), sub('shutdown'), L('end')],
      encender: [L('configure terminal'), L('interface ' + i), sub('no shutdown'), L('end')],
      revisar: [L('show interfaces ' + i + ' status'), L('show mac address-table interface ' + i), L('show interfaces ' + i), L('show running-config interface ' + i), L('show cdp neighbors'), L('show logging | include ' + i)]
    };
  }

  const api = { estadoInicial, filaAcceso, filaTroncal, analizar, generar, textoBloque, textoTodo, textoArchivo, desdeMapa, comandosPuerto,
    parsearRango, parsearVlans, parsearListaVlan, prefijoDe, mascaraDe, nombreHost, nombreVlan, interfazDePuerto, idVlanValido, MAX_BLOQUE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ComandosGen = api;
})(typeof window !== 'undefined' ? window : globalThis);
