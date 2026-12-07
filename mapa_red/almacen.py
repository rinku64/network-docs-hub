"""Base de datos SQLite: esquema, migraciones y respaldos."""
import json
import os
import shutil
import sqlite3
import threading
import time
from datetime import datetime

from . import comun
from .comun import log

LOCK = threading.RLock()
DB = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS usuarios(
  id INTEGER PRIMARY KEY, usuario TEXT UNIQUE COLLATE NOCASE NOT NULL, nombre TEXT NOT NULL,
  rol TEXT NOT NULL, sal BLOB NOT NULL, clave BLOB NOT NULL, debe_cambiar INTEGER NOT NULL DEFAULT 1,
  activo INTEGER NOT NULL DEFAULT 1, creado TEXT, ultimo_ingreso TEXT,
  totp_secreto TEXT, totp_activo INTEGER NOT NULL DEFAULT 0, totp_ultimo INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sesiones(hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira REAL NOT NULL, creada REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS registros(
  col TEXT NOT NULL, id TEXT NOT NULL, datos TEXT NOT NULL, rev INTEGER NOT NULL, borrado INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(col, id));
CREATE INDEX IF NOT EXISTS registros_rev ON registros(rev);
CREATE TABLE IF NOT EXISTS historial(
  id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT NOT NULL, usuario_id INTEGER, por TEXT, accion TEXT, ip TEXT, detalle TEXT, sede TEXT);
CREATE INDEX IF NOT EXISTS historial_t ON historial(t);
CREATE TABLE IF NOT EXISTS eventos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT NOT NULL, actor TEXT, accion TEXT NOT NULL, objetivo TEXT, detalle TEXT, desde TEXT);
CREATE TABLE IF NOT EXISTS meta(clave TEXT PRIMARY KEY, valor TEXT);
"""


def _asegurar_columna(tabla, nombre, definicion):
    if nombre not in [c['name'] for c in DB.execute('PRAGMA table_info(%s)' % tabla)]:
        DB.execute('ALTER TABLE %s ADD COLUMN %s %s' % (tabla, nombre, definicion))


def abrir():
    """Abre (y crea o actualiza, si hace falta) la base de datos."""
    global DB
    comun.preparar_carpeta_datos()
    ruta = comun.DATOS / 'red.db'
    DB = sqlite3.connect(ruta, check_same_thread=False, isolation_level=None, timeout=10)
    DB.row_factory = sqlite3.Row
    DB.execute('PRAGMA busy_timeout=10000')
    DB.executescript(SCHEMA)
    try:
        os.chmod(ruta, 0o600)
    except OSError:
        pass
    DB.execute("INSERT OR IGNORE INTO meta(clave, valor) VALUES('rev', '0')")
    # Migraciones de bases creadas con versiones anteriores.
    _asegurar_columna('historial', 'sede', 'TEXT')
    _asegurar_columna('sesiones', 'creada', 'REAL NOT NULL DEFAULT 0')
    _asegurar_columna('usuarios', 'totp_secreto', 'TEXT')
    _asegurar_columna('usuarios', 'totp_activo', 'INTEGER NOT NULL DEFAULT 0')
    _asegurar_columna('usuarios', 'totp_ultimo', 'INTEGER NOT NULL DEFAULT 0')
    _asegurar_columna('usuarios', 'crea_usuarios', 'INTEGER NOT NULL DEFAULT 0')   # el jefe puede crear usuarios normales si el desarrollador se lo activa
    migrar_ids_ips()
    estado = DB.execute('PRAGMA quick_check').fetchone()[0]
    if estado != 'ok':
        log.error('La base de datos reporta problemas (%s). Detén el servidor y restaura el último respaldo de datos/respaldos/ (ver la guía del administrador).', estado)
    return DB


def migrar_ids_ips():
    """Versiones anteriores identificaban cada IP solo por su dirección; ahora es sede|dirección."""
    with LOCK:
        filas = DB.execute("SELECT id, datos FROM registros WHERE col='ips' AND borrado=0 AND instr(id, '|')=0").fetchall()
        if not filas:
            return
        DB.execute('BEGIN IMMEDIATE')
        try:
            rev = int(DB.execute("SELECT valor FROM meta WHERE clave='rev'").fetchone()[0])
            for f in filas:
                d = json.loads(f['datos'])
                nuevo = '%s|%s' % (d.get('sedeId', ''), f['id'])
                d['id'] = nuevo
                rev += 1
                DB.execute("UPDATE registros SET borrado=1, rev=? WHERE col='ips' AND id=?", (rev, f['id']))
                rev += 1
                DB.execute("INSERT OR REPLACE INTO registros(col, id, datos, rev, borrado) VALUES('ips', ?, ?, ?, 0)",
                           (nuevo, json.dumps(d, ensure_ascii=False), rev))
            DB.execute("UPDATE meta SET valor=? WHERE clave='rev'", (str(rev),))
            DB.execute('COMMIT')
        except BaseException:
            DB.execute('ROLLBACK')
            raise
        log.info('Migradas %d direcciones IP al formato nuevo (sede + IP).', len(filas))


def numero_usuarios():
    with LOCK:
        return DB.execute('SELECT COUNT(*) FROM usuarios').fetchone()[0]


def respaldo_diario(forzar=False):
    """Copia consistente de la base en datos/respaldos/ (una por día; se guardan las últimas 30)."""
    carpeta = comun.DATOS / 'respaldos'
    carpeta.mkdir(exist_ok=True)
    try:
        os.chmod(carpeta, 0o700)
    except OSError:
        pass
    destino = carpeta / ('red-' + datetime.now().strftime('%Y-%m-%d') + '.db')
    if destino.exists() and not forzar:
        return None
    with LOCK:
        copia = sqlite3.connect(destino)
        DB.backup(copia)
        estado = copia.execute('PRAGMA quick_check').fetchone()[0]
        copia.close()
    if estado != 'ok':
        log.error('El respaldo %s no pasó la comprobación de integridad (%s).', destino.name, estado)
    try:
        os.chmod(destino, 0o600)
    except OSError:
        pass
    for viejo in sorted(carpeta.glob('red-*.db'))[:-30]:
        viejo.unlink()
    return destino


def ultimo_respaldo():
    """Fecha (epoch) del respaldo diario más reciente, o None si aún no hay ninguno."""
    copias = list((comun.DATOS / 'respaldos').glob('red-*.db'))
    return max(c.stat().st_mtime for c in copias) if copias else None


def respaldo_documentos():
    """Copia en datos/respaldos/documentos/ los archivos de la página Documentos que aún no estén ahí. Cada versión de un documento es un
    archivo que nunca se cambia (reemplazar crea otro y la papelera no borra nada), así que basta con copiar los nuevos. Nunca se borra
    nada del respaldo. La base (red.db) guarda qué es cada archivo, y ya se respalda en respaldo_diario."""
    origen = comun.DATOS / 'documentos'
    if not origen.is_dir():
        return 0
    copiados = 0
    for archivo in origen.glob('*/*.bin'):                  # los «.tmp» de una subida a medias no se copian
        destino = comun.DATOS / 'respaldos' / 'documentos' / archivo.parent.name / archivo.name
        if destino.exists() and destino.stat().st_size == archivo.stat().st_size:
            continue
        destino.parent.mkdir(parents=True, exist_ok=True)
        for c in (destino.parent.parent, destino.parent):
            try:
                os.chmod(c, 0o700)
            except OSError:
                pass
        tmp = destino.with_name(destino.name + '.tmp')
        shutil.copyfile(archivo, tmp)
        os.chmod(tmp, 0o600)
        os.replace(tmp, destino)
        copiados += 1
    return copiados


def hilo_respaldos():
    while True:
        try:
            respaldo_diario()
        except Exception:  # el respaldo nunca debe tumbar el servidor; «Usuarios y seguridad» avisa si se atrasa
            log.exception('No se pudo hacer el respaldo diario')
        try:
            respaldo_documentos()
        except Exception:
            log.exception('No se pudo respaldar la carpeta de documentos')
        time.sleep(3600)
