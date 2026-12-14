// Genera las panorámicas webp (desktop y mobile) de una propiedad a partir de fuentes/<slug>/.
// Uso: npm run optimizar -- <slug> [--force]
// Guarda un manifiesto en public/properties/<slug>/pano/.optimizar.json para saltear lo que no cambió.
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const forzar = args.includes('--force');
const slug = args.find((a) => !a.startsWith('--'));
if (!slug) {
  console.error('Uso: npm run optimizar -- <slug> [--force]');
  process.exit(1);
}

const CALIDAD = 80;
// Flat: el mobile usa el mismo ancho que desktop (1600 px, sin agrandar). Con 1280 se ve borroso
// en celular vertical. Si hace falta aligerar, volver a 1280 (ver README).
const MOBILE_FLAT = 1600;
// Anchos máximos por tipo; nunca se agranda (withoutEnlargement).
const anchos = {
  equirectangular: { desktop: 4096, mobile: 2048 },
  flat: { desktop: 2560, mobile: MOBILE_FLAT },
};

const dirPropiedad = path.join(raiz, 'public', 'properties', slug);
const prop = JSON.parse(await fs.readFile(path.join(dirPropiedad, 'property.json'), 'utf8'));
const dirPano = path.join(dirPropiedad, 'pano');
const rutaManifiesto = path.join(dirPano, '.optimizar.json');
let manifiestoPrevio = {};
try {
  manifiestoPrevio = JSON.parse(await fs.readFile(rutaManifiesto, 'utf8'));
} catch {
  /* sin manifiesto: se genera todo */
}

const filas = [];
const manifiesto = {};
let fallos = 0;
for (const room of prop.rooms) {
  for (const variante of ['desktop', 'mobile']) {
    const archivo = `${room.panorama}-${variante}.webp`;
    const destino = path.join(dirPropiedad, archivo);
    try {
      const origen = path.join(raiz, 'fuentes', slug, room.source);
      const statOrigen = await fs.stat(origen);
      const tipo = anchos[room.type];
      if (!tipo) throw new Error(`tipo de ambiente desconocido: ${room.type}`);
      const ancho = tipo[variante];
      const clave = { source: room.source, mtime: statOrigen.mtimeMs, size: statOrigen.size, ancho, calidad: CALIDAD };
      const existente = await fs.stat(destino).catch(() => null);
      const previo = manifiestoPrevio[archivo];

      if (!forzar && existente && previo && JSON.stringify(previo.clave) === JSON.stringify(clave)) {
        const meta = await sharp(destino).metadata();
        filas.push({ archivo, ancho: meta.width, alto: meta.height, KB: +(existente.size / 1024).toFixed(1), estado: 'sin cambios' });
        manifiesto[archivo] = previo;
        continue;
      }

      await fs.mkdir(path.dirname(destino), { recursive: true });
      const tmp = `${destino}.tmp`;
      const info = await sharp(origen)
        .rotate()
        .resize({ width: ancho, withoutEnlargement: true })
        .webp({ quality: CALIDAD })
        .toFile(tmp);
      await fs.rename(tmp, destino);
      manifiesto[archivo] = { clave };
      filas.push({ archivo, ancho: info.width, alto: info.height, KB: +(info.size / 1024).toFixed(1), estado: 'generado' });
    } catch (e) {
      fallos++;
      await fs.rm(`${destino}.tmp`, { force: true }).catch(() => {});
      filas.push({ archivo, ancho: '-', alto: '-', KB: '-', estado: `error: ${e.message}` });
    }
  }
}

await fs.mkdir(dirPano, { recursive: true });
await fs.writeFile(rutaManifiesto, `${JSON.stringify(manifiesto, null, 2)}\n`);
console.table(filas);
console.log(`${filas.length} archivos (${prop.rooms.length} ambientes × 2). Errores: ${fallos}.`);
if (fallos) process.exit(1);
