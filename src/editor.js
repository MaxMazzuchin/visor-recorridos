// Modo editor (?edit=1): agrega, mueve, edita y borra hotspots sobre el visor.
import { esc, validarPropiedad } from './modelo.js';

const r1 = (n) => Math.round(n * 10) / 10;

// Id "h<n>" con el número más bajo que no esté usado dentro del ambiente.
function idNuevo(room) {
  const usados = new Set(room.hotspots.map((h) => h.id));
  let n = 1;
  while (usados.has(`h${n}`)) n++;
  return `h${n}`;
}

// Copia con la API del portapapeles o, si no está o falla, con un textarea y execCommand.
async function copiarTexto(texto) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* sigue con el plan B */
  }
  let ta = null;
  try {
    ta = document.createElement('textarea');
    ta.value = texto;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta?.remove();
  }
}

// ctx: { slug, prop, roomActual(), repintar(), posicion(), avisos(), borrador(), desactualizado(), huella(), seguirBorrador() }
export function iniciarEditor(ctx) {
  const panel = document.getElementById('editor');
  panel.hidden = false;
  const clave = `visor-recorridos:${ctx.slug}`;
  const mqMobile = matchMedia('(max-width: 900px)');
  let seleccion = null; // id del hotspot seleccionado
  let moviendo = false; // el próximo clic en la panorámica reubica el hotspot
  let nuevo = null; // {yaw, pitch} de un clic que todavía no se convirtió en hotspot
  let mensaje = '';

  // En mobile arranca plegado, salvo que haya algo que avisar: un error o un borrador no quedan escondidos.
  const hayAvisos = () =>
    ctx.desactualizado() || ctx.avisos().length > 0 || validarPropiedad(ctx.prop).length > 0;
  panel.classList.toggle('plegado', mqMobile.matches && !hayAvisos());

  const sala = () => ctx.roomActual();
  const destinos = () => ctx.prop.rooms.filter((r) => r.id !== sala().id);
  const nombre = (id) => ctx.prop.rooms.find((r) => r.id === id)?.name ?? id;
  const hotspot = () => sala().hotspots.find((h) => h.id === seleccion);
  const campo = (id) => document.getElementById(id);
  const json = () => `${JSON.stringify(ctx.prop, null, 2)}\n`;
  const opciones = (sel) =>
    destinos()
      .map((r) => `<option value="${esc(r.id)}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}</option>`)
      .join('');

  // Guarda el borrador con la huella del property.json original. Devuelve false si el navegador no dejó.
  function guardar() {
    mensaje = '';
    try {
      localStorage.setItem(clave, JSON.stringify({ huella: ctx.huella(), prop: ctx.prop }));
      return true;
    } catch {
      mensaje = 'No se pudo guardar el borrador en este navegador (almacenamiento lleno o bloqueado). Usá Descargar JSON.';
      return false;
    }
  }

  const avisoExportacion = () => {
    const n = validarPropiedad(ctx.prop).length;
    return n ? `Se exportó igual, pero el JSON tiene ${n} ${n === 1 ? 'error' : 'errores'} (ver arriba).` : 'JSON descargado.';
  };

  const bloqueErrores = () => {
    const errores = validarPropiedad(ctx.prop);
    if (!errores.length) return '';
    return `<div class="ed-aviso"><strong>El JSON tiene ${errores.length} ${errores.length === 1 ? 'error' : 'errores'}:</strong><ul>${errores
      .map((e) => `<li>${esc(e)}</li>`)
      .join('')}</ul></div>`;
  };

  // Actualiza solo los errores y el mensaje, sin reconstruir el panel (así no se pierde el clic en curso).
  function pintarErrores() {
    const el = campo('ed-errores');
    if (el) el.innerHTML = bloqueErrores();
  }
  function pintarMensaje() {
    const el = campo('ed-msg');
    if (el) el.textContent = mensaje;
  }

  function render() {
    const h = hotspot();
    const plegado = panel.classList.contains('plegado');
    let cuerpo;
    if (h) {
      cuerpo = `<h3>Hotspot seleccionado</h3>
        <label>Destino<select id="ed-destino">${opciones(h.target)}</select></label>
        <label>Etiqueta<input id="ed-etiqueta" value="${esc(h.label)}"></label>
        <p class="ed-coord">yaw ${h.yaw}° · pitch ${h.pitch}°${moviendo ? ' · tocá la panorámica para ubicarlo' : ''}</p>
        <div class="ed-fila">
          <button id="ed-mover" type="button">${moviendo ? 'Cancelar movimiento' : 'Mover'}</button>
          <button id="ed-borrar" type="button">Borrar</button>
          <button id="ed-cerrar" type="button">Cerrar</button>
        </div>`;
    } else if (nuevo && destinos().length) {
      const primero = destinos()[0].id;
      cuerpo = `<h3>Nuevo hotspot</h3>
        <p class="ed-coord">yaw ${nuevo.yaw}° · pitch ${nuevo.pitch}°</p>
        <label>Destino<select id="ed-destino">${opciones(primero)}</select></label>
        <label>Etiqueta<input id="ed-etiqueta" value="${esc(nombre(primero))}"></label>
        <div class="ed-fila">
          <button id="ed-crear" type="button">Crear</button>
          <button id="ed-cerrar" type="button">Cancelar</button>
        </div>`;
    } else {
      cuerpo = '<p class="ed-ayuda">Tocá la panorámica para agregar un hotspot, o un hotspot para editarlo.</p>';
    }
    const avisos = [
      ctx.desactualizado()
        ? `<div class="ed-aviso" role="alert"><p>El property.json cambió desde tu borrador.</p>
            <div class="ed-fila"><button id="ed-usar-archivo" type="button">Usar el archivo</button><button id="ed-seguir" type="button">Seguir con el borrador</button></div></div>`
        : '',
      ...ctx.avisos().map((a) => `<p class="ed-aviso">${esc(a)}</p>`),
    ].join('');
    panel.innerHTML = `<div class="ed-cab"><button id="ed-toggle" class="ed-toggle" type="button" aria-expanded="${String(!plegado)}"><strong>Modo editor</strong> <span>${esc(sala().name)}</span>${ctx.borrador() ? ' <em class="ed-borrador">· Usando borrador local</em>' : ''}</button></div>
      <div class="ed-contenido">
        ${avisos}
        <div id="ed-errores">${bloqueErrores()}</div>
        ${cuerpo}
        <div class="ed-fila"><button id="ed-vista" type="button">Fijar vista inicial</button></div>
        <div class="ed-fila">
          <button id="ed-descargar" type="button">Descargar JSON</button>
          <button id="ed-copiar" type="button">Copiar JSON</button>
        </div>
        <div class="ed-fila"><button id="ed-descartar" type="button">Descartar cambios</button></div>
        <p id="ed-msg" class="ed-msg" role="status">${esc(mensaje)}</p>
      </div>`;
    enlazar();
  }

  function enlazar() {
    const on = (id, fn) => campo(id)?.addEventListener('click', fn);
    on('ed-toggle', () => {
      const plegadoAhora = panel.classList.toggle('plegado');
      campo('ed-toggle').setAttribute('aria-expanded', String(!plegadoAhora));
    });
    on('ed-usar-archivo', () => {
      try {
        localStorage.removeItem(clave);
      } catch {
        mensaje = 'No se pudo borrar el borrador.';
        render();
        return;
      }
      location.reload();
    });
    on('ed-seguir', () => {
      ctx.seguirBorrador();
      guardar();
      mensaje = mensaje || 'Se sigue con el borrador local.';
      render();
    });
    on('ed-cerrar', () => {
      seleccion = null;
      nuevo = null;
      moviendo = false;
      ctx.repintar();
      render();
    });
    on('ed-mover', () => {
      moviendo = !moviendo;
      render();
    });
    on('ed-borrar', () => {
      sala().hotspots = sala().hotspots.filter((x) => x.id !== seleccion);
      seleccion = null;
      moviendo = false;
      guardar();
      ctx.repintar();
      render();
    });
    on('ed-crear', () => {
      const target = campo('ed-destino').value;
      const label = campo('ed-etiqueta').value.trim() || nombre(target);
      sala().hotspots.push({ id: idNuevo(sala()), target, label, yaw: nuevo.yaw, pitch: nuevo.pitch });
      nuevo = null;
      guardar();
      ctx.repintar();
      render();
    });
    campo('ed-destino')?.addEventListener('change', (e) => {
      const h = hotspot();
      if (h) {
        const anterior = h.target;
        h.target = e.target.value;
        // Si la etiqueta era el nombre del destino anterior, pasa a ser el nombre del destino nuevo.
        if (h.label === nombre(anterior)) {
          h.label = nombre(h.target);
          campo('ed-etiqueta').value = h.label;
        }
        guardar();
        ctx.repintar();
        pintarErrores();
        pintarMensaje();
      } else if (nuevo) {
        campo('ed-etiqueta').value = nombre(e.target.value);
      }
    });
    // input (no change): se actualiza en vivo sin reconstruir el panel.
    campo('ed-etiqueta')?.addEventListener('input', (e) => {
      const h = hotspot();
      if (!h) return;
      h.label = e.target.value.trim() || nombre(h.target);
      guardar();
      ctx.repintar();
      pintarMensaje();
    });
    on('ed-vista', () => {
      sala().initialView = ctx.posicion();
      if (guardar()) mensaje = 'Vista inicial guardada.';
      render();
    });
    on('ed-descargar', () => {
      const blob = new Blob([json()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'property.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      mensaje = avisoExportacion();
      render();
    });
    on('ed-copiar', async () => {
      const ok = await copiarTexto(json());
      const extra = validarPropiedad(ctx.prop).length ? ` ${avisoExportacion()}` : '';
      mensaje = (ok ? 'JSON copiado.' : 'No se pudo copiar (requiere HTTPS). Usá Descargar JSON.') + extra;
      render();
    });
    on('ed-descartar', () => {
      if (!confirm('¿Descartar los cambios del editor?')) return;
      try {
        localStorage.removeItem(clave);
      } catch {
        mensaje = 'No se pudo borrar el borrador.';
        render();
        return;
      }
      location.reload();
    });
  }

  return {
    seleccionado: () => seleccion,
    alClickPanorama(yaw, pitch) {
      const h = hotspot();
      if (moviendo && h) {
        h.yaw = yaw;
        h.pitch = pitch;
        moviendo = false;
        guardar();
        ctx.repintar();
        render();
        return;
      }
      seleccion = null;
      moviendo = false;
      nuevo = { yaw, pitch };
      mensaje = '';
      ctx.repintar();
      render();
    },
    alSeleccionar(id) {
      seleccion = id;
      moviendo = false;
      nuevo = null;
      mensaje = '';
      ctx.repintar();
      render();
    },
    alCambiarAmbiente() {
      seleccion = null;
      moviendo = false;
      nuevo = null;
      mensaje = '';
      render();
    },
    render,
  };
}
