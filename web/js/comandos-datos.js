/* comandos-datos.js — guía de comandos para switches Cisco Catalyst 2950 y 2960 (IOS 12.x).
   Son solo datos: lo que se muestra en «Comandos de switches → Guía». Para añadir otra marca o modelo, se agrega otro catálogo con la misma forma.
   Cada bloque puede traer: lineas (comandos para copiar), items (comando + explicación), tabla, pasos, nota y avisos.
   Lo que va entre < > se cambia por el dato real (se resalta en la pantalla). */
(function (root) {
  'use strict';

  // Lo que se ve antes del signo # o > en la terminal, y qué significa.
  const MODOS = {
    usuario: { prompt: 'Switch>', nombre: 'Modo usuario' },
    priv: { prompt: 'Switch#', nombre: 'Modo privilegiado' },
    config: { prompt: 'Switch(config)#', nombre: 'Configuración global' },
    interfaz: { prompt: 'Switch(config-if)#', nombre: 'Configuración de puerto' },
    linea: { prompt: 'Switch(config-line)#', nombre: 'Configuración de línea' },
    vlan: { prompt: 'Switch(config-vlan)#', nombre: 'Configuración de VLAN' },
    boot: { prompt: 'switch:', nombre: 'Cargador de arranque' }
  };

  const SECCIONES = [
    {
      id: 'lista', titulo: 'Lista para entregar un switch', resumen: 'Revisa estos pasos al terminar de configurar un switch, antes de llevarlo a su lugar.',
      bloques: [{
        id: 'lista-entrega', titulo: 'Lista de verificación', checklist: [
          'Nombre del switch puesto (hostname) y anotado en el rótulo del equipo.',
          'Contraseña de «enable» y usuario administrador creados (con «secret», no «password»).',
          'IP de gestión y gateway puestos, y el ping al gateway responde.',
          'VLANs creadas y con nombre (show vlan brief).',
          'Puertos de acceso en su VLAN, con descripción (show interfaces status).',
          'Troncal hacia el otro switch arriba y con las VLAN permitidas (show interfaces trunk).',
          'Puertos sin uso apagados (shutdown) y en una VLAN sin uso.',
          'Hora y zona horaria correctas (show clock).',
          'Configuración guardada (copy running-config startup-config).',
          'Copia de seguridad de la configuración guardada fuera del switch.',
          'Switch anotado en el Mapa de red: nombre, CRT, tipo de puertos (Fa o Gi) e IP de gestión.'
        ]
      }]
    },
    {
      id: 'consola', titulo: 'Conectarse por cable de consola', resumen: 'Cuando el switch es nuevo, está sin configurar o no responde por red, se entra con el cable de consola desde la PC.',
      bloques: [
        {
          id: 'putty', titulo: 'Ajustes de PuTTY (Serial)', tabla: {
            cabeceras: ['Campo en PuTTY', 'Qué poner'], filas: [
              ['Connection type', 'Serial'], ['Serial line', 'COM3 (el número cambia: míralo en el Administrador de dispositivos → Puertos COM y LPT). En Linux: /dev/ttyUSB0'],
              ['Speed (baud)', '9600'], ['Data bits', '8'], ['Stop bits', '1'], ['Parity', 'None'], ['Flow control', 'None']]
          }, nota: 'Estos son los valores normales de un Catalyst. En PuTTY: Session → Serial → Open. Para ver más historial hacia atrás: Window → Lines of scrollback (por ejemplo 20000).'
        },
        {
          id: 'pantalla-rara', titulo: 'Si la pantalla sale en blanco o con símbolos raros', pasos: [
            'Presiona Enter varias veces: a veces el switch solo estaba esperando.',
            'Revisa que el número de COM sea el del adaptador USB (Administrador de dispositivos).',
            'Símbolos raros casi siempre son velocidad equivocada: pon 9600.',
            'Prueba otro puerto USB, otro adaptador USB-serial o el cable de consola de otro equipo.',
            'Si el adaptador no aparece como COM, falta su controlador (FTDI o Prolific, según el adaptador).'
          ]
        },
        {
          id: 'primer-arranque', titulo: 'Al encender un switch sin configurar', pasos: [
            'Espera a que termine de arrancar (el mensaje «Press RETURN to get started!»).',
            'Si pregunta «Would you like to enter the initial configuration dialog? [yes/no]:» escribe no.',
            'Presiona Enter hasta ver Switch>. Para configurar escribe enable (verás Switch#).'
          ]
        }
      ]
    },
    {
      id: 'modos', titulo: 'Los modos y atajos del switch', resumen: 'Lo que aparece antes del # o > te dice en qué modo estás. Cada comando solo funciona en su modo.',
      bloques: [
        {
          id: 'tabla-modos', titulo: 'Los modos', tabla: {
            cabeceras: ['Lo que ves', 'Modo', 'Para qué sirve', 'Cómo entrar', 'Cómo salir'], filas: [
              ['Switch>', 'Usuario', 'Solo mirar lo básico', 'Al conectarte', 'exit'],
              ['Switch#', 'Privilegiado', 'Ver todo, guardar, reiniciar', 'enable', 'disable'],
              ['Switch(config)#', 'Configuración global', 'Cambiar la configuración del switch', 'configure terminal', 'exit (o end para salir de todo)'],
              ['Switch(config-if)#', 'Puerto', 'Configurar un puerto o varios', 'interface fa0/9', 'exit'],
              ['Switch(config-line)#', 'Línea', 'Consola y acceso remoto (vty)', 'line console 0', 'exit'],
              ['Switch(config-vlan)#', 'VLAN', 'Nombrar una VLAN', 'vlan 117', 'exit'],
              ['switch:', 'Cargador de arranque', 'Recuperación (contraseña, flash)', 'Botón MODE al encender', 'boot']]
          }, nota: 'El nombre «Switch» cambia por el que le pongas con hostname.'
        },
        {
          id: 'moverse', titulo: 'Moverse entre modos', modo: 'usuario', lineas: ['enable', 'configure terminal', 'interface FastEthernet0/9', 'exit', 'end', 'disable'],
          nota: 'enable entra a privilegiado, configure terminal a configuración global, interface entra a un puerto, exit sube un nivel, end vuelve directo a privilegiado y disable regresa a usuario.'
        },
        {
          id: 'atajos', titulo: 'Atajos que ahorran tiempo', tabla: {
            cabeceras: ['Escribe', 'Qué hace'], filas: [
              ['?', 'Muestra los comandos que puedes usar en ese modo. También funciona a medias: «sh?» o «show ?»'],
              ['Tab', 'Completa el comando (sh + Tab → show)'],
              ['Flecha arriba', 'Repite el comando anterior'],
              ['Abreviar', 'conf t = configure terminal · sh run = show running-config · int fa0/9 = interface FastEthernet0/9'],
              ['Ctrl + Z', 'Sale al modo privilegiado desde cualquier modo de configuración'],
              ['Ctrl + Shift + 6', 'Corta un comando que se quedó pensando (por ejemplo «Translating…»)'],
              ['do', 'Permite ver cosas sin salir de configuración: do show running-config']]
          }
        },
        {
          id: 'filtros', titulo: 'Filtrar lo que muestra un comando', modo: 'priv', lineas: ['terminal length 0', 'show running-config | section interface', 'show running-config | include hostname', 'show interfaces status | include notconnect', 'show running-config | begin line vty'],
          nota: 'terminal length 0 evita que la salida se detenga con «--More--». Con | include solo salen las líneas que contienen esa palabra; | section muestra una sección completa y | begin empieza desde la primera coincidencia. Las mayúsculas importan.'
        }
      ]
    },
    {
      id: 'basico', titulo: 'Configuración básica', resumen: 'Lo primero que se le pone a un switch: nombre, contraseñas, acceso, hora y guardar.',
      bloques: [
        { id: 'hostname', titulo: 'Nombre del switch', modo: 'config', lineas: ['hostname <SW-01>'], nota: 'Sin espacios. Usa la forma SW-01 para que coincida con el Mapa de red.' },
        {
          id: 'nolookup', titulo: 'Que no se quede pensando si te equivocas', modo: 'config', lineas: ['no ip domain-lookup'],
          nota: 'Si escribes mal un comando, el switch cree que es el nombre de un equipo y trata de buscarlo (Translating…) y se queda esperando. Con esto lo evitas. Si ya se quedó: Ctrl + Shift + 6.'
        },
        {
          id: 'enable', titulo: 'Contraseña de administrador', modo: 'config', lineas: ['enable secret <contraseña>', 'service password-encryption'],
          nota: 'enable secret se guarda cifrada y no se puede leer; es la que pide al escribir enable. service password-encryption cifra las demás contraseñas, pero con un cifrado débil: solo sirve para que no las lean de reojo.',
          avisos: [{ nivel: 'cuidado', texto: 'No uses «enable password»: queda legible en la configuración. Si la contraseña tiene un signo ? el switch lo toma como ayuda; para escribirlo presiona Ctrl + V y luego ?.' }]
        },
        {
          id: 'consola-login', titulo: 'Consola con usuario y contraseña', modo: 'config', lineas: ['username <admin> privilege 15 secret <contraseña>', 'line console 0', ' login local', ' exec-timeout 15 0', ' logging synchronous', ' exit'],
          nota: 'login local pide usuario y contraseña al entrar por el cable. exec-timeout 15 0 cierra la sesión tras 15 minutos sin usar. logging synchronous evita que los mensajes del switch se mezclen con lo que escribes.'
        },
        {
          id: 'vty', titulo: 'Acceso remoto (líneas vty)', modo: 'config', lineas: ['line vty 0 15', ' login local', ' transport input ssh', ' exec-timeout 15 0', ' logging synchronous', ' exit'],
          nota: 'transport input ssh solo deja entrar por SSH. Si el switch es tan viejo que no tiene SSH, usa transport input telnet (la contraseña viaja sin cifrar por la red).'
        },
        { id: 'banner', titulo: 'Aviso al entrar (banner)', modo: 'config', lineas: ['banner motd #Acceso restringido. Solo personal autorizado.#'], nota: 'El # marca el inicio y el final del texto, y el texto no puede llevar otro #.' },
        {
          id: 'hora', titulo: 'Hora de Honduras', modo: 'config', lineas: ['clock timezone CST -6', 'ntp server <10.20.100.1>'],
          nota: 'Honduras está en UTC-6 y no cambia la hora en verano. ntp server es opcional: sincroniza la hora con un servidor. Sin servidor, pon la hora a mano (siguiente bloque).'
        },
        { id: 'clockset', titulo: 'Poner la hora a mano', modo: 'priv', lineas: ['clock set 14:30:00 22 October 2026', 'show clock'], nota: 'Este comando se escribe en modo privilegiado (Switch#), no en configuración. El mes va en inglés.' },
        {
          id: 'guardar', titulo: 'Guardar la configuración', modo: 'priv', lineas: ['copy running-config startup-config'], nota: 'Presiona Enter para confirmar el nombre del archivo. También sirve write memory.',
          avisos: [{ nivel: 'peligro', texto: 'Lo que escribes queda solo en la memoria viva (running-config). Si no guardas y el switch se apaga o reinicia, se pierde todo.' }]
        }
      ]
    },
    {
      id: 'gestion', titulo: 'IP de gestión, gateway y SSH', resumen: 'Para entrar al switch desde la red hace falta una IP propia y una puerta de salida.',
      bloques: [
        {
          id: 'ip-gestion', titulo: 'IP de gestión y gateway', modo: 'config', lineas: ['interface vlan <1>', ' ip address <10.20.100.5> <255.255.255.0>', ' no shutdown', ' exit', 'ip default-gateway <10.20.100.1>'],
          nota: 'Un switch de capa 2 no enruta: su IP solo sirve para administrarlo. El gateway es lo que le permite responder a quien está en otra red.',
          avisos: [{ nivel: 'cuidado', texto: 'La interfaz solo sube si la VLAN existe y tiene al menos un puerto conectado en esa VLAN. Si queda «down», revisa eso primero.' }]
        },
        { id: 'ping', titulo: 'Probar la conexión', modo: 'priv', lineas: ['ping <10.20.100.1>', 'show ip interface brief'], nota: 'Cada ! es una respuesta; cada . es que no hubo respuesta. 5 signos ! seguidos significan que llega bien.' },
        {
          id: 'ssh', titulo: 'Activar SSH', modo: 'config', lineas: ['hostname <SW-01>', 'ip domain-name <empresa.local>', 'crypto key generate rsa modulus 2048', 'ip ssh version 2'],
          nota: 'Necesita un nombre distinto de «Switch», un dominio y una imagen del sistema con cifrado (K9). Compruébalo con show ip ssh.',
          avisos: [
            { nivel: 'cuidado', texto: 'Los Catalyst 2950 antiguos pueden no tener SSH (si show ip ssh da «Invalid input», la imagen no tiene cifrado) o aceptar solo 1024 bits (usa modulus 1024).' },
            { nivel: 'cuidado', texto: 'Generar las claves de nuevo puede cortar las sesiones abiertas. Mantén abierto el cable de consola.' }
          ]
        },
        { id: 'nohttp', titulo: 'Quitar el servidor web del switch', modo: 'config', lineas: ['no ip http server'], nota: 'No lo usan para nada y es una puerta abierta menos.' }
      ]
    },
    {
      id: 'vlans', titulo: 'VLANs', resumen: 'Una VLAN separa las redes dentro del mismo switch (datos, voz, cámaras…).',
      bloques: [
        {
          id: 'crear-vlan', titulo: 'Crear y nombrar una VLAN', modo: 'config', lineas: ['vlan <117>', ' name <Tesoreria>', ' exit'],
          nota: 'El nombre va sin espacios (usa _) y hasta 32 caracteres. Las VLAN 1002 a 1005 están reservadas. La VLAN 1 existe siempre y no se puede borrar.'
        },
        { id: 'ver-vlan', titulo: 'Ver las VLAN y sus puertos', modo: 'priv', lineas: ['show vlan brief'], nota: 'Muestra cada VLAN con los puertos que tiene asignados.' },
        {
          id: 'borrar-vlan', titulo: 'Borrar una VLAN', modo: 'config', lineas: ['no vlan <117>'],
          avisos: [{ nivel: 'peligro', texto: 'Los puertos que estaban en esa VLAN quedan «inactive» y sin red hasta que se les asigne otra. Cámbialos antes de borrarla.' }]
        },
        {
          id: 'vlan-dat', titulo: 'Dónde se guardan las VLAN', nota: 'En estos switches las VLAN no viven en la configuración, sino en un archivo aparte: flash:vlan.dat. Por eso, al reiniciar de fábrica, hay que borrar también ese archivo (ver «Reiniciar y recuperar»).'
        }
      ]
    },
    {
      id: 'puertos', titulo: 'Puertos de acceso y troncales', resumen: 'Cómo dejar un puerto para un equipo (acceso) o para unir dos switches (troncal).',
      bloques: [
        {
          id: 'acceso', titulo: 'Puerto de acceso (PC, impresora)', modo: 'config', lineas: ['interface <FastEthernet0/9>', ' description <10.20.17.5 Pablo Pineda>', ' switchport mode access', ' switchport access vlan <117>', ' spanning-tree portfast', ' exit'],
          nota: 'portfast hace que el puerto suba al instante en vez de esperar unos 30 segundos. Solo para equipos finales, nunca hacia otro switch.'
        },
        {
          id: 'voz', titulo: 'Teléfono IP con la PC conectada detrás', modo: 'config', lineas: ['interface <FastEthernet0/9>', ' switchport mode access', ' switchport access vlan <117>', ' switchport voice vlan <118>', ' spanning-tree portfast', ' exit'],
          nota: 'Dos IPs en un mismo puerto es normal: la PC va en la VLAN de datos y el teléfono en la de voz. Así lo anota el Mapa de red.'
        },
        {
          id: 'rango', titulo: 'Varios puertos a la vez', modo: 'config', lineas: ['interface range FastEthernet0/1 - 20', ' switchport mode access', ' switchport access vlan <117>', ' spanning-tree portfast', ' exit', 'interface range FastEthernet0/1 - 10 , FastEthernet0/15'],
          nota: 'Con range se aplica lo mismo a todos. Para puertos no seguidos se separan con coma (con espacios alrededor).'
        },
        {
          id: 'trunk', titulo: 'Troncal (unión entre switches)', modo: 'config', lineas: ['interface <GigabitEthernet0/1>', ' description <hacia SW-02>', ' switchport mode trunk', ' switchport trunk allowed vlan <117,118>', ' switchport trunk native vlan <999>', ' switchport nonegotiate', ' exit'],
          nota: 'Sin «allowed vlan» pasan todas las VLAN. Los dos extremos deben usar la misma VLAN nativa o aparecen avisos.',
          avisos: [{ nivel: 'cuidado', texto: 'En los Catalyst 2950 y 2960 NO existe «switchport trunk encapsulation dot1q» (solo soportan 802.1Q). Si lo escribes da «Invalid input» y es normal. En otros modelos (3560, 3750) sí se escribe.' }]
        },
        {
          id: 'trunk-add', titulo: 'Agregar una VLAN a una troncal que ya existe', modo: 'config', lineas: ['interface <GigabitEthernet0/1>', ' switchport trunk allowed vlan add <119>', ' exit'],
          avisos: [{ nivel: 'peligro', texto: 'Sin la palabra «add» la lista se reemplaza completa y las demás VLAN dejan de pasar: es un error clásico que corta el enlace. Escribe siempre «add» y revisa con show interfaces trunk.' }]
        },
        {
          id: 'shutdown', titulo: 'Apagar y encender un puerto', modo: 'config', lineas: ['interface <FastEthernet0/9>', ' shutdown', ' no shutdown', ' exit'],
          nota: 'shutdown apaga el puerto (aparece como «disabled»). no shutdown lo enciende. Se escribe una cosa o la otra, no las dos.'
        },
        { id: 'velocidad', titulo: 'Velocidad y dúplex', modo: 'interfaz', lineas: ['speed auto', 'duplex auto', 'speed 100', 'duplex full'], nota: 'Déjalo en auto salvo que un equipo viejo no se entienda con el puerto. Una diferencia entre los dos extremos causa lentitud y errores.' },
        {
          id: 'default-if', titulo: 'Dejar un puerto como de fábrica', modo: 'config', lineas: ['default interface <FastEthernet0/9>'],
          avisos: [{ nivel: 'cuidado', texto: 'Borra toda la configuración de ese puerto (descripción, VLAN, seguridad). No lo hagas en una troncal en uso.' }]
        }
      ]
    },
    {
      id: 'seguridad', titulo: 'Seguridad de los puertos', resumen: 'Evita que conecten equipos no autorizados o que un cable mal puesto tumbe la red.',
      bloques: [
        {
          id: 'sin-uso', titulo: 'Puertos sin uso', modo: 'config', lineas: ['vlan <999>', ' name SIN_USO', ' exit', 'interface range FastEthernet0/21 - 24', ' description SIN USO', ' switchport mode access', ' switchport access vlan <999>', ' shutdown', ' exit'],
          nota: 'Los puertos libres se apagan y se dejan en una VLAN que nadie usa: si alguien conecta algo ahí, no tendrá red.'
        },
        {
          id: 'portsec', titulo: 'Limitar cuántos equipos hay por puerto', modo: 'interfaz', lineas: ['switchport port-security', 'switchport port-security maximum 3', 'switchport port-security violation restrict', 'switchport port-security mac-address sticky'],
          nota: 'maximum 3 deja un PC, un teléfono y uno más. restrict descarta lo que sobre y lo registra; shutdown apagaría el puerto. sticky aprende solas las direcciones. Para ver: show port-security interface fa0/9.'
        },
        {
          id: 'bpdu', titulo: 'Protección contra switches o hubs no autorizados', modo: 'interfaz', lineas: ['spanning-tree portfast', 'spanning-tree bpduguard enable'],
          nota: 'Si en un puerto de acceso aparece otro switch, el puerto se apaga solo (err-disabled) y evita un bucle que tumbaría la red. Para reactivarlo: shutdown y luego no shutdown, después de quitar la causa.'
        },
        { id: 'rapid', titulo: 'Spanning-tree rápido', modo: 'config', lineas: ['spanning-tree mode rapid-pvst', 'show spanning-tree summary'], nota: 'Los 2960 lo soportan. En un 2950 depende de la versión del sistema: si da error, déjalo como está.' },
        { id: 'cdp', titulo: 'No dar información hacia los usuarios', modo: 'interfaz', lineas: ['no cdp enable'], nota: 'CDP cuenta qué equipo es el switch. Es útil entre switches, pero no hacia los puertos de usuarios.' }
      ]
    },
    {
      id: 'revisar', titulo: 'Revisar el estado', resumen: 'Los comandos show no cambian nada: son seguros. Se escriben en modo privilegiado (Switch#).',
      bloques: [{
        id: 'show', titulo: 'Los que más se usan', modo: 'priv', items: [
          { cmd: 'show running-config', que: 'La configuración actual completa.' },
          { cmd: 'show running-config interface FastEthernet0/9', que: 'La configuración de un solo puerto.' },
          { cmd: 'show startup-config', que: 'La configuración guardada (la que usará al reiniciar).' },
          { cmd: 'show version', que: 'Modelo, versión del sistema, tiempo encendido, dirección MAC y número de serie.' },
          { cmd: 'show interfaces status', que: 'El estado de todos los puertos en una tabla. Es el más útil.' },
          { cmd: 'show interfaces FastEthernet0/9', que: 'Detalle de un puerto: velocidad, errores, último cambio.' },
          { cmd: 'show interfaces counters errors', que: 'Errores acumulados por puerto (cables o equipos con problemas).' },
          { cmd: 'show interfaces trunk', que: 'Qué puertos son troncales y qué VLAN pasan.' },
          { cmd: 'show vlan brief', que: 'Las VLAN y qué puertos tiene cada una.' },
          { cmd: 'show mac address-table', que: 'Qué dirección MAC se aprendió en cada puerto. En IOS más viejo: show mac-address-table.' },
          { cmd: 'show mac address-table interface FastEthernet0/9', que: 'Qué equipos ve el switch en ese puerto.' },
          { cmd: 'show ip interface brief', que: 'Las IP del switch y si están arriba.' },
          { cmd: 'show cdp neighbors', que: 'Qué equipos de red están conectados (nombre y puerto del otro lado).' },
          { cmd: 'show spanning-tree', que: 'Cómo está funcionando spanning-tree y quién es el root.' },
          { cmd: 'show port-security', que: 'Resumen de seguridad de puertos.' },
          { cmd: 'show power inline', que: 'Consumo de energía PoE (solo modelos con PoE).' },
          { cmd: 'show logging', que: 'Los últimos mensajes y eventos del switch.' },
          { cmd: 'dir flash:', que: 'Archivos guardados en la memoria flash (sistema y vlan.dat).' },
          { cmd: 'show clock', que: 'La hora del switch.' },
          { cmd: 'show users', que: 'Quién está conectado ahora.' }
        ]
      }]
    },
    {
      id: 'problemas', titulo: 'Un punto de red no funciona', resumen: 'Pasos en orden para encontrar por qué un equipo no tiene red.',
      bloques: [
        {
          id: 'pasos-falla', titulo: 'Paso a paso', modo: 'priv', pasos: [
            'show interfaces status — busca el puerto y mira su estado (tabla de abajo).',
            'show vlan brief — ¿el puerto está en la VLAN correcta?',
            'show mac address-table interface FastEthernet0/9 — si aparece la MAC del equipo, el switch lo ve y el problema está más allá (IP, VLAN, DHCP).',
            'show interfaces FastEthernet0/9 — busca errores (CRC, input errors) y revisa velocidad y dúplex.',
            'show logging — busca mensajes UPDOWN de ese puerto.',
            'show cdp neighbors — si es otro switch o un teléfono, ¿aparece?',
            'Cambia el cable, el puerto y el equipo, uno por uno, para saber cuál es el que falla.'
          ]
        },
        {
          id: 'estados', titulo: 'Qué significa el estado del puerto', tabla: {
            cabeceras: ['Estado', 'Qué pasa', 'Qué hacer'], filas: [
              ['connected', 'Hay cable y equipo, el puerto funciona.', 'El problema está en la VLAN, la IP o el equipo.'],
              ['notconnect', 'No hay señal del otro lado.', 'Cable dañado o desconectado, equipo apagado, conector o patch panel.'],
              ['disabled', 'Alguien lo apagó con shutdown.', 'Si no debe estarlo: no shutdown.'],
              ['err-disabled', 'El switch lo apagó por seguridad (port-security, BPDU guard, bucle).', 'Busca la causa, quítala y haz shutdown y luego no shutdown.'],
              ['inactive', 'La VLAN del puerto no existe.', 'Crea la VLAN o cámbialo a una que exista.']]
          }
        },
        {
          id: 'errdisable', titulo: 'Reactivar un puerto err-disabled', modo: 'config', lineas: ['interface <FastEthernet0/9>', ' shutdown', ' no shutdown', ' exit', 'errdisable recovery cause bpduguard', 'errdisable recovery interval 300'],
          nota: 'Primero encuentra qué lo causó (show logging). Las dos últimas líneas son opcionales: hacen que el switch lo reactive solo tras 5 minutos.'
        },
        {
          id: 'mensajes', titulo: 'Mensajes que aparecen en pantalla', tabla: {
            cabeceras: ['Mensaje', 'Qué significa'], filas: [
              ['%LINK-3-UPDOWN … changed state to up / down', 'La conexión física del puerto subió o bajó (se conectó o desconectó un cable o equipo).'],
              ['%LINEPROTO-5-UPDOWN …', 'Lo mismo, pero en la capa lógica. Si el cable está y no sube, mira velocidad y dúplex.'],
              ['%PM-4-ERR_DISABLE …', 'El puerto se apagó solo por seguridad. Mira el motivo en el mensaje.'],
              ['%PORT_SECURITY-2-PSECURE_VIOLATION …', 'Se conectó un equipo no permitido en un puerto con seguridad.'],
              ['% Invalid input detected at \'^\' marker', 'El comando está mal escrito, estás en otro modo, o este switch no lo tiene (el ^ señala dónde).'],
              ['% Incomplete command.', 'Falta una parte del comando. Escribe ? al final para ver qué falta.'],
              ['% Ambiguous command', 'Lo abreviaste tanto que puede ser varios comandos. Escribe más letras.'],
              ['Translating "xxxx"…', 'El switch cree que escribiste el nombre de un equipo. Ctrl + Shift + 6 y activa no ip domain-lookup.'],
              ['%SYS-5-CONFIG_I: Configured from console', 'Solo informa que alguien cambió la configuración. Es normal.']]
          }
        }
      ]
    },
    {
      id: 'monitoreo', titulo: 'Ver cuándo un puerto se cae', resumen: 'Para detectar cuándo un equipo se desconecta y se conecta.',
      bloques: [
        {
          id: 'monitor', titulo: 'Ver los eventos en vivo', modo: 'priv', lineas: ['terminal monitor', 'terminal no monitor'],
          nota: 'Por consola los mensajes salen solos. Si entraste por SSH o Telnet, hay que activar terminal monitor en esa sesión. Aumenta el historial de PuTTY o Tabby para no perder lo que sale.'
        },
        {
          id: 'timestamps', titulo: 'Que cada mensaje lleve su hora', modo: 'config', lineas: ['service timestamps log datetime msec', 'service timestamps debug datetime msec'],
          nota: 'Sin esto el mensaje dice «changed state to down» pero no cuándo. Con la hora sabes exactamente a qué momento se cayó.'
        },
        {
          id: 'buffer', titulo: 'Guardar el historial en el switch', modo: 'config', lineas: ['logging buffered 16384 informational', 'show logging | include UPDOWN', 'clear logging'],
          nota: 'Así puedes ver después qué pasó. Se borra al reiniciar. Para guardarlo permanentemente, se envía a un servidor (siguiente bloque).'
        },
        { id: 'syslog', titulo: 'Enviar los mensajes a un servidor', modo: 'config', lineas: ['logging host <10.20.100.20>', 'logging trap informational'], nota: 'Un servidor de registros (syslog) guarda todo con fecha, aunque el switch se reinicie.' }
      ]
    },
    {
      id: 'reiniciar', titulo: 'Reiniciar y recuperar', resumen: 'Borrar la configuración, recuperar una contraseña olvidada o arreglar un switch que no arranca.',
      bloques: [
        {
          id: 'reset', titulo: 'Reinicio de fábrica (lo normal)', modo: 'priv', lineas: ['write erase', 'delete flash:vlan.dat', 'reload'],
          pasos: [
            'write erase pide confirmación: presiona Enter.',
            'delete flash:vlan.dat pide confirmar el nombre del archivo y el borrado: Enter y luego y.',
            'reload: si pregunta «System configuration has been modified. Save?» responde no (si respondes yes, se guarda lo que querías borrar). Presiona Enter para confirmar.',
            'Al arrancar de nuevo pregunta por el diálogo inicial: responde no.',
            'Comprueba con show vlan brief y show running-config que quedó limpio.'
          ],
          avisos: [{ nivel: 'cuidado', texto: 'Cisco indica que en un 2950 con sistema muy viejo las VLAN pueden seguir ahí tras borrar vlan.dat. Si pasa, entra a configuración y bórralas con no vlan <número>.' }]
        },
        {
          id: 'recuperar', titulo: 'Contraseña olvidada: entrar al cargador (switch:)', pasos: [
            'Conecta el cable de consola y abre PuTTY (9600, 8, 1, None, None).',
            'Desconecta el cable de energía del switch.',
            'Mantén presionado el botón MODE (al frente) y conecta la energía sin soltarlo.',
            'Suéltalo cuando Cisco lo indica para tu modelo: en los 2960, cuando el LED SYST parpadea ámbar y luego queda verde; en los 2950, cuando el LED STAT se apaga. Si no estás seguro, consulta la guía de tu modelo.',
            'Debe aparecer el prompt switch: y un mensaje de que la recuperación está activa.'
          ]
        },
        {
          id: 'recuperar-boot', titulo: 'En el prompt switch:', modo: 'boot', lineas: ['flash_init', 'load_helper', 'dir flash:', 'rename flash:config.text flash:config.text.old', 'boot'],
          nota: 'En algunos modelos load_helper no existe: si da error, sigue con dir flash:. Debes ver el archivo config.text en la lista antes de renombrarlo. El switch arrancará sin configuración.'
        },
        {
          id: 'recuperar-config', titulo: 'Cuando arranca: recuperar la configuración y cambiar la contraseña', modo: 'priv', lineas: ['enable', 'rename flash:config.text.old flash:config.text', 'copy flash:config.text system:running-config', 'configure terminal', 'enable secret <contraseña-nueva>', 'end', 'copy running-config startup-config'],
          avisos: [
            { nivel: 'cuidado', texto: 'Cambia también las contraseñas de consola y vty si las usabas. Si tenías usuarios locales o AAA, revísalos.' },
            { nivel: 'peligro', texto: 'Si el switch tiene «no service password-recovery», este método no funciona y Cisco solo permite borrar toda la configuración (reinicio de fábrica).' }
          ]
        },
        {
          id: 'no-arranca', titulo: 'El switch no arranca bien', modo: 'boot', lineas: ['flash_init', 'dir flash:', 'boot flash:<nombre-de-la-imagen>.bin'],
          nota: 'dir flash: muestra el archivo del sistema (termina en .bin). Si no hay ninguno o está dañado, hay que cargarlo desde un servidor TFTP o por xmodem: pide ayuda antes de seguir.'
        },
        {
          id: 'formatear', titulo: 'Formatear la flash (último recurso)', modo: 'boot', lineas: ['flash_init', 'format flash:'],
          avisos: [{ nivel: 'peligro', texto: 'Borra TODO, incluido el sistema operativo (IOS) y las VLAN. Solo se hace si tienes a mano el archivo del sistema y sabes cargarlo de nuevo. No es para uso de rutina.' }]
        }
      ]
    },
    {
      id: 'respaldo', titulo: 'Respaldar la configuración', resumen: 'Una copia fuera del switch ahorra horas si el equipo falla.',
      bloques: [
        { id: 'tftp', titulo: 'Copia a un servidor TFTP', modo: 'priv', lineas: ['copy running-config tftp:'], nota: 'Pregunta la IP del servidor y el nombre del archivo. Ponle el nombre del switch y la fecha.' },
        { id: 'flash-copia', titulo: 'Copia dentro del propio switch', modo: 'priv', lineas: ['copy running-config flash:respaldo-<22-10-2026>.cfg', 'dir flash:'], nota: 'Útil antes de un cambio grande. No reemplaza la copia fuera del switch: si el equipo muere, se pierde también.' },
        {
          id: 'restaurar', titulo: 'Restaurar una copia', modo: 'priv', lineas: ['copy tftp: running-config', 'copy flash:respaldo-<22-10-2026>.cfg running-config'],
          avisos: [{ nivel: 'cuidado', texto: 'Al copiar a running-config se mezcla con lo que ya está en el switch, no lo reemplaza. Para dejarlo exactamente igual, haz primero el reinicio de fábrica.' }]
        },
        {
          id: 'texto', titulo: 'Guardar la configuración como archivo de texto', modo: 'priv', lineas: ['terminal length 0', 'show running-config'],
          nota: 'En PuTTY activa Session → Logging → All session output antes de conectar; en Tabby, la opción de guardar la salida de la sesión. Todo lo que salga queda en un archivo.'
        }
      ]
    }
  ];

  SECCIONES.push({
    id: 'fuentes', titulo: 'Fuentes y límites de esta guía', resumen: 'De dónde sale y qué tener en cuenta.',
    bloques: [{
      id: 'fuentes-cisco', titulo: 'Qué tener en cuenta',
      nota: 'Esta guía está hecha para los Catalyst 2950 y 2960 con sistema IOS 12.x. Según la versión del sistema (se ve con show version) un comando puede no existir: si sale «% Invalid input», anótalo y sigue. Los comandos de otras marcas o de otros modelos Cisco pueden ser distintos. El Mapa de red y el generador usan estos mismos comandos.',
      enlaces: [
        { texto: 'Cisco: recuperación de contraseña en Catalyst 2900XL, 2950, 2960 y 2970', url: 'https://www.cisco.com/c/en/us/support/docs/switches/catalyst-2950-series-switches/12040-pswdrec-2900xl.html' },
        { texto: 'Cisco: reiniciar de fábrica un switch Catalyst', url: 'https://www.cisco.com/c/en/us/support/docs/lan-switching/vlan/217969-reset-catalyst-switches-to-factory-defau.pdf' },
        { texto: 'Cisco: el archivo vlan.dat y cómo manejarlo', url: 'https://www.cisco.com/c/en/us/support/docs/switches/catalyst-2940-series-switches/109304-manage-vlandat.html' }]
    }]
  });

  const api = { MODOS, SECCIONES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ComandosDatos = api;
})(typeof window !== 'undefined' ? window : globalThis);
