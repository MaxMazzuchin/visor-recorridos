# Visor de recorridos virtuales

Visor web para mostrar recorridos de propiedades. Hecho con Vite (JavaScript puro) y Photo Sphere Viewer v5. Esta demo usa fotos planas (`type: "flat"`), no 360 reales: con 360 reales se usa `type: "equirectangular"` (ver más abajo).

## Cómo agregar una propiedad

1. Creá la carpeta `fuentes/<slug>/` y copiá ahí las fotos originales. El campo `source` de cada ambiente es relativo a esa carpeta.
2. Creá `public/properties/<slug>/property.json` (ver formato abajo) y el logo en la misma carpeta.
3. Generá las panorámicas: `npm run optimizar -- <slug>`. Usá `--force` para regenerar todo.
4. Validá: `npm run validar -- <slug>`.
5. Abrí `http://localhost:5173/?p=<slug>`.

## Scripts

- `npm run dev`: servidor de desarrollo en el puerto 5173. Usa `--strictPort`: si el puerto está ocupado, falla en vez de cambiar de puerto.
- `npm run dev:https`: igual que `dev`, con HTTPS (certificado autofirmado: el navegador pide confirmar).
- `npm run build`: genera `dist/` con rutas relativas.
- `npm run preview`: sirve `dist/` para revisar la build.
- `npm run optimizar -- <slug>`: genera los webp de `pano/`. Usa el manifiesto `pano/.optimizar.json` y saltea lo que no cambió desde la última corrida. `--force` regenera todo. En `flat`, las versiones mobile y desktop van hasta 1600 px de ancho: en un celular vertical se ve una porción chica de la foto.
- `npm run validar -- <slug>`: valida el JSON, que exista el logo y que estén los dos webp de cada ambiente.

## Formato de `property.json`

- `id`, `title`, `subtitle` y `price`: textos.
- `branding`: `name`, `logo` (archivo dentro de la carpeta de la propiedad) y `colors` con `primary`, `onPrimary`, `surface` y `onSurface`. Todos son obligatorios.
- `startRoom`: id del ambiente con el que arranca el visor. Si la URL trae `#<id>` y ese ambiente existe, arranca ahí; si no, arranca en `startRoom`.
- `rooms`: lista de ambientes. Cada uno tiene:
  - `id`: único.
  - `name`: el nombre que se muestra en la lista.
  - `type`: `"flat"` o `"equirectangular"`.
  - `hfov`: solo en `flat`, campo de visión horizontal estimado, entre 10 y 170 grados. Con `equirectangular` no va.
  - `source`: archivo original, relativo a `fuentes/<slug>/`.
  - `panorama`: ruta base, sin sufijo. El visor carga `<panorama>-desktop.webp` o `<panorama>-mobile.webp`, según el lado menor de la pantalla sea mayor o no a 900 px.
  - `initialView`: `yaw` y `pitch` con que se ve el ambiente al entrar.
  - `hotspots`: lista de flechas o puntos para ir a otro ambiente. Cada uno tiene `id` (único dentro del ambiente), `target` (id de otro ambiente), `label`, `yaw` y `pitch`.

Reglas: `yaw` y `pitch` van en grados. Yaw 0 es el centro de la foto, positivo a la derecha. Pitch positivo es hacia arriba. Un hotspot no puede apuntar al mismo ambiente. Cada ambiente tiene que ser alcanzable desde `startRoom` y tener al menos un hotspot. `npm run validar` lo verifica.

Ejemplo: dos ambientes enlazados entre sí, con `branding` completo. Pasa la validación del JSON (no incluye las fotos, que `npm run validar` chequea aparte):

```json
{
  "id": "demo-dos-ambientes",
  "title": "Demo de dos ambientes",
  "subtitle": "Departamento de ejemplo",
  "price": "USD 100.000",
  "branding": {
    "name": "Inmobiliaria de ejemplo",
    "logo": "logo.png",
    "colors": { "primary": "#5a0028", "onPrimary": "#ffffff", "surface": "#1f1d1d", "onSurface": "#f4f2ef" }
  },
  "startRoom": "living",
  "rooms": [
    {
      "id": "living",
      "name": "Living comedor",
      "type": "flat",
      "hfov": 90,
      "source": "22.png",
      "panorama": "pano/living",
      "initialView": { "yaw": 0, "pitch": 0 },
      "hotspots": [{ "id": "h1", "target": "cocina", "label": "Cocina", "yaw": 30, "pitch": -5 }]
    },
    {
      "id": "cocina",
      "name": "Cocina",
      "type": "flat",
      "hfov": 90,
      "source": "23.png",
      "panorama": "pano/cocina",
      "initialView": { "yaw": 0, "pitch": 0 },
      "hotspots": [{ "id": "h1", "target": "living", "label": "Living comedor", "yaw": -30, "pitch": -5 }]
    }
  ]
}
```

## Fotos planas y 360

Esta demo usa fotos planas (`type: "flat"`), que llevan `hfov`. Para 360 reales se usa `type: "equirectangular"`, que no lleva `hfov`.

## Modo editor

Se activa con `?edit=1` (por ejemplo, `http://localhost:5173/?p=<slug>&edit=1`). Tocá la panorámica para crear un hotspot en ese punto, eligiendo destino y etiqueta, o tocá un hotspot para editarlo, moverlo o borrarlo. Para cambiar de ambiente se usa la lista de ambientes.

El borrador se guarda en el navegador, por propiedad, y mientras exista reemplaza a `property.json`.

- «Descargar JSON» o «Copiar JSON» exportan el `property.json` listo para reemplazar el original. «Copiar JSON» usa el portapapeles; si el navegador no lo permite (por ejemplo, sin HTTPS), avisa y hay que usar «Descargar JSON».
- «Fijar vista inicial» guarda la posición actual de la cámara como `initialView` del ambiente.
- «Descartar cambios» borra el borrador y recarga: vuelve a verse el `property.json` original. Usalo cuando quieras volver atrás; «Fijar vista inicial» solo cambia el ángulo de entrada a un ambiente.

Avisos del panel:

- **Borrador con errores:** el borrador se carga igual y el panel lista los errores de validación (por ejemplo, un ambiente que quedó sin hotspots). Exportar con errores es posible, pero el panel avisa. Si el borrador tiene un hotspot que apunta a un ambiente inexistente, o no se puede mostrar, el visor usa el `property.json` original y lo avisa.
- **«El property.json cambió desde tu borrador»:** el borrador se armó sobre otra versión del archivo. «Usar el archivo» descarta el borrador y recarga. «Seguir con el borrador» lo mantiene y el aviso se va; cualquier cambio posterior también lo registra.
- **«Usando borrador local»:** aparece siempre que el visor muestra el borrador.
- Si el navegador no deja guardar (almacenamiento lleno o bloqueado), el panel lo avisa.

## Giroscopio y HTTPS

El botón «Giroscopio» aparece solo en dispositivos táctiles. Necesita HTTPS, tanto en iOS como en Android: sin HTTPS el navegador no da acceso a los sensores. En iOS además pide permiso de movimiento al tocar el botón. Para probar desde un celular, usá `npm run dev:https`.

Al cambiar de ambiente el giroscopio se apaga y, si estaba encendido, vuelve a encenderse cuando termina la transición.

## Ambientes en pantalla

- En escritorio, la lista de ambientes es un panel a la izquierda, que se muestra u oculta con el botón «Ambientes».
- En pantallas de hasta 900 px, la lista es una barra fija abajo, con scroll horizontal. El panel del editor se ubica encima de esa barra.
