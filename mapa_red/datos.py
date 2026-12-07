"""Lectura y escritura de los datos de red (sedes, VLANs, switches, IPs) y del historial."""
import json
import re
from datetime import datetime, timedelta, timezone

from . import almacen
from .comun import COLECCIONES, ESTADOS, MAX_REGISTRO, Fallo, ahora


def _limpiar_registro(col, id_, data):
    if not isinstance(id_, str) or not id_ or len(id_) > 200:
        raise Fallo(400, 'Identificador inválido.')
    if not isinstance(data, dict):
        raise Fallo(400, 'Registro inválido.')
    data = {k: v for k, v in data.items() if k != '_rev'}
    texto = json.dumps(data, ensure_ascii=False)
    if len(texto) > MAX_REGISTRO:
        raise Fallo(400, 'Un registro es demasiado grande.')
    if data.get('id') != id_:
        raise Fallo(400, 'El registro no coincide con su identificador.')
    if col == 'ips':
        ip = str(data.get('ip', ''))
        if not re.fullmatch(r'(\d{1,3}\.){3}\d{1,3}', ip) or any(int(o) > 255 for o in ip.split('.')):
            raise Fallo(400, 'Dirección IP inválida: ' + ip[:40])
        if id_ != '%s|%s' % (data.get('sedeId', ''), ip):
            raise Fallo(400, 'El identificador de la IP no coincide con su sede.')
        if data.get('estado') not in ESTADOS:
            raise Fallo(400, 'Estado inválido en ' + ip)
    return texto


def aplicar_cambios(u, cuerpo):
    """Guarda los cambios enviados por la página. Si otra persona modificó antes el mismo registro, lo devuelve como conflicto."""
    if u['rol'] not in ('admin', 'tecnico'):
        raise Fallo(403, 'Tu cuenta es de solo lectura.')
    ups, dels, hist = cuerpo.get('upserts') or [], cuerpo.get('deletes') or [], cuerpo.get('historial') or []
    if not (isinstance(ups, list) and isinstance(dels, list) and isinstance(hist, list)):
        raise Fallo(400, 'Formato inválido.')
    if len(ups) > 5000 or len(dels) > 5000 or len(hist) > 1000:
        raise Fallo(413, 'Demasiados cambios en una sola vez.')
    forzar = bool(cuerpo.get('force'))
    conflictos, aceptados = [], 0
    db = almacen.DB
    with almacen.LOCK:
        db.execute('BEGIN IMMEDIATE')
        try:
            rev = int(db.execute("SELECT valor FROM meta WHERE clave='rev'").fetchone()[0])
            for it in ups:
                col, id_, data = it.get('col'), it.get('id'), it.get('data')
                if col not in COLECCIONES:
                    raise Fallo(400, 'Colección inválida.')
                texto = _limpiar_registro(col, id_, data)
                base = int(it.get('base') or 0)
                fila = db.execute('SELECT datos, rev, borrado FROM registros WHERE col=? AND id=?', (col, id_)).fetchone()
                existe = fila is not None and not fila['borrado']
                if not forzar and ((existe and fila['rev'] != base) or (not existe and base != 0)):
                    actual = dict(json.loads(fila['datos']), _rev=fila['rev']) if existe else None
                    conflictos.append({'col': col, 'id': id_, 'actual': actual})
                    continue
                rev += 1
                db.execute('INSERT OR REPLACE INTO registros(col, id, datos, rev, borrado) VALUES(?,?,?,?,0)', (col, id_, texto, rev))
                aceptados += 1
            for it in dels:
                col, id_ = it.get('col'), it.get('id')
                if col not in COLECCIONES:
                    raise Fallo(400, 'Colección inválida.')
                if col != 'switches' and u['rol'] != 'admin':
                    raise Fallo(403, 'Solo el administrador puede eliminar sedes, VLANs o IPs.')
                rev += 1
                db.execute('UPDATE registros SET borrado=1, rev=? WHERE col=? AND id=? AND borrado=0', (rev, col, str(id_)))
            for h in hist:
                db.execute('INSERT INTO historial(t, usuario_id, por, accion, ip, detalle, sede) VALUES(?,?,?,?,?,?,?)',
                           (ahora(), u['id'], u['nombre'], str(h.get('accion', ''))[:80], str(h.get('ip', ''))[:40],
                            str(h.get('detalle', ''))[:3000], str(h.get('sede', ''))[:80]))
            db.execute("UPDATE meta SET valor=? WHERE clave='rev'", (str(rev),))
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            raise
    return {'rev': rev, 'aceptados': aceptados, 'conflictos': conflictos}


