import '@photo-sphere-viewer/core/index.css';
import '@photo-sphere-viewer/markers-plugin/index.css';
import './styles/app.css';
import { Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import { VisibleRangePlugin } from '@photo-sphere-viewer/visible-range-plugin';
import { GyroscopePlugin } from '@photo-sphere-viewer/gyroscope-plugin';
import { validarPropiedad, panoDataFlat, fovMaximo, esc, huella } from './modelo.js';
import { iniciarEditor } from './editor.js';

const $ = (sel) => document.querySelector(sel);
const rad2deg = (r) => (r * 180) / Math.PI;
const deg2rad = (d) => (d * Math.PI) / 180;
const r1 = (n) => Math.round(n * 10) / 10;
const normYaw = (y) => ((((y + 180) % 360) + 360) % 360) - 180;

const params = new URLSearchParams(location.search);
const slugCrudo = params.get('p') || 'campo-chico-duplex';
const slugValido = /^[a-z0-9-]+$/.test(slugCrudo);
const slug = slugValido ? slugCrudo : 'campo-chico-duplex';
const modoEditor = params.get('edit') === '1';
const base = `properties/${slug}/`;
const claveBorrador = `visor-recorridos:${slug}`;

// Mismo corte que el CSS: en mobile el editor va encima de la barra de ambientes.
const mqMobile = matchMedia('(max-width: 900px)');

const estado = {
  prop: null,
  original: null, // property.json tal como vino del servidor
  roomId: null,
  dimsFlat: null,
  viewer: null,
  markers: null,
  vr: null,
  gyro: null,
  busy: false,
  editor: null,
  avisos: [], // avisos de carga que muestra el panel del editor
  borrador: false, // la escena usa el borrador local
  desactualizado: false, // el property.json cambió desde que se armó el borrador
  huellaOriginal: null,
  huellaBorrador: null, // huella del property.json sobre la que está armado el borrador
};

// Tamaño de imagen: mobile en pantallas chicas (celulares y tablets en vertical).
const esMobile = () => Math.min(screen.width, screen.height) <= 900;

const roomDe = (id) => estado.prop.rooms.find((r) => r.id === id);
const urlPano = (room) => `${base}${room.panorama}-${esMobile() ? 'mobile' : 'desktop'}.webp`;
const hotspotHacia = (room, target) => room?.hotspots.find((h) => h.target === target);

// Lee el ambiente del hash (#id). Un hash mal codificado se ignora.
function leerHash() {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return '';
  }
}

let timerMensaje = null;
function mostrarMensaje(texto, fatal = false) {
  const el = $('#estado');
  clearTimeout(timerMensaje);
  el.textContent = texto;
  el.hidden = false;
  el.classList.toggle('fatal', fatal);
  if (!fatal) timerMensaje = setTimeout(() => (el.hidden = true), 4000);
}

// Lee el property.json del servidor, lo valida y devuelve también su huella.
async function leerOriginal() {
  const res = await fetch(`${base}property.json`);
  if (!res.ok) throw new Error(`No se encontró la propiedad "${slug}" (HTTP ${res.status}).`);
  const texto = await res.text();
  let prop;
  try {
    prop = JSON.parse(texto);
  } catch {
    throw new Error(`El property.json de "${slug}" no es JSON válido.`);
  }
  const errores = validarPropiedad(prop);
  if (errores.length) throw new Error(`property.json tiene errores:\n• ${errores.join('\n• ')}`);
  return { prop, huella: huella(texto) };
}

