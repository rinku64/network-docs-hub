/* subredes.js — calculadora de subredes de la plataforma.
   Escribe una red (10.20.17.0/24, 10.20.17.25/26 o «10.20.17.25 255.255.255.0») y muestra su rango, máscara y cuántos equipos caben.
   Si la red coincide con alguna VLAN del Mapa de red, la enlaza. */
(function () {
  'use strict';
  const Plat = window.Plataforma;
  const { esc, num } = Plat;
  let entrada = '10.20.17.0/24', dividir = '';

  /* ---------- cálculo (enteros de 32 bits sin signo) ---------- */
  const aNum = ip => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
  const aIp = n => [24, 16, 8, 0].map(d => Math.floor(n / 2 ** d) % 256).join('.');
  const ipValida = ip => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(ip) && ip.split('.').every(o => +o <= 255 && String(+o) === o);
  function prefijoDeMascara(m) {
    if (!ipValida(m)) return null;
    const b = aNum(m).toString(2).padStart(32, '0');
    return /^1*0*$/.test(b) ? b.indexOf('0') < 0 ? 32 : b.indexOf('0') : null;
  }
  function leer(texto) {
    const t = String(texto || '').trim().replace(/\s+/g, ' ');
    let m = t.match(/^(\d+\.\d+\.\d+\.\d+)\s*\/\s*(\d{1,2})$/), ip, pref;
    if (m) { ip = m[1]; pref = +m[2]; }
    else if ((m = t.match(/^(\d+\.\d+\.\d+\.\d+)[ ,]+(\d+\.\d+\.\d+\.\d+)$/))) { ip = m[1]; pref = prefijoDeMascara(m[2]); if (pref == null) return { error: 'La máscara ' + m[2] + ' no es válida: debe tener todos los 1 seguidos (como 255.255.255.0).' }; }
    else if ((m = t.match(/^(\d+\.\d+\.\d+\.\d+)$/))) { ip = m[1]; pref = 24; }
    else return { error: 'Escribe una red como 10.20.17.0/24, o una IP y su máscara: 10.20.17.25 255.255.255.0' };
    if (!ipValida(ip)) return { error: ip + ' no es una dirección IP válida (cada número va de 0 a 255).' };
    if (pref < 0 || pref > 32) return { error: 'El prefijo va de /0 a /32.' };
    return calcular(ip, pref);
  }
  function calcular(ip, pref) {
    const total = 2 ** (32 - pref), n = aNum(ip), red = Math.floor(n / total) * total, difusion = red + total - 1;
    const mascara = pref ? 2 ** 32 - total : 0;
    const usables = pref >= 31 ? total : total - 2;
    return { ip, pref, red, difusion, mascara, total, usables, primero: pref >= 31 ? red : red + 1, ultimo: pref >= 31 ? difusion : difusion - 1, esRed: n === red };
  }
  function tipo(n) {
    const a = Math.floor(n / 2 ** 24), b = Math.floor(n / 2 ** 16) % 256;
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'Privada (uso interno)';
    if (a === 127) return 'Loopback (el propio equipo)';
    if (a === 169 && b === 254) return 'Enlace local (sin DHCP)';
    if (a >= 224 && a <= 239) return 'Multicast';
    if (a === 100 && b >= 64 && b <= 127) return 'Compartida (CGNAT)';
    return 'Pública';
  }

  /* ---------- pantalla ---------- */
  function bits(r) {
    const b = Math.floor(aNum(r.ip)).toString(2).padStart(32, '0');
    let h = '';
    for (let i = 0; i < 32; i++) {
      if (i && i % 8 === 0) h += '<span class="p">.</span>';
      h += `<span class="${i < r.pref ? 'r' : 'h'}">${b[i]}</span>`;
    }
    return h;
  }
  function vlansCoinciden(r) {
    const mapa = Plat.modulos.mapa;
    if (!mapa) return [];
    return mapa.vlans().filter(v => {
      const m = String(v.subred || '').match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/); if (!m) return false;
      const o = calcular(m[1], +m[2]);
      return o.red <= r.difusion && r.red <= o.difusion;          // las dos redes se tocan
    });
  }
  function resultado() {
    const r = leer(entrada);
    if (r.error) return `<p class="falta" style="font-size:13px;margin-top:14px">${esc(r.error)}</p>`;
    const met = [['Dirección de red', aIp(r.red) + '/' + r.pref], ['Máscara', aIp(r.mascara)], ['Primera IP para equipos', aIp(r.primero)], ['Última IP para equipos', aIp(r.ultimo)],
      ['Difusión (broadcast)', aIp(r.difusion)], ['Comodín (wildcard)', aIp(2 ** 32 - 1 - r.mascara)], ['Equipos que caben', num(r.usables)], ['Tipo de red', tipo(r.red)]];
    const vl = vlansCoinciden(r);
    const frase = r.pref >= 31 ? `Una red /${r.pref} es especial: ${r.pref === 32 ? 'representa un solo equipo' : 'sirve para enlazar dos equipos punto a punto'}.`
      : `En esta red caben <b>${num(r.usables)} equipos</b>: de <span class="mono">${aIp(r.primero)}</span> a <span class="mono">${aIp(r.ultimo)}</span>. La primera dirección (<span class="mono">${aIp(r.red)}</span>) nombra a la red y la última (<span class="mono">${aIp(r.difusion)}</span>) es para hablarle a todos a la vez; ninguna de las dos se le da a un equipo.`;
    const opcionesDiv = []; for (let p = r.pref + 1; p <= Math.min(30, r.pref + 8); p++) opcionesDiv.push(p);
    let tablaDiv = '';
    if (dividir && +dividir > r.pref) {
      const p = +dividir, cuantas = 2 ** (p - r.pref), tam = 2 ** (32 - p), max = Math.min(cuantas, 64);
      const filas = []; for (let i = 0; i < max; i++) { const o = calcular(aIp(r.red + i * tam), p); filas.push(`<tr><td class="mono">${aIp(o.red)}/${p}</td><td class="mono">${aIp(o.primero)} – ${aIp(o.ultimo)}</td><td class="mono">${aIp(o.difusion)}</td><td class="num">${num(o.usables)}</td></tr>`); }
      tablaDiv = `<p class="suave" style="margin:12px 0 8px">${num(cuantas)} subredes /${p} de ${num(tam - (p >= 31 ? 0 : 2))} equipos cada una${cuantas > max ? ' (se muestran las primeras ' + max + ')' : ''}.</p>
        <div class="tabla-caja"><table><thead><tr><th>Subred</th><th>Rango para equipos</th><th>Difusión</th><th class="num">Equipos</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>`;
    }
    return `<div class="resultado">${met.map(([t, v]) => `<div class="metrica"><span>${t}</span><b>${esc(v)}</b></div>`).join('')}</div>
      <div class="bits" aria-label="La IP en binario">${bits(r)}</div>
      <div class="leyenda-bits"><i class="r" style="color:var(--acento-texto)">${r.pref} bits de red</i> · <i>${32 - r.pref} bits para equipos</i> — cada bit de equipo que sumas duplica cuántos caben.</div>
      <p style="margin:16px 0 0">${frase}</p>
      <h2>En el Mapa de red</h2>
      ${vl.length ? `<div class="tabla-caja"><table><thead><tr><th>Sede</th><th>VLAN</th><th>Área</th><th>Red</th><th class="num">IPs anotadas</th></tr></thead><tbody>${vl.map(v =>
        `<tr class="fila" data-a="ir-hash" data-hash="#/mapa/vlan/${esc(v.id)}"><td>${esc(v.sede)}</td><td>VLAN ${esc(v.numero)}</td><td>${esc(v.nombre)}</td><td class="mono">${esc(v.subred)}</td><td class="num">${num(v.ips)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="suave">Ninguna VLAN del Mapa de red usa esta red. Si vas a crear una VLAN nueva, esta red está libre en el mapa.</p>'}
      ${r.pref < 30 ? `<h2>Dividir en subredes</h2><div class="herr" style="margin-top:0"><select id="calc-dividir" aria-label="Dividir en subredes de"><option value="">Elige el tamaño…</option>${opcionesDiv.map(p => `<option value="${p}"${String(p) === dividir ? ' selected' : ''}>/${p} · ${num(2 ** (p - r.pref))} subredes de ${num(2 ** (32 - p) - (p >= 31 ? 0 : 2))} equipos</option>`).join('')}</select></div>${tablaDiv}` : ''}`;
  }
  function vista() {
    return `<h1>Calculadora de subredes</h1><p class="sub">Escribe una red y te dice su rango, su máscara y cuántos equipos caben. Sin fórmulas de memoria.</p>
      <section class="tarj destacada">
        <div class="calc-entrada"><label>Red o IP con su máscara<input id="calc-red" value="${esc(entrada)}" placeholder="10.20.17.0/24" autocomplete="off" spellcheck="false" inputmode="decimal"></label></div>
        <div class="chips" style="margin-top:12px" aria-label="Cambiar el prefijo">${[16, 22, 23, 24, 25, 26, 27, 28, 29, 30].map(p => `<button class="chip" data-a="calc-prefijo" data-p="${p}">/${p}</button>`).join('')}</div>
        <div id="calc-resultado">${resultado()}</div>
      </section>`;
  }
  function repintar() { const c = document.querySelector('#calc-resultado'); if (c) c.innerHTML = resultado(); }
  function marcarChip() {
    const r = leer(entrada);
    document.querySelectorAll('[data-a="calc-prefijo"]').forEach(b => b.setAttribute('aria-pressed', String(!r.error && +b.dataset.p === r.pref)));
  }

  document.addEventListener('input', e => { if (e.target.id === 'calc-red') { entrada = e.target.value; dividir = ''; repintar(); marcarChip(); } });
  document.addEventListener('change', e => { if (e.target.id === 'calc-dividir') { dividir = e.target.value; repintar(); } });
  Object.assign(Plat.acciones, {
    'calc-prefijo': el => {
      const ip = (entrada.match(/\d+\.\d+\.\d+\.\d+/) || ['10.20.17.0'])[0];
      entrada = ip + '/' + el.dataset.p; dividir = '';
      const i = document.querySelector('#calc-red'); if (i) i.value = entrada;
      repintar(); marcarChip();
    },
    'ir-hash': el => { location.hash = el.dataset.hash; }
  });

  window.Subredes = { vista, alMostrar: marcarChip, leer, calcular, aIp };
})();
