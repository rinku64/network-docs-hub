# Instalar la plataforma en el servidor Xubuntu

Paso a paso, con comandos para copiar y pegar. Está escrita para el servidor del área (Xubuntu 24.04). Los textos entre `<…>` los cambias por tus datos.

> **Importante:** estos pasos usan el archivo de servicio y la configuración que ya trae el proyecto y que están probados en la PC de desarrollo. **No se han probado todavía en el servidor Xubuntu**: haz cada paso y comprueba su resultado antes de pasar al siguiente. Ante cualquier duda, no sigas y revisa la sección «Si algo sale mal».

## 0. Qué vas a lograr

- La plataforma arranca sola al encender el servidor y se reinicia si falla.
- Solo contesta a las redes que tú indiques (escritorios por cable y WiFi OFICINA), cifrada con HTTPS.
- No toca ninguno de los otros servicios ni datos que ya tiene el servidor.
- Se respalda sola cada día y tú copias esos respaldos a otro equipo.

## 1. Datos que necesitas antes de empezar

| Dato | Cómo conseguirlo | Ejemplo |
|---|---|---|
| IP fija del servidor | `ip -4 addr` en el servidor | `10.20.100.5` |
| Red de los escritorios (cable) | `ip -4 addr` en un escritorio | `10.20.100.0/24` |
| Red de la WiFi OFICINA | `ip -4 addr` (Linux) o `ipconfig` (Windows) en una laptop conectada a OFICINA | `10.20.200.0/24` |
| ¿Puede OFICINA llegar al servidor? | Desde una laptop en OFICINA: `ping <IP-del-servidor>` | responde |

Si el `ping` desde OFICINA no responde, pídele a quien administra la red que permita **solo el puerto 8443** desde OFICINA hacia el servidor. Sin eso, las laptops no podrán entrar desde la WiFi, y no tiene arreglo desde la plataforma.

> Como las laptops de OFICINA reciben IP por DHCP, **no se limita por IP de laptop**, sino por el rango completo de OFICINA. Quien se conecte a OFICINA podrá *llegar* a la pantalla de entrada, pero solo entra con usuario, contraseña y (recomendado) dos pasos.

## 2. Comprobar Python (viene instalado)

```bash
python3 --version
```
Debe decir 3.10 o más (Xubuntu 24.04 trae 3.12). **No hay que instalar nada más**: la plataforma solo usa lo que trae Python.

## 3. Copiar el proyecto al servidor

En tu PC de desarrollo, **detén la plataforma** (Ctrl+C) y copia la carpeta completa. Con una memoria USB, o por red:

```bash
# desde tu PC (cambia el usuario y la IP del servidor)
scp -r network-docs-hub <usuario>@<IP-del-servidor>:/tmp/network-docs-hub
```

En el servidor:

```bash
sudo mkdir -p /opt/mapa-de-red
sudo cp -a /tmp/network-docs-hub/. /opt/mapa-de-red/
ls /opt/mapa-de-red            # debe verse servidor.py, mapa_red, web, datos, docs…
```

**¿Y los datos?** La carpeta `datos/` lleva tu base real (sedes, IPs, cuentas). Si la copiaste con el proyecto, el servidor arranca con todo lo que ya tienes. Si quieres empezar limpio, borra `/opt/mapa-de-red/datos` antes del paso 5 y la plataforma pedirá crear el desarrollador.

## 4. Usuario sin privilegios

La plataforma no debe correr como administrador del servidor.

```bash
sudo useradd --system --home /opt/mapa-de-red --shell /usr/sbin/nologin mapa-de-red
sudo chown -R mapa-de-red: /opt/mapa-de-red
sudo chmod 700 /opt/mapa-de-red/datos
```

## 5. Configuración

Crea `/opt/mapa-de-red/datos/config.json` (ejemplo en `despliegue/config.ejemplo.json`):

```bash
sudo -u mapa-de-red tee /opt/mapa-de-red/datos/config.json >/dev/null <<'EOF'
{
  "lan": true,
  "https": true,
  "puerto": 8443,
  "permitir": ["<red-de-escritorios>/24", "<red-de-OFICINA>/24"],
  "nombre": ["<IP-del-servidor>", "mapa.local"]
}
EOF
```

- `permitir`: solo esas redes llegan a la plataforma (las demás ni reciben respuesta, y queda anotado en la bitácora).
- `nombre`: las direcciones con las que se abrirá la página. Van dentro del certificado; si falta alguna, el navegador dará error al usarla.

## 6. Cortafuegos (sin romper lo que ya tienes)

Primero mira cómo está:

```bash
sudo ufw status verbose
```

- **Si dice `inactive`** y el servidor ya se protege por otro medio (por ejemplo, el cortafuegos de la red o reglas propias), **no lo actives sin revisar**: podrías cortar tus otros servicios. Consulta antes.
- **Si ya está activo** (o decides usarlo), abre el puerto solo para esas redes, una regla por red:

```bash
sudo ufw allow from <red-de-escritorios>/24 to any port 8443 proto tcp comment 'Plataforma de Redes'
sudo ufw allow from <red-de-OFICINA>/24 to any port 8443 proto tcp comment 'Plataforma de Redes WiFi'
sudo ufw status numbered
```

Esto **no cambia** las reglas de tus otros servicios: solo agrega estas dos.

