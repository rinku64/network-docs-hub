"""Modo demostración: datos INVENTADOS en una carpeta aparte, solo para enseñar la herramienta.

Nunca toca los datos reales (que están en datos/). Se enciende con:  python3 servidor.py demo
"""
import json
import random
import re
import shutil
from datetime import datetime, timedelta, timezone

from . import almacen, comun, seguridad
from .comun import ahora

MARCA = '.es-demo'
CLAVE_DEMO = 'Demo-Mapa-2026'
CUENTAS = [('admin.demo', 'Desarrollador Demo', 'admin'), ('tecnico.demo', 'Usuario Demo', 'tecnico'), ('jefe.demo', 'Jefe Demo', 'lector')]

SEDES = [('oficina-central', 'Oficina Central'), ('agencia-norte', 'Agencia Norte'), ('agencia-sur', 'Agencia Sur')]
# (número de VLAN, área, red). Los mismos números y redes se repiten entre sedes a propósito: cada sede es una red aparte.
VLANS = {'oficina-central': [(117, 'Tesorería', '10.20.17'), (118, 'Documentación', '10.20.18'), (119, 'Atención al cliente', '10.20.19'), (120, 'Administración', '10.20.20')],
         'agencia-norte': [(117, 'Caja', '10.20.17'), (118, 'Archivo', '10.20.18')],
         'agencia-sur': [(119, 'Ventas', '10.20.19')]}
# (nombre, CRT donde está instalado, tipo de puertos, cantidad, modelo, IP de gestión). Nombres y CRT en la misma forma que deja el importador.
SWITCHES = {'oficina-central': [('SW-01', 'OFC-COM1', 'Gi', 24, 'Switch 24 puertos Gigabit', '10.20.100.11'),
                                ('SW-02', 'OFC-DOC2', 'Fa', 24, 'Switch 24 puertos Fast', '10.20.100.12'),
                                ('SW-03', 'OFC-DOC2', 'Gi', 48, 'Switch 48 puertos Gigabit', '10.20.100.13')],
            'agencia-norte': [('SW-01', 'AGN-RACK', 'Fa', 24, 'Switch 24 puertos Fast', '10.2.100.11')],
            'agencia-sur': [('SW-01', 'AGS-TEC', 'Gi', 24, 'Switch 24 puertos Gigabit', '10.3.100.11')]}
NOMBRES = ['Ana', 'Luis', 'Marta', 'José', 'Elena', 'Pablo', 'Rita', 'Omar', 'Sofía', 'Daniel', 'Carla', 'Iván', 'Lucía', 'Mario', 'Nora', 'Hugo', 'Paula', 'Raúl', 'Irene', 'Félix']
APELLIDOS = ['Castro', 'Reyes', 'Soto', 'Díaz', 'Flores', 'Mejía', 'Ruiz', 'Pérez', 'Mora', 'Ramos', 'Cruz', 'Vega', 'Rivas', 'Lara', 'Pineda', 'Galo']
DISPOSITIVOS = [('Impresora', 'Impresora láser'), ('Teléfono IP', 'Teléfono IP'), ('Impresora', 'Impresora multifunción')]


def _registro(col, id_, datos, rev):
    almacen.DB.execute('INSERT OR REPLACE INTO registros(col, id, datos, rev, borrado) VALUES(?,?,?,?,0)', (col, id_, json.dumps(datos, ensure_ascii=False), rev))