// Lee el borrador del editor. Si no se puede leer, devuelve null y deja un aviso.
// Un borrador con errores de validación se carga igual: el panel los lista.
function leerBorrador() {
  let crudo;
  try {
    crudo = localStorage.getItem(claveBorrador);
  } catch {
    return null;
  }
  if (!crudo) return null;
  let guardado;
  try {
    guardado = JSON.parse(crudo);
  } catch {
    estado.avisos.push('El borrador local está dañado y no se usó. Se cargó property.json.');
    return null;
  }
  // Formato actual: { huella, prop }. Los borradores viejos son el property.json suelto.
  const conFormato = Boolean(guardado?.prop && typeof guardado.prop === 'object');
  const prop = conFormato ? guardado.prop : guardado;
  if (!prop || typeof prop !== 'object' || Array.isArray(prop)) {
    estado.avisos.push('El borrador local no tiene un formato válido y no se usó. Se cargó property.json.');
    return null;
  }
  // Sin huella (borrador del formato viejo) cuenta como cambiado: el aviso queda hasta que el usuario lo acepte.
  estado.huellaBorrador = conFormato ? (guardado.huella ?? null) : null;
  estado.desactualizado = estado.huellaBorrador !== estado.huellaOriginal;
  return prop;
}

async function cargarPropiedad() {
  const { prop, huella: h } = await leerOriginal();
  estado.original = prop;
  estado.huellaOriginal = h;
  estado.huellaBorrador = h;
  if (!modoEditor) return prop;
  const borrador = leerBorrador();
  if (!borrador) return prop;
  estado.borrador = true;
  return borrador;
}

function cargarImagen(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`no se pudo cargar ${url}`));
    img.src = url;
  });
}

// Devuelve la URL de la panorámica y, para fotos planas, el panoData calculado con el tamaño real.
async function datosPano(room) {
  const url = urlPano(room);
  if (room.type !== 'flat') return { url, panoData: undefined, w: undefined, h: undefined };
  const img = await cargarImagen(url);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  return { url, panoData: panoDataFlat(room.hfov, w, h), w, h };
}

// Límites de zoom para un ambiente. En una foto plana, el maxFov evita ver el negro alrededor.
function limitesFov(room, w, h) {
  if (room?.type !== 'flat' || !w) return { maxFov: 90, minFov: 30 };
  const el = $('#viewer');
  const maxFov = fovMaximo(room.hfov, w, h, el.clientWidth / el.clientHeight);
  return { maxFov, minFov: Math.max(1, Math.min(30, maxFov - 5)) };
}

// Aplica los límites del ambiente actual. setOptions no recalcula el FOV actual: se reaplica el zoom
// (0 = vista más abierta permitida). zoom() no hace nada si el nivel no cambia: se mueve un punto y se vuelve.
function ajustarFov(reiniciarZoom = false) {
  const room = roomDe(estado.roomId);
  if (!estado.viewer || !room) return;
  estado.viewer.setOptions(limitesFov(room, estado.dimsFlat?.w, estado.dimsFlat?.h));
  if (!(room.type === 'flat' && estado.dimsFlat)) {
    if (reiniciarZoom) estado.viewer.zoom(0);
    return;
  }
  const nivel = reiniciarZoom ? 0 : estado.viewer.getZoomLevel();
  estado.viewer.zoom(nivel === 0 ? 1 : nivel - 1);
  estado.viewer.zoom(nivel);
}

function pintarCabecera() {
  const p = estado.prop;
  const c = p.branding.colors;
  document.title = p.title;
  const st = document.documentElement.style;
  st.setProperty('--color-primary', c.primary);
  st.setProperty('--color-on-primary', c.onPrimary);
  st.setProperty('--color-surface', c.surface);
  st.setProperty('--color-on-surface', c.onSurface);
  $('#logo').src = `${base}${p.branding.logo}`;
  $('#logo').alt = p.branding.name;
  $('#titulo').textContent = p.title;
  $('#subtitulo').textContent = p.subtitle;
  $('#precio').textContent = p.price;
  $('#sep').hidden = !(p.subtitle && p.price);
}

function pintarAmbientes() {
  const ul = $('#lista-ambientes');
  ul.replaceChildren();
  for (const room of estado.prop.rooms) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = room.name;
    b.setAttribute('aria-current', String(room.id === estado.roomId));
    b.addEventListener('click', () => irA(room.id));
    li.append(b);
    ul.append(li);
  }
  // En mobile la lista es una barra horizontal: que el ambiente actual quede a la vista.
  ul.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function pintarHotspots() {
  const room = roomDe(estado.roomId);
  const seleccion = estado.editor ? estado.editor.seleccionado() : null;
  estado.markers.clearMarkers();
  for (const h of room.hotspots) {
    const clase = seleccion === h.id ? 'hs hs-sel' : 'hs';
    estado.markers.addMarker({
      id: h.id,
      position: { yaw: deg2rad(h.yaw), pitch: deg2rad(h.pitch) },
      anchor: 'center center',
      html: `<div class="${clase}"><span class="hs-punto"></span><span class="hs-etiqueta">${esc(h.label)}</span></div>`,
    });
  }
}

