# Plataforma de Redes

🇬🇧 [Read in English](README.md)

> - **Todos los datos son de ejemplo.** Las sedes, personas, redes e IPs de este repositorio y de las capturas son inventados; ninguno es real.
> - Es **mi propuesta** de plataforma para que un área de redes tenga todo su trabajo documentado en un solo lugar. Esta es una versión genérica, sin datos de ninguna empresa.
> - El **Gestor de documentos** se hizo **en colaboración con otra persona**: la idea y la primera versión de la página son suyas; yo la llevé a la plataforma y la fui guiando y mejorando.

Plataforma interna para el área de **Redes y Seguridad Informática**. Se entra una sola vez (usuario, contraseña y, si se activa, código del teléfono) y desde el menú lateral se abren las herramientas del área. Hoy trae:

- **Mapa de red**: el primer módulo (ver abajo).
- **Comandos de switches**: guía de comandos para los Catalyst 2950 y 2960 y generador de la configuración completa de un switch (también desde los datos del Mapa de red), en bloques para pegar por la consola.
- **Calculadora de subredes**: rango, máscara y cuántos equipos caben en una red, conectada con las VLAN del Mapa.
- **Gestor de documentos**: cada persona guarda sus documentos en carpetas, los comparte con quien quiera (solo ver o editar), con vistas previas dentro de la página (PDF, Word, Excel, PowerPoint, imágenes, texto), versiones que nunca se pierden, papelera y bitácora exportable a PDF. Ver `docs/GUIA_USUARIO.md`.
- **Modo campo**: el Mapa de red se puede usar **sin conexión** en una laptop (copia cifrada con tu contraseña) y los cambios se envían solos al volver a la red. Ver `docs/MODO_CAMPO.md`.
- **Inicio** con el resumen de la red y la seguridad de tu cuenta; **Ajustes** (contraseña, dos pasos, modo claro u oscuro) y **Usuarios y seguridad** para el administrador.

### Cómo se ve
Capturas de la demostración (`python3 servidor.py demo`): todos los datos son inventados.

| Inicio | Mapa de red |
|---|---|
| ![Inicio](docs/capturas/1-inicio.png) | ![Mapa de red](docs/capturas/2-mapa-de-red.png) |
| **Comandos de switches** | **Calculadora de subredes** |
| ![Comandos de switches](docs/capturas/3-comandos-de-switches.png) | ![Calculadora de subredes](docs/capturas/4-calculadora-de-subredes.png) |
| **Gestor de documentos** | |
| ![Gestor de documentos](docs/capturas/5-gestor-de-documentos.png) | |

El nombre de la plataforma y del área se cambian en un solo lugar: `PLATAFORMA` en `mapa_red/comun.py`. Las ideas para próximos módulos (inventario y custodia, bitácora de incidentes, respaldos de configuración) ya aparecen en el menú como «Próximamente».

## Mapa de red

Herramienta para documentar la red: **sedes, VLANs, direcciones IP, switches y puertos**, con quién o qué usa cada IP, historial de cambios y exportación a Excel y PDF. Reemplaza los Excel «Direccionamiento IP …».

Es **solo para el departamento de redes**: cada persona entra con su propia cuenta, hay tres tipos de cuenta (desarrollador, jefe —que solo ve— y usuario normal), la conexión va cifrada y solo responde a las PCs que el administrador autorice.

Para ponerla en el servidor Xubuntu del área: `docs/INSTALAR_EN_XUBUNTU.md`.

## Empezar en 3 pasos
1. Necesitas **Python 3** (nada más que instalar).
2. En una terminal, dentro de esta carpeta:
   ```
   python3 servidor.py
   ```
3. Abre **http://localhost:8080** y crea la cuenta del administrador.

Eso es una prueba en tu propia PC: nadie más puede entrar. **Para enseñarlo sin usar datos reales:** `python3 servidor.py demo` (datos inventados). Para usarlo con el equipo (red interna, cifrado y limitado a sus PCs):

```
python3 servidor.py --lan --https --permitir 10.20.100.0/24
```
Los pasos completos (certificado, cortafuegos, usuarios, respaldos) están en la **[Guía del administrador](docs/GUIA_ADMINISTRADOR.md)**.

## Documentación
| Documento | Para quién |
|---|---|
| [Guía del administrador](docs/GUIA_ADMINISTRADOR.md) | Instalar, abrir a la red, HTTPS, usuarios, respaldos, recuperación, actualizar. |
| [Guía de uso](docs/GUIA_USUARIO.md) | Quienes llenan y consultan los datos. |
| [Seguridad](docs/SEGURIDAD.md) | Qué protege, qué no cubre, lista de verificación y respuesta a incidentes. Para revisión del jefe y de seguridad informática. |
| [Arquitectura](docs/ARQUITECTURA.md) | Quien mantiene o amplía el programa. |
| [Cambios](CHANGELOG.md) · [Licencias de terceros](LICENCIAS.md) · [Licencia](LICENSE) | |

## Comandos útiles
```
python3 servidor.py --help                       todas las opciones
python3 servidor.py demo                         demostración con datos inventados
python3 servidor.py generar-certificado          crear o renovar el certificado de cifrado
python3 servidor.py usuarios                     ver las cuentas
python3 servidor.py reiniciar-clave USUARIO      recuperar acceso (solo desde esta PC)
python3 servidor.py reiniciar-2fa USUARIO        quitar los dos pasos de una cuenta
python3 servidor.py respaldar                    respaldo ahora mismo
python3 pruebas/ejecutar.py                      comprobar que todo funciona
```

## Importante
- Los datos viven en `datos/` (base de datos, respaldos, certificados, registro). **No la borres ni la subas a ningún repositorio**; contiene nombres de personas y datos de la red.
- Haz una copia de `datos/respaldos/` fuera de esta PC cada semana.
- Es una herramienta interna: no la publiques en internet.