def preparar():
    """Crea desde cero la carpeta de demostración con datos inventados y tres cuentas de ejemplo."""
    destino = comun.DATOS
    if destino.exists():
        contenido = {h.name for h in destino.iterdir()} - {'servidor.log'}
        if contenido and MARCA not in contenido:
            raise SystemExit('La carpeta %s no es de demostración y no se borrará. Elige otra con --datos.' % destino)
        for hijo in destino.iterdir():          # se borra todo menos el registro de mensajes, que ya está abierto
            if hijo.name != 'servidor.log':
                shutil.rmtree(hijo) if hijo.is_dir() else hijo.unlink()
    comun.preparar_carpeta_datos()
    (destino / MARCA).write_text('Datos inventados para demostración. Se pueden borrar.\n', encoding='utf-8')
    almacen.abrir()
    azar = random.Random(2026)
    db = almacen.DB
    rev = 0
    ahora_t = datetime.now(timezone.utc)

    def stamp(dias):
        return (ahora_t - timedelta(days=dias, hours=azar.randint(0, 8), minutes=azar.randint(0, 59))).strftime('%Y-%m-%dT%H:%M:%SZ')

    with almacen.LOCK:
        db.execute('BEGIN IMMEDIATE')
        for usuario, nombre, rol in CUENTAS:
            sal, h = seguridad.hash_clave(CLAVE_DEMO)
            db.execute('INSERT INTO usuarios(usuario, nombre, rol, sal, clave, debe_cambiar, creado) VALUES(?,?,?,?,?,0,?)', (usuario, nombre, rol, sal, h, ahora()))
        historial = []
        for sid, snombre in SEDES:
            rev += 1
            _registro('sedes', sid, {'id': sid, 'nombre': snombre}, rev)
            sws = []
            for nombre, ubic, tipo, cant, modelo, ipg in SWITCHES[sid]:
                wid = '%s--%s' % (sid, re.sub(r'[^a-z0-9]+', '-', ('%s %s' % (nombre, ubic)).lower()).strip('-'))   # igual que idSwitch() en db.js
                rev += 1
                _registro('switches', wid, {'id': wid, 'sedeId': sid, 'nombre': nombre, 'descripcion': '', 'ubicacion': ubic, 'tipoPuertos': tipo,
                                            'cantidad': cant, 'modelo': modelo, 'ipGestion': ipg}, rev)
                sws.append((wid, tipo))
            puerto_siguiente = {w: 1 for w, _ in sws}
            for numero, area, red in VLANS[sid]:
                vid = '%s-%d' % (sid, numero)
                rev += 1
                _registro('vlans', vid, {'id': vid, 'sedeId': sid, 'numero': str(numero), 'nombre': area, 'subred': red + '.0/24'}, rev)
                historial.append((stamp(azar.randint(20, 29)), 'Desarrollador Demo', 'VLAN creada', '', 'VLAN %d (%s.0/24)' % (numero, red), sid))
                for i in range(3, 33):
                    ip = '%s.%d' % (red, i)
                    r = azar.random()
                    base = {'id': '%s|%s' % (sid, ip), 'ip': ip, 'vlanId': vid, 'sedeId': sid, 'estado': 'sin revisar', 'tipo': 'Sin clasificar', 'nombre': '', 'inventario': '',
                            'departamento': area, 'ubicacion': snombre, 'estacion': '', 'responsable': '', 'switchId': '', 'puerto': '', 'puertoCrudo': '', 'ipAnterior': '',
                            'fecha': '', 'nota': '', 'updatedAt': stamp(azar.randint(0, 25))}
                    if r < 0.52:      # persona con PC
                        base.update(estado='en uso', tipo='PC', nombre='%s %s' % (azar.choice(NOMBRES), azar.choice(APELLIDOS)))
                    elif r < 0.68:    # equipo sin persona: número de inventario
                        base.update(estado='en uso', tipo='PC', inventario='1190-%04d' % azar.randint(1000, 9999))
                    elif r < 0.78:    # impresora o teléfono
                        tp, nom = azar.choice(DISPOSITIVOS)
                        base.update(estado='en uso', tipo=tp, nombre=nom)
                    elif r < 0.88:
                        base.update(estado='libre')
                    elif r < 0.94:
                        base.update(estado='pendiente', nombre='%s %s' % (azar.choice(NOMBRES), azar.choice(APELLIDOS)), tipo='PC', nota='Cambio de IP pendiente')
                    if base['estado'] == 'en uso' and sws:
                        wid, tipo = azar.choice(sws)
                        n = puerto_siguiente[wid]
                        puerto_siguiente[wid] = n + 1
                        base.update(switchId=wid, puerto=('Fa0/%d' % n) if tipo == 'Fa' else ('Gi1/0/%d' % n))
                    rev += 1
                    _registro('ips', base['id'], base, rev)
                    if base['estado'] == 'en uso' and azar.random() < 0.18:
                        quien = 'Usuario Demo' if azar.random() < 0.8 else 'Desarrollador Demo'
                        historial.append((stamp(azar.randint(0, 27)), quien, 'Editada', ip, 'nombre: (vacío) → %s' % (base['nombre'] or base['inventario']), sid))
        for t, por, accion, ip, detalle, sid in sorted(historial):
            db.execute('INSERT INTO historial(t, por, accion, ip, detalle, sede) VALUES(?,?,?,?,?,?)', (t, por, accion, ip, detalle, sid))
        db.execute("UPDATE meta SET valor=? WHERE clave='rev'", (str(rev),))
        db.execute('COMMIT')
    seguridad.evento('demo', 'demo-creada', '', 'datos inventados', 'local')
    return rev