## 7. Instalar el servicio

```bash
sudo cp /opt/mapa-de-red/despliegue/mapa-de-red.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mapa-de-red
systemctl status mapa-de-red --no-pager
journalctl -u mapa-de-red -n 30 --no-pager
```

Debe decir `active (running)`. En el registro verás la dirección `https://<IP>:8443` y, la primera vez, la **ruta del certificado `ca.crt` y su huella SHA-256**. Anota la huella.

Si algo falla: `journalctl -u mapa-de-red -f` muestra el motivo en palabras.

## 8. Primer acceso (solo si empezaste con datos limpios)

Abre `https://localhost:8443` **desde el propio servidor** (es el único lugar donde deja crear la primera cuenta) y crea tu cuenta de desarrollador. Después activa los **dos pasos** en Ajustes.

## 9. Instalar el certificado en cada equipo (una vez)

Cada escritorio y cada laptop necesita `ca.crt`, si no el navegador muestra una advertencia roja **y el modo campo no funciona** (el navegador no deja guardar la copia sin conexión sin un certificado de confianza).

El archivo está en `/opt/mapa-de-red/datos/certificado/ca.crt`. Cópialo con USB o carpeta compartida, **comprueba la huella** (`sha256sum ca.crt` o `certutil -hashfile ca.crt SHA256` en Windows; debe ser igual a la del paso 7) e instálalo siguiendo la *Guía del administrador*, sección 5 (Windows, Firefox, Chrome y Linux).

Luego, en cada equipo, entra a `https://<IP-del-servidor>:8443`, **sin advertencias**.

## 10. Respaldos

La plataforma hace sola una copia diaria (se guardan 30) en `/opt/mapa-de-red/datos/respaldos/`. Eso no te protege si se daña el disco del servidor, así que **cópialos a otro equipo**:

```bash
# de prueba, a mano (cambia el destino)
sudo rsync -a /opt/mapa-de-red/datos/respaldos/ <usuario>@<otro-equipo>:/respaldos/plataforma-redes/respaldos/
sudo rsync -a /opt/mapa-de-red/datos/documentos/ <usuario>@<otro-equipo>:/respaldos/plataforma-redes/documentos/
```

(La segunda línea aplica cuando exista la página de Documentos: esa carpeta **no** entra en la copia diaria, hay que copiarla aparte.) Cuando funcione a mano, se programa con `sudo crontab -e`, por ejemplo cada noche a las 2:
`0 2 * * * rsync -a /opt/mapa-de-red/datos/respaldos/ <usuario>@<otro-equipo>:/respaldos/plataforma-redes/respaldos/`

Guarda aparte, en un lugar seguro, `datos/certificado/ca.key`: si se pierde hay que reinstalar el certificado en todos los equipos.

**Prueba una restauración** al menos una vez (ver *Guía del administrador*, sección 8).

## 11. Actualizar la plataforma más adelante

```bash
sudo systemctl stop mapa-de-red
# copia los archivos nuevos encima, SIN tocar la carpeta datos/
sudo cp -a /tmp/network-docs-hub-nuevo/. /opt/mapa-de-red/   # (cuida que no incluya su propia carpeta datos/)
sudo chown -R mapa-de-red: /opt/mapa-de-red
sudo systemctl start mapa-de-red
```

Las laptops se actualizan solas la próxima vez que abran la plataforma conectadas.

## 12. Lista de comprobación

- [ ] `systemctl status mapa-de-red` dice `active (running)` y sobrevive a un reinicio del servidor.
- [ ] Desde un escritorio entras con `https://<IP>:8443` sin advertencias.
- [ ] Desde una laptop en OFICINA entras igual.
- [ ] Desde un equipo que **no** está en las redes permitidas no hay respuesta (y aparece «PC no permitida» en la bitácora).
- [ ] Tu cuenta de desarrollador tiene los dos pasos activados.
- [ ] Una laptop se preparó para campo (Ajustes), se desconectó de la red y trabajó sin conexión (ver `docs/MODO_CAMPO.md`).
- [ ] El respaldo se copió a otro equipo y se probó restaurarlo.
- [ ] Los otros servicios del servidor siguen funcionando igual.

## Si algo sale mal

| Síntoma | Causa probable |
|---|---|
| `systemctl status` dice `failed` | Mira `journalctl -u mapa-de-red -n 50`. Lo más común: el puerto ocupado o permisos de `datos/` (repite el paso 4). |
| Desde otra PC «no se puede conectar» | Falta la regla del cortafuegos (paso 6), la red no está en `permitir`, o la red no deja pasar el puerto 8443. |
| Advertencia roja en el navegador | Falta instalar `ca.crt` en ese equipo, o entraste con una dirección que no está en `nombre`. |
| Error 421 «Dirección no reconocida» | Entraste con un nombre o IP que no está en `nombre` (paso 5). Agrégala y reinicia: `sudo systemctl restart mapa-de-red`. |
| Una laptop de OFICINA no llega | La WiFi no tiene ruta hacia el servidor, o el rango de OFICINA cambió. Compara su IP actual con `permitir`. |

Para quitar la plataforma sin tocar nada más: `sudo systemctl disable --now mapa-de-red` y borrar `/etc/systemd/system/mapa-de-red.service`. Tus datos quedan en `/opt/mapa-de-red/datos`.