def leer_datos(desde):
    """Los cambios con revisión mayor a `desde`, ya como JSON listo para enviar (bytes).
    Cada registro se guarda como texto JSON: aquí solo se le añade su revisión, sin volver a procesarlo (es lo más pesado con muchos datos)."""
    with almacen.LOCK:
        rev = int(almacen.DB.execute("SELECT valor FROM meta WHERE clave='rev'").fetchone()[0])
        filas = almacen.DB.execute('SELECT col, id, datos, rev, borrado FROM registros WHERE rev > ?', (desde,)).fetchall()
    por_col = {c: [] for c in COLECCIONES}
    borrados = []
    for f in filas:
        if f['borrado']:
            if desde > 0:
                borrados.append({'col': f['col'], 'id': f['id']})
        else:
            por_col[f['col']].append('%s,"_rev":%d}' % (f['datos'][:-1], f['rev']))
    registros = ','.join('"%s":[%s]' % (c, ','.join(por_col[c])) for c in COLECCIONES)
    return ('{"rev":%d,"registros":{%s},"borrados":%s}' % (rev, registros, json.dumps(borrados))).encode('utf-8')


def respaldo_completo():
    with almacen.LOCK:
        filas = almacen.DB.execute('SELECT col, id, datos FROM registros WHERE borrado=0').fetchall()
        hist = almacen.DB.execute('SELECT id, t, por, accion, ip, detalle, sede FROM historial ORDER BY id').fetchall()
    out = {'v': 1, 'sedes': {}, 'vlans': {}, 'switches': {}, 'ips': {}, 'meta': {'exportado': ahora()},
           'historial': [{'id': 'h%d' % h['id'], 't': h['t'], 'por': h['por'], 'accion': h['accion'], 'ip': h['ip'],
                          'detalle': h['detalle'], 'sede': h['sede']} for h in hist]}
    for f in filas:
        out[f['col']][f['id']] = json.loads(f['datos'])
    return out


def leer_historial(q):
    try:
        limite = max(1, min(int(q.get('limite', ['300'])[0]), 1000))
    except ValueError:
        raise Fallo(400, 'Límite inválido.') from None
    cond, par = [], []
    texto = (q.get('q', [''])[0] or '').strip()
    if texto:
        like = '%' + texto.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
        cond.append("(accion LIKE ? ESCAPE '\\' OR ip LIKE ? ESCAPE '\\' OR detalle LIKE ? ESCAPE '\\' OR por LIKE ? ESCAPE '\\')")
        par += [like] * 4
    for campo in ('ip', 'sede', 'por'):
        valor = q.get(campo, [''])[0]
        if valor:
            cond.append('%s = ?' % campo)
            par.append(valor)
    donde = ('WHERE ' + ' AND '.join(cond)) if cond else ''
    hoy = datetime.now(timezone.utc)
    c7, c30 = (hoy - timedelta(days=7)).strftime('%Y-%m-%dT%H:%M:%SZ'), (hoy - timedelta(days=30)).strftime('%Y-%m-%dT%H:%M:%SZ')
    with almacen.LOCK:
        items = almacen.DB.execute('SELECT t, por, accion, ip, detalle, sede FROM historial %s ORDER BY id DESC LIMIT ?' % donde, par + [limite]).fetchall()
        resumen = almacen.DB.execute("SELECT por, COUNT(*) total, SUM(t >= ?) s7, SUM(t >= ?) s30 FROM historial WHERE accion NOT LIKE 'Importación%' GROUP BY por ORDER BY s30 DESC",
                                     (c7, c30)).fetchall()
    return {'items': [dict(i) for i in items], 'resumen': [dict(r) for r in resumen]}
