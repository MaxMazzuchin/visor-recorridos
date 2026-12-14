// Modelo de datos del visor: validación, grafo de ambientes y cálculo de panoData.
// No usa el DOM: lo comparten el visor, el editor y scripts/validar.mjs.

const COLORES = ['primary', 'onPrimary', 'surface', 'onSurface'];
const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const esTexto = (v) => typeof v === 'string' && v.trim() !== '';

export function esc(texto) {
  return String(texto).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

// Ambientes alcanzables desde `inicio` siguiendo los hotspots (BFS).
export function alcanzablesDesde(prop, inicio) {
  const vistos = new Set([inicio]);
  const cola = [inicio];
  while (cola.length) {
    const id = cola.shift();
    const room = prop.rooms.find((r) => r?.id === id);
    if (!room || !Array.isArray(room.hotspots)) continue;
    for (const h of room.hotspots) {
      const destino = h?.target;
      if (!vistos.has(destino) && prop.rooms.some((r) => r?.id === destino)) {
        vistos.add(destino);
        cola.push(destino);
      }
    }
  }
  return vistos;
}

// Devuelve la lista de errores legibles (vacía si el JSON es válido).
export function validarPropiedad(prop) {
  const errores = [];
  const err = (mensaje) => errores.push(mensaje);
  if (!prop || typeof prop !== 'object' || Array.isArray(prop)) {
    return ['El JSON tiene que ser un objeto.'];
  }
  for (const campo of ['id', 'title', 'subtitle', 'price']) {
    if (typeof prop[campo] !== 'string') err(`Falta "${campo}" (texto).`);
  }
  if (!prop.branding || typeof prop.branding !== 'object') {
    err('Falta "branding".');
  } else {
    if (!esTexto(prop.branding.name)) err('Falta "branding.name".');
    if (!esTexto(prop.branding.logo)) err('Falta "branding.logo".');
    for (const c of COLORES) {
      if (!esTexto(prop.branding.colors?.[c])) err(`Falta "branding.colors.${c}".`);
    }
  }
  if (!Array.isArray(prop.rooms) || prop.rooms.length === 0) {
    err('"rooms" tiene que ser una lista con al menos un ambiente.');
    return errores;
  }

  const ids = new Set();
  for (const r of prop.rooms) {
    if (!esTexto(r?.id)) {
      err('Hay un ambiente sin "id".');
      continue;
    }
    if (ids.has(r.id)) err(`El ambiente "${r.id}" está repetido.`);
    ids.add(r.id);
  }
  if (!ids.has(prop.startRoom)) {
    err(`"startRoom" (${prop.startRoom}) no existe entre los ambientes.`);
  }

  for (const r of prop.rooms) {
    if (!esTexto(r?.id)) continue;
    const ref = `El ambiente "${r.id}"`;
    if (!esTexto(r.name)) err(`${ref} no tiene "name".`);
    if (r.type !== 'flat' && r.type !== 'equirectangular') {
      err(`${ref}: "type" tiene que ser "flat" o "equirectangular".`);
    }
    if (r.type === 'flat' && (!esNumero(r.hfov) || r.hfov < 10 || r.hfov > 170)) {
      err(`${ref}: "hfov" tiene que ser un número entre 10 y 170.`);
    }
    if (!esTexto(r.panorama)) err(`${ref} no tiene "panorama" (ruta base, sin sufijo).`);
    if (!esTexto(r.source)) err(`${ref} no tiene "source".`);
    if (!esNumero(r.initialView?.yaw) || !esNumero(r.initialView?.pitch)) {
      err(`${ref}: "initialView" necesita yaw y pitch numéricos.`);
    }
    if (!Array.isArray(r.hotspots)) {
      err(`${ref}: "hotspots" tiene que ser una lista.`);
      continue;
    }
    if (r.hotspots.length === 0) err(`${ref} no tiene ningún hotspot.`);
    const idsHotspot = new Set();
    for (const h of r.hotspots) {
      if (!esTexto(h?.id)) {
        err(`${ref}: hay un hotspot sin "id".`);
        continue;
      }
      const refH = `${ref}, hotspot "${h.id}"`;
      if (idsHotspot.has(h.id)) err(`${refH}: el id está repetido dentro del ambiente.`);
      idsHotspot.add(h.id);
      if (!esTexto(h.label)) err(`${refH}: falta "label".`);
      if (!esNumero(h.yaw) || !esNumero(h.pitch)) err(`${refH}: yaw y pitch tienen que ser numéricos.`);
      if (!ids.has(h.target)) err(`${refH}: el destino "${h.target}" no existe.`);
      else if (h.target === r.id) err(`${refH}: apunta al mismo ambiente.`);
    }
  }

  if (ids.has(prop.startRoom)) {
    const alcanzables = alcanzablesDesde(prop, prop.startRoom);
    for (const r of prop.rooms) {
      if (esTexto(r?.id) && !alcanzables.has(r.id)) {
        err(`El ambiente "${r.id}" no es alcanzable desde "${prop.startRoom}".`);
      }
    }
  }
  return errores;
}

// panoData de PSV para una foto plana (flat) de w×h px con campo de visión hfov (grados).
export function panoDataFlat(hfov, w, h) {
  const fullWidth = Math.round((w * 360) / hfov);
  const fullHeight = Math.round(fullWidth / 2);
  const croppedHeight = Math.min(h, fullHeight);
  return {
    fullWidth,
    fullHeight,
    croppedWidth: w,
    croppedHeight,
    croppedX: Math.round((fullWidth - w) / 2),
    croppedY: Math.round((fullHeight - croppedHeight) / 2),
  };
}

// Zoom máximo (FOV vertical, grados) para que la foto llene la pantalla sin negro.
// En la esfera, la foto ocupa hfov grados de ancho y hfov·h/w de alto (mismos grados por píxel).
// El FOV vertical de la cámara no puede pasar el alto de la foto, y el horizontal que resulta
// del aspecto de la pantalla no puede pasar su ancho. Margen chico por redondeos.
export function fovMaximo(hfov, w, h, aspectoVisor) {
  const rad = (g) => (g * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const altoFoto = (hfov * h) / w;
  const porAncho = 2 * deg(Math.atan(Math.tan(rad(hfov) / 2) / aspectoVisor));
  return Math.min(altoFoto, porAncho) * 0.97;
}

// Huella simple (FNV-1a de 32 bits) del texto de property.json: sirve para saber si cambió desde el borrador.
export function huella(texto) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}
