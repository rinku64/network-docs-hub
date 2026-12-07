/* _plantilla-modulo.js — PLANTILLA para añadir una página nueva a la plataforma (por ejemplo, «Documentos»).
   Este archivo NO se carga solo: para empezar, cópialo con otro nombre (web/js/documentos.js), cambia «ejemplo» por el nombre de tu módulo
   y añade una línea en web/index.html, antes de arranque.js:   <script src="js/documentos.js"></script>
   Qué consigues sin tocar plataforma.js: aparece en el menú, tiene su ruta #/ejemplo, su permiso, su título y su aviso de error.
   Lee docs/COMO_AGREGAR_UN_MODULO.md ANTES de escribir código: ahí están los errores que ya corregimos en el resto de la plataforma. */
(function () {
  'use strict';
  const Plat = window.Plataforma;
  const { esc, toast, abrir, cerrar } = Plat;       // esc() es obligatorio para todo texto que venga de datos o de personas

  let lista = [];                                   // lo que se ve en pantalla (se pide al servidor al abrir la página)

  Plat.modulo({
    id: 'ejemplo',                                  // único; sin espacios
    nombre: 'Página de ejemplo',                    // título arriba y en la pestaña del navegador
    seccion: 'ejemplo',                             // la ruta es #/ejemplo/…  (no uses mapa, comandos, herramientas, ajustes ni usuarios)
    menu: { grupo: 'Documentos', texto: 'Ejemplo', icono: 'archivos' },
    // Opcional: sub-opciones que se despliegan bajo el nombre del módulo (con su flecha, y recordando si quedó abierto o cerrado).
    // Sin «sub», el módulo es un enlace simple. Se llama cada vez que se pinta el menú; r.seccion y r.resto dicen dónde estás.
    // menu: { grupo: 'Documentos', texto: 'Ejemplo', icono: 'archivos',
    //         sub: r => [{ href: '#/ejemplo', texto: 'Todos', icono: 'archivos', activo: r.seccion === 'ejemplo' && !r.resto },
    //                    { href: '#/ejemplo/papelera', texto: 'Papelera', icono: 'archivos', activo: r.resto === 'papelera' }] },
    puedeVer: yo => !!yo,                            // quién la ve; p. ej. yo => yo.rol !== 'lector' para ocultarla al jefe
    titulo: resto => (resto ? 'Detalle' : ''),      // texto pequeño junto al título (opcional)

    // Devuelve el HTML de la pantalla. Debe poder pintarse SIN datos todavía: pon «Cargando…» y llénalo en alMostrar.
    vista: resto => `
      <h1>Página de ejemplo</h1>
      <p class="sub">Aquí va una explicación corta, en palabras sencillas, de para qué sirve esta página.</p>
      ${Plat.puedeEditar() ? '<div class="fila-botones"><button class="primario" data-a="ejemplo-nuevo">Añadir</button></div>' : ''}
      <div class="tabla-caja" id="ejemplo-tabla"><p class="vacio">Cargando…</p></div>`,

    // Se llama justo después de pintar la vista: aquí se piden los datos al servidor.
    alMostrar: async resto => {
      const caja = Plat.$('#ejemplo-tabla');
      try {
        // lista = (await window.RedApi.llamar('GET', 'ejemplo')).items;      // ← tu ruta del servidor
        caja.innerHTML = lista.length
          ? `<table><thead><tr><th>Nombre</th></tr></thead><tbody>${lista.map(x => `<tr><td>${esc(x.nombre)}</td></tr>`).join('')}</tbody></table>`
          : '<p class="vacio">Todavía no hay nada. Usa «Añadir» para empezar.</p>';
      } catch (e) { caja.innerHTML = `<p class="vacio falta">${esc(e.message)}</p>`; }
    },

    detener() { lista = []; }                       // se llama al cerrar sesión: borra de la memoria lo que no deba quedarse
  });

  // Botones: en el HTML se escribe data-a="ejemplo-nuevo"; aquí se dice qué hace (nunca uses onclick="" en el HTML).
  Object.assign(Plat.acciones, {
    'ejemplo-nuevo': () => abrir('<h2>Añadir</h2><form id="form-ejemplo"><label>Nombre<input name="nombre" required maxlength="80"></label><div class="error-form" id="error-form" role="alert"></div><div class="pie-modal"><button type="button" data-a="cerrar">Cancelar</button><button class="primario">Guardar</button></div></form>')
  });
  // Formularios: el id del <form> es la clave. Si lanzas un error, la plataforma lo muestra dentro del formulario.
  Object.assign(Plat.formularios, {
    'form-ejemplo': async (form, f) => {
      // await window.RedApi.llamar('POST', 'ejemplo', { nombre: f.nombre });   // ← tu ruta del servidor
      cerrar(); toast('Guardado.');
      Plat.render();                                // repinta SIN subir al inicio de la página (no se pierde el lugar)
    }
  });
})();