function precargar(room) {
  for (const h of room.hotspots) {
    const vecino = roomDe(h.target);
    if (vecino) new Image().src = urlPano(vecino);
  }
}

function alSeleccionarMarcador(id) {
  if (estado.busy) return;
  if (estado.editor) {
    estado.editor.alSeleccionar(id);
    return;
  }
  const destino = roomDe(estado.roomId).hotspots.find((x) => x.id === id);
  if (destino) irA(destino.target, { desde: destino });
}

function alClickVisor({ data }) {
  if (estado.busy || data.rightclick || data.marker || !estado.editor) return;
  estado.editor.alClickPanorama(r1(normYaw(rad2deg(data.yaw))), r1(rad2deg(data.pitch)));
}

// En mobile el panel del editor va encima de la barra de ambientes: se usa el alto real de la barra.
function medirBarra() {
  const alto = mqMobile.matches ? $('#ambientes').offsetHeight : 0;
  document.documentElement.style.setProperty('--alto-barra', `${alto}px`);
}

// Un borrador que el visor no puede mostrar (algo que haría fallar el arranque). Devuelve el motivo o null.
// Lo que no rompe el arranque (un ambiente sin hotspots, uno inalcanzable, una etiqueta vacía) se carga con advertencia.
function borradorRompe(prop) {
  if (!Array.isArray(prop.rooms) || prop.rooms.length === 0) return 'no tiene ambientes';
  const ids = new Set(prop.rooms.map((r) => r?.id));
  if (!ids.has(prop.startRoom)) return `el ambiente de inicio "${prop.startRoom}" no existe`;
  for (const r of prop.rooms) {
    if (!r || typeof r !== 'object') return 'hay un ambiente que no es un objeto';
    if (typeof r.id !== 'string') return 'hay un ambiente sin id';
    const ref = `el ambiente "${r.id}"`;
    if (typeof r.panorama !== 'string') return `${ref} no tiene panorama`;
    if (r.type !== 'flat' && r.type !== 'equirectangular') return `${ref} tiene un tipo inválido`;
    if (r.type === 'flat' && (typeof r.hfov !== 'number' || r.hfov < 10 || r.hfov > 170)) {
      return `${ref} tiene un hfov inválido`;
    }
    if (typeof r.initialView?.yaw !== 'number' || typeof r.initialView?.pitch !== 'number') {
      return `${ref} no tiene vista inicial`;
    }
    if (!Array.isArray(r.hotspots)) return `${ref} no tiene lista de hotspots`;
    const idsHotspot = new Set();
    for (const h of r.hotspots) {
      if (!h || typeof h !== 'object') return `${ref} tiene un hotspot inválido`;
      if (typeof h.id !== 'string' || idsHotspot.has(h.id)) return `${ref} tiene un hotspot con id repetido o inválido`;
      idsHotspot.add(h.id);
      if (typeof h.yaw !== 'number' || typeof h.pitch !== 'number') return `${ref} tiene un hotspot sin posición`;
      if (!ids.has(h.target)) return `un hotspot apunta a un ambiente que no existe ("${h.target}")`;
    }
  }
  return null;
}

// Todo lo que puede fallar antes de crear el visor. Si falla con un borrador, iniciar() cae al original.
async function prepararEscena(prop) {
  estado.prop = prop;
  if (estado.borrador) {
    const motivo = borradorRompe(prop);
    if (motivo) throw new Error(motivo);
  }
  pintarCabecera();
  const desdeHash = leerHash();
  const inicio = roomDe(desdeHash) ? desdeHash : prop.startRoom;
  const room = roomDe(inicio);
  if (!room) throw new Error(`no existe el ambiente de inicio "${inicio}"`);
  const datos = await datosPano(room);
  return { inicio, room, datos };
}

