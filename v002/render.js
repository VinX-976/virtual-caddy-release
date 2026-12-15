// Same EPSG:3857 rotation and native pixel-centre conventions as CS-008.
const MERCATOR = 6378137, GROUND = 6371008.8;
export function nativePosition(d, source, u, v, scale) {
  const a = d.angle * Math.PI / 180, x = u * scale - d.width / 2, y = d.height / 2 - v * scale;
  let worldX = d.centre_x + x * Math.cos(a) + y * Math.sin(a);
  let worldY = d.centre_y - x * Math.sin(a) + y * Math.cos(a);
  if (source.correction) {
    const c = source.correction;
    worldX -= c.east * MERCATOR / (GROUND * Math.cos(c.anchor.lat * Math.PI / 180));
    const lat = 2 * Math.atan(Math.exp(worldY / MERCATOR)) - Math.PI / 2 - c.north / GROUND;
    worldY = MERCATOR * Math.log(Math.tan(Math.PI / 4 + lat / 2));
  }
  return [(worldX - source.origin.x) / source.resolution, (source.origin.y - worldY) / source.resolution];
}
export async function renderHole10(bundle) {
  const {course, entries, manifest} = bundle;
  const hole = course.holes.find(h => h.number === 10);
  if (!hole) throw Error('This experiment requires Hole 10.');
  const image = hole.imagery.find(i => i.source_id === hole.default_imagery_source_id);
  const source = course.imagery_sources.find(s => s.id === image.source_id);
  const d = hole.definition, scale = source.resolution;
  const width = Math.ceil(d.width / scale), height = Math.ceil(d.height / scale);
  if (width * height > 8000000 || width > 8192 || height > 8192) throw Error('Hole 10 exceeds the experiment canvas limit.');
  const tiles = new Map();
  for (const tile of image.tiles) {
    const name = `objects/${tile.object}.img`;
    const bitmap = await createImageBitmap(new Blob([entries.get(name).bytes], {type: manifest.files[name].media_type}));
    try {
      if (bitmap.width !== source.tile_size || bitmap.height !== source.tile_size) throw Error('Invalid native image dimensions.');
      const scratch = document.createElement('canvas'); scratch.width = bitmap.width; scratch.height = bitmap.height;
      const context = scratch.getContext('2d'); context.drawImage(bitmap, 0, 0);
      tiles.set(`${tile.row}/${tile.column}`, context.getImageData(0, 0, bitmap.width, bitmap.height).data);
    } finally { bitmap.close(); }
  }
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d'), pixels = context.createImageData(width, height), size = source.tile_size;
  let painted = 0;
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      const [x, y] = nativePosition(d, source, u + .5, v + .5, scale);
      const col = Math.floor(x / size), row = Math.floor(y / size), tile = tiles.get(`${row}/${col}`);
      if (!tile) continue;
      const offset = (Math.floor(y - row * size) * size + Math.floor(x - col * size)) * 4;
      pixels.data.set(tile.subarray(offset, offset + 4), (v * width + u) * 4); painted++;
    }
    if (v % 64 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!painted) throw Error('Hole 10 native imagery is empty.');
  context.putImageData(pixels, 0, 0);
  canvas.id = 'hole10'; canvas.setAttribute('aria-label', 'Hole 10, oriented Latest native imagery');
  return {canvas, source, width, height};
}
