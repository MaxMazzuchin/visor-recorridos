// Valida property.json y comprueba que existan el logo y las panorámicas webp.
// Uso: npm run validar -- [slug]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validarPropiedad, alcanzablesDesde } from '../src/modelo.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slug = process.argv[2] || 'campo-chico-duplex';
const dir = path.join(raiz, 'public', 'properties', slug);

let prop;
try {
  prop = JSON.parse(fs.readFileSync(path.join(dir, 'property.json'), 'utf8'));
} catch (e) {
  console.error(`No se pudo leer property.json: ${e.message}`);
  process.exit(1);
}

const errores = validarPropiedad(prop);
const ambientes = Array.isArray(prop?.rooms) ? prop.rooms.filter((r) => r && typeof r === 'object') : [];
if (typeof prop?.branding?.logo === 'string' && !fs.existsSync(path.join(dir, prop.branding.logo))) {
  errores.push(`Falta el logo "${prop.branding.logo}".`);
}
for (const room of ambientes) {
  if (typeof room.panorama !== 'string') continue;
  for (const variante of ['desktop', 'mobile']) {
    const archivo = path.join(dir, `${room.panorama}-${variante}.webp`);
    if (!fs.existsSync(archivo)) errores.push(`Falta el archivo ${room.panorama}-${variante}.webp (ambiente "${room.id}").`);
  }
}

if (errores.length) {
  console.error('Validación FALLIDA:');
  for (const e of errores) console.error(`  • ${e}`);
  process.exit(1);
}

const alcanzables = alcanzablesDesde(prop, prop.startRoom);
const hotspots = ambientes.reduce((n, r) => n + (Array.isArray(r.hotspots) ? r.hotspots.length : 0), 0);
console.log(`OK: ${ambientes.length} ambientes, ${hotspots} hotspots, ${alcanzables.size} alcanzables desde "${prop.startRoom}", ${ambientes.length * 2} webp presentes.`);