function sincronizarGiro() {
  $('#btn-gyro').setAttribute('aria-pressed', String(estado.gyro.isEnabled()));
}

// Cambio de ambiente: primero la cámara va al hotspot, después se carga la nueva panorámica con fade.
async function irA(roomId, { desde = null } = {}) {
  const destino = roomDe(roomId);
  if (!destino || estado.busy || roomId === estado.roomId) return;
  estado.busy = true;
  document.body.classList.add('transicion');
  const giroActivo = estado.gyro.isEnabled();
  try {
    const actual = roomDe(estado.roomId);
    const salto = desde ?? hotspotHacia(actual, roomId);
    // La foto del destino se carga mientras la cámara se acerca al hotspot.
    const pDatos = datosPano(destino);
    pDatos.catch(() => {});
    if (salto) {
      try {
        await estado.viewer.animate({
          yaw: deg2rad(salto.yaw),
          pitch: deg2rad(salto.pitch),
          zoom: 60,
          speed: 500,
        });
      } catch {
        /* la animación es opcional */
      }
    }
    const datos = await pDatos;
    // Los límites del destino se aplican antes de cambiar la foto: el zoom 0 del cambio ya los usa.
    estado.viewer.setOptions(limitesFov(destino, datos.w, datos.h));
    const cargada = await estado.viewer.setPanorama(datos.url, {
      ...(datos.panoData ? { panoData: datos.panoData } : {}),
      position: { yaw: deg2rad(destino.initialView.yaw), pitch: deg2rad(destino.initialView.pitch) },
      zoom: 0,
      transition: { speed: 600, rotation: false, effect: 'fade' },
    });
    if (!cargada) throw new Error('la foto no se cargó');
    estado.roomId = roomId;
    estado.dimsFlat = datos.w ? { w: datos.w, h: datos.h } : null;
    history.replaceState(null, '', `#${encodeURIComponent(roomId)}`);
    pintarHotspots();
    pintarAmbientes();
    precargar(destino);
    estado.editor?.alCambiarAmbiente();
  } catch (e) {
    mostrarMensaje(`No se pudo cambiar de ambiente: ${e.message}`);
    // Se sigue viendo estado.roomId: la cámara vuelve a sus límites y la lista y el hash quedan en ese ambiente.
    ajustarFov(true);
    history.replaceState(null, '', `#${encodeURIComponent(estado.roomId)}`);
    pintarHotspots();
    pintarAmbientes();
  } finally {
    estado.busy = false;
    document.body.classList.remove('transicion');
    // animate() y setPanorama() apagan el giroscopio: si estaba encendido, se vuelve a encender.
    if (giroActivo && !estado.gyro.isEnabled()) estado.gyro.start().catch(() => {});
    sincronizarGiro();
  }
}

function iniciarGiroscopio() {
  const btn = $('#btn-gyro');
  // Solo en dispositivos táctiles: en una computadora el botón no tiene sentido.
  if (typeof DeviceOrientationEvent === 'undefined' || !matchMedia('(pointer: coarse)').matches) return;
  btn.hidden = false;
  // El plugin avisa cuando se enciende o apaga, también cuando PSV lo apaga al animar o cambiar de foto.
  estado.gyro.addEventListener('gyroscope-updated', () => sincronizarGiro());
  btn.addEventListener('click', async () => {
    try {
      if (estado.gyro.isEnabled()) {
        estado.gyro.stop();
        return;
      }
      // iOS exige pedir el permiso dentro del gesto del usuario, antes de cualquier await.
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const respuesta = await DeviceOrientationEvent.requestPermission();
        if (respuesta !== 'granted') throw new Error('permiso denegado');
      }
      await estado.gyro.start();
    } catch {
      mostrarMensaje('No se pudo activar el giroscopio. Necesita HTTPS y permiso de movimiento del dispositivo.');
    } finally {
      sincronizarGiro();
    }
  });
}

