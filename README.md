# Network Docs Hub (Plataforma de Redes)

🇪🇸 [Leer en español](README.es.md)

> - **All data is example data.** The sites, people, networks and IP addresses in this repository and in the screenshots are made up. None of them are real.
> - This is **my proposal** for a web platform where a network team keeps all its work documented in one place. This is a generic version, without data from any company.
> - The **document manager** was made **together with another person**: the idea and the first version of the page are theirs. I brought it into the platform, guided some of the work and kept improving it.

A self-hosted web platform for a **network and IT security team**. You log in once (user, password and optional two-step code) and open the team's tools from the side menu. **The app itself is in Spanish**, because it was made for a Spanish-speaking team.

![Home](docs/capturas/1-inicio.png)

## What it has

- **Network map:** sites, VLANs, IP addresses, switches and ports. Who or what uses each IP, change history, and export to Excel and PDF. It replaces the usual "IP addressing" spreadsheets.
- **Switch commands:** a command guide for Cisco Catalyst 2950/2960 and a generator that builds a full switch configuration (also from the network map data) in short blocks to paste into the console.
- **Subnet calculator:** range, mask and how many hosts fit, linked to the map's VLANs.
- **Document manager:** each person keeps their documents in folders and shares them (view or edit), with previews inside the page (PDF, Word, Excel, PowerPoint, images, text), versions that are never lost, a recycle bin and an activity log exported to PDF.
- **Field mode:** the network map works **offline** on a laptop (encrypted copy) and sends the changes when it's back on the network.
- **Accounts and security:** three roles (developer, boss who can only view, and regular user), HTTPS with its own certificate authority, two-step verification (TOTP), lockout after failed attempts, an allow-list of networks, an activity log and daily backups.

| Network map | Switch commands |
|---|---|
| ![Network map](docs/capturas/2-mapa-de-red.png) | ![Switch commands](docs/capturas/3-comandos-de-switches.png) |
| **Subnet calculator** | **Document manager** |
| ![Subnet calculator](docs/capturas/4-calculadora-de-subredes.png) | ![Document manager](docs/capturas/5-gestor-de-documentos.png) |

## Why I made it

In a network team, the information usually lives in many Excel files, notes and people's memory: which IP is free, which switch port goes where, who has which equipment. I wanted one place, safe and simple, where the whole team can see and update it, that runs on a small internal server and costs nothing.

## Try it

You only need **Python 3**, nothing else to install.

```sh
git clone https://github.com/rinku64/network-docs-hub.git
cd network-docs-hub
python3 servidor.py demo
```

Then open **http://localhost:8080**. The demo creates its own made-up data and example accounts; it doesn't touch anything else. The demo accounts and their password are shown in the terminal.

## How it's built

- **Server:** Python, using only the standard library (`http.server`, `sqlite3`, `ssl`, `hashlib`…). No frameworks, no `pip install`.
- **Page:** plain HTML, CSS and JavaScript, no framework. A few libraries are included in `web/lib/` for Excel, PDF and Word previews and QR codes (see [LICENCIAS.md](LICENCIAS.md)).
- **Data:** one SQLite file, with automatic backups.
- **Tests:** about 730 automatic tests, for the server and for the page in a simulated browser: `python3 pruebas/ejecutar.py`.

More detail (in Spanish) in [docs/](docs/): user guide, admin guide, security and architecture.

## License

[MIT](LICENSE). Third-party libraries keep their own licenses: see [LICENCIAS.md](LICENCIAS.md).