async function iniciar() {
  if (!slugValido) {
    mostrarMensaje(`El parámetro ?p= "${slugCrudo}" no es válido (solo minúsculas, números y guiones).`, true);
    return;
  }
  let prop;
  try {
    prop = await cargarPropiedad();
  } catch (e) {
    mostrarMensaje(e.message, true);
    return;
  }

  let escena;
  try {
    escena = await prepararEscena(prop);
  } catch (e) {
    if (!estado.borrador) {
      mostrarMensaje(`No se pudo cargar el primer ambiente: ${e.message}`, true);
      return;
    }
    // El borrador no se puede mostrar: se usa el property.json original y se avisa en el editor.
    estado.avisos.push(`El borrador local no se pudo usar (${e.message}). Se cargó property.json.`);
    estado.borrador = false;
    estado.desactualizado = false;
    estado.huellaBorrador = estado.huellaOriginal;
    try {
      escena = await prepararEscena(estado.original);
    } catch (e2) {
      mostrarMensaje(`No se pudo cargar el primer ambiente: ${e2.message}`, true);
      return;
    }
  }
  const { inicio, room, datos } = escena;
  estado.roomId = inicio;
  estado.dimsFlat = datos.w ? { w: datos.w, h: datos.h } : null;

  const lim = limitesFov(room, datos.w, datos.h);
  estado.viewer = new Viewer({
    container: $('#viewer'),
    panorama: datos.url,
    ...(datos.panoData ? { panoData: datos.panoData } : {}),
    defaultYaw: deg2rad(room.initialView.yaw),
    defaultPitch: deg2rad(room.initialView.pitch),
    defaultZoomLvl: 0,
    maxFov: lim.maxFov,
    minFov: lim.minFov,
    navbar: false,
    plugins: [[MarkersPlugin, {}], [VisibleRangePlugin, { usePanoData: true }], [GyroscopePlugin, {}]],
  });
  estado.markers = estado.viewer.getPlugin(MarkersPlugin);
  estado.vr = estado.viewer.getPlugin(VisibleRangePlugin);
  estado.gyro = estado.viewer.getPlugin(GyroscopePlugin);
  estado.markers.addEventListener('select-marker', ({ marker }) => alSeleccionarMarcador(marker.id));
  estado.viewer.addEventListener('click', alClickVisor);
  window.addEventListener('resize', () => ajustarFov());
  window.addEventListener('hashchange', () => {
    const id = leerHash();
    if (roomDe(id)) irA(id);
  });
  mqMobile.addEventListener('change', (e) => {
    // Al pasar a mobile la lista es una barra fija: no puede quedar escondida.
    if (e.matches) $('#ambientes').classList.remove('oculto');
    medirBarra();
  });
  if ('ResizeObserver' in window) new ResizeObserver(medirBarra).observe($('#ambientes'));
  medirBarra();

  if (modoEditor) {
    estado.editor = iniciarEditor({
      slug,
      prop: estado.prop,
      roomActual: () => roomDe(estado.roomId),
      repintar: () => pintarHotspots(),
      posicion: () => {
        const p = estado.viewer.getPosition();
        return { yaw: r1(normYaw(rad2deg(p.yaw))), pitch: r1(rad2deg(p.pitch)) };
      },
      avisos: () => estado.avisos,
      borrador: () => estado.borrador,
      desactualizado: () => estado.desactualizado,
      huella: () => estado.huellaBorrador,
      seguirBorrador: () => {
        estado.huellaBorrador = estado.huellaOriginal;
        estado.desactualizado = false;
      },
    });
    estado.editor.render();
  }

  estado.viewer.addEventListener('ready', () => ajustarFov(true), { once: true });
  pintarHotspots();
  pintarAmbientes();
  precargar(room);
  iniciarGiroscopio();

  $('#btn-ambientes').addEventListener('click', (e) => {
    const aside = $('#ambientes');
    aside.classList.toggle('oculto');
    e.currentTarget.setAttribute('aria-expanded', String(!aside.classList.contains('oculto')));
  });
}

if (import.meta.env.DEV) window.__visor = estado;
iniciar();
