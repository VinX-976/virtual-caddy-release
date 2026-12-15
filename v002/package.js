import {validateGreen, greenLocation} from './green-validation.js';
// Browser reader for the existing CS-008 ZIP_STORED v1 contract; no new format.
export const MAX_ARCHIVE = 128 * 1024 * 1024;
const MAX_JSON = 32 * 1024 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const decoder = new TextDecoder('utf-8', {fatal: true});
export function requireValue(ok, message) { if (!ok) throw Error(message); }
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
}
export function zipEntries(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), length = bytes.length;
  const range = (offset, size) => requireValue(Number.isSafeInteger(offset) && offset >= 0 && size >= 0 && offset + size <= length, 'Truncated ZIP.');
  const u16 = p => { range(p, 2); return view.getUint16(p, true); };
  const u32 = p => { range(p, 4); return view.getUint32(p, true); };
  const u64 = p => { range(p, 8); const n = Number(view.getBigUint64(p, true)); requireValue(Number.isSafeInteger(n), 'ZIP64 size is too large.'); return n; };
  let end = -1;
  for (let p = length - 22; p >= Math.max(0, length - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === length) { end = p; break; }
  }
  requireValue(end >= 0, 'Invalid ZIP end record.');
  requireValue(u16(end + 4) === 0 && u16(end + 6) === 0 && u16(end + 8) === u16(end + 10), 'Split ZIP is unsupported.');
  let count = u16(end + 10), size = u32(end + 12), start = u32(end + 16), directoryEnd = end;
  if (count === 65535 || size === 0xffffffff || start === 0xffffffff) {
    requireValue(u32(end - 20) === 0x07064b50 && u32(end - 16) === 0 && u32(end - 4) === 1, 'Invalid ZIP64 locator.');
    const p = u64(end - 12);
    requireValue(u32(p) === 0x06064b50 && p + 12 + u64(p + 4) === end - 20 && u32(p + 16) === 0 && u32(p + 20) === 0 && u64(p + 24) === u64(p + 32), 'Invalid ZIP64 directory.');
    count = u64(p + 32); size = u64(p + 40); start = u64(p + 48); directoryEnd = p;
  }
  requireValue(count > 1 && count <= 10000 && start + size === directoryEnd, 'Unsupported ZIP directory.');
  const entries = new Map(), spans = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    requireValue(u32(cursor) === 0x02014b50, 'Invalid ZIP directory entry.');
    const flags = u16(cursor + 8), method = u16(cursor + 10), nameLength = u16(cursor + 28), extraLength = u16(cursor + 30), commentLength = u16(cursor + 32);
    requireValue((flags & ~0x800) === 0 && method === 0 && u16(cursor + 34) === 0, 'Only unencrypted ZIP_STORED is supported.');
    range(cursor, 46 + nameLength + extraLength + commentLength);
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength), name = decoder.decode(nameBytes);
    requireValue(name === 'manifest.json' || name === 'course.json' || /^objects\/[a-f0-9]{64}\.img$/.test(name), 'Unexpected ZIP path.');
    requireValue(!entries.has(name), 'Duplicate ZIP path.');
    let packed = u32(cursor + 20), unpacked = u32(cursor + 24), offset = u32(cursor + 42);
    const sentinel = [unpacked, packed, offset].map(n => n === 0xffffffff);
    if (sentinel.some(Boolean)) {
      let p = cursor + 46 + nameLength, found = false;
      const last = p + extraLength;
      while (p + 4 <= last) {
        const type = u16(p), size = u16(p + 2); requireValue(p + 4 + size <= last, 'Invalid ZIP extra field.');
        if (type === 1) {
          let q = p + 4; const values = [unpacked, packed, offset];
          for (let j = 0; j < 3; j++) if (sentinel[j]) { requireValue(q + 8 <= p + 4 + size, 'Incomplete ZIP64 entry.'); values[j] = u64(q); q += 8; }
          [unpacked, packed, offset] = values; found = true; break;
        }
        p += 4 + size;
      }
      requireValue(found, 'Missing ZIP64 entry sizes.');
    }
    requireValue(packed === unpacked && offset < start && u32(offset) === 0x04034b50, 'Invalid native object length.');
    requireValue(u16(offset + 6) === flags && u16(offset + 8) === method && u32(offset + 14) === u32(cursor + 16), 'Conflicting local ZIP header.');
    const localName = u16(offset + 26), localExtra = u16(offset + 28), dataOffset = offset + 30 + localName + localExtra;
    range(offset + 30, localName + localExtra);
    requireValue(decoder.decode(bytes.subarray(offset + 30, offset + 30 + localName)) === name && dataOffset + packed <= start, 'Conflicting ZIP path or range.');
    entries.set(name, {bytes: bytes.subarray(dataOffset, dataOffset + packed), crc: u32(cursor + 16)});
    spans.push([offset, dataOffset + packed]);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  requireValue(cursor === start + size, 'Invalid directory size.');
  spans.sort((a, b) => a[0] - b[0]);
  requireValue(spans[0][0] === 0 && spans.every((s, i) => s[1] === (spans[i + 1]?.[0] ?? start)), 'Overlapping or unexpected ZIP content.');
  return entries;
}
const crcTable = Array.from({length: 256}, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const finite = n => typeof n === 'number' && Number.isFinite(n);
const coordinate = p => p && finite(p.lat) && Math.abs(p.lat) <= 85.05112878 && finite(p.lon) && Math.abs(p.lon) <= 180;
const unique = values => new Set(values).size === values.length;
function validateCourse(c) {
  const card = c.scorecard, holes = c.holes, sources = c.imagery_sources;
  requireValue(c.course && typeof c.course.id === 'string' && typeof c.course.name === 'string' && c.course.name.length > 0, 'Invalid course identity.');
  requireValue(card && Number.isInteger(card.hole_count) && card.hole_count >= 1 && card.hole_count <= 9999 && Array.isArray(holes) && holes.length === card.hole_count, 'Invalid hole count.');
  requireValue(Array.isArray(card.holes) && card.holes.length === holes.length && Array.isArray(card.tees) && card.tees.length > 0 && unique(card.tees.map(t => t.id)), 'Incomplete scorecard.');
  requireValue(card.holes.every((h, i) => h.number === i + 1 && Number.isInteger(h.par) && h.par >= 1 && h.par <= 100 && Number.isInteger(h.stroke_index) && h.stroke_index >= 1 && h.stroke_index <= holes.length) && unique(card.holes.map(h => h.stroke_index)), 'Invalid pars or stroke indexes.');
  for (const t of card.tees) requireValue(typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.distances) && t.distances.length === holes.length && t.distances.every((d, i) => d.hole === i + 1 && ['yd', 'm'].some(u => finite(d[u]) && d[u] > 0) && ['yd', 'm'].every(u => d[u] === null || finite(d[u]) && d[u] > 0)) && Array.isArray(t.ratings), 'Invalid official tee distances.');
  requireValue(Array.isArray(sources) && sources.length > 0 && unique(sources.map(s => s.id)) && unique(holes.map(h => h.id)), 'Invalid source or hole identities.');
  for (const s of sources) {
    requireValue(typeof s.id === 'string' && s.crs === 'EPSG:3857' && finite(s.origin?.x) && finite(s.origin?.y) && finite(s.resolution) && s.resolution > 0 && Number.isInteger(s.tile_size) && s.tile_size > 0 && s.tile_size <= 2048 && ['latest', 'historical'].includes(s.chronology), 'Invalid native calibration.');
    requireValue(s.chronology !== 'latest' || s.correction === null, 'Latest imagery must be uncorrected.');
    if (s.chronology === 'historical') requireValue(s.correction?.relative_only === true && coordinate(s.correction.anchor) && finite(s.correction.east) && finite(s.correction.north) && Math.abs(s.correction.east) <= 500 && Math.abs(s.correction.north) <= 500, 'Invalid historical alignment.');
  }
  for (const [i, h] of holes.entries()) {
    const d = h.definition;
    requireValue(h.number === i + 1 && typeof h.id === 'string' && d?.crs === 'EPSG:3857' && ['centre_x', 'centre_y', 'angle', 'width', 'height', 'tee_x', 'tee_y', 'green_x', 'green_y'].every(k => finite(d[k])) && d.width >= 1 && d.width <= 100000 && d.height >= 1 && d.height <= 100000 && h.geographic_corners?.length === 4 && h.geographic_corners.every(coordinate), 'Invalid Hole Definition.');
    requireValue(h.tees?.length === card.tees.length && unique(h.tees.map(t => t.tee_id)) && card.tees.every(t => h.tees.some(p => p.tee_id === t.id && coordinate(p))) && coordinate(h.green_centre) && h.green_outline?.length >= 3 && h.green_outline.length <= 256 && h.green_outline.every(coordinate) && Array.isArray(h.turns) && h.turns.every((t, n) => t.sequence === n && coordinate(t)), 'Incomplete playing geography.');
    requireValue(validateGreen(h.green_outline).valid && greenLocation(h.green_centre, h.green_outline) === 'inside', 'Invalid green outline or centre location.');
    requireValue(Array.isArray(h.imagery) && h.imagery.length > 0 && unique(h.imagery.map(x => x.source_id)) && h.imagery.some(x => x.source_id === h.default_imagery_source_id && sources.some(s => s.id === x.source_id && s.chronology === 'latest')), 'Missing Latest imagery.');
    for (const image of h.imagery) requireValue(sources.some(s => s.id === image.source_id) && image.tiles?.length > 0 && unique(image.tiles.map(t => `${t.row}/${t.column}`)) && image.tiles.every(t => Number.isInteger(t.row) && Number.isInteger(t.column) && hashPattern.test(t.object)), 'Invalid native tile references.');
  }
  requireValue(c.conventions?.mercator_radius_metres === 6378137 && c.conventions.ground_radius_metres === 6371008.8 && c.conventions.metres_per_yard === .9144, 'Unsupported geographic conventions.');
}
export async function validatePackage(blob) {
  requireValue(blob.size > 0 && blob.size <= MAX_ARCHIVE, 'Package exceeds the 128 MiB experiment limit or is empty.');
  const buffer = await blob.arrayBuffer(), entries = zipEntries(buffer);
  for (const [name, entry] of entries) requireValue(crc32(entry.bytes) === entry.crc, `ZIP checksum mismatch: ${name}`);
  const json = name => { const bytes = entries.get(name)?.bytes; requireValue(bytes && bytes.length <= MAX_JSON, 'Missing or oversized metadata.'); return JSON.parse(decoder.decode(bytes)); };
  const manifest = json('manifest.json'), course = json('course.json');
  requireValue(manifest.delivery_format_version === 1 && course.delivery_format_version === 1 && hashPattern.test(course.content_version) && manifest.content_version === course.content_version && manifest.course_id === course.course?.id, 'Unsupported format or conflicting version identity.');
  requireValue(manifest.files && Object.keys(manifest.files).length === entries.size - 1, 'Incomplete manifest.');
  for (const [name, entry] of entries) {
    if (name === 'manifest.json') continue;
    const info = manifest.files[name];
    requireValue(info && info.bytes === entry.bytes.length && hashPattern.test(info.sha256) && await sha256(entry.bytes) === info.sha256, `SHA-256 mismatch or missing manifest entry: ${name}`);
    requireValue(name === 'course.json' ? info.media_type === 'application/json' : name === `objects/${info.sha256}.img` && ['image/png', 'image/jpeg'].includes(info.media_type), 'Invalid media type or object identity.');
  }
  // The existing producer writes sorted compact UTF-8 JSON: content_version is
  // the first field. Remove only that raw field to verify its logical hash without
  // reserializing Python floats in JavaScript or inventing a new canonical format.
  const raw = entries.get('course.json').bytes;
  const prefix = new TextEncoder().encode(`{"content_version":"${course.content_version}",`);
  requireValue(prefix.every((byte, i) => raw[i] === byte), 'Unsupported CS-008 canonical serialization.');
  const originalPayload = new Uint8Array(raw.length - prefix.length + 1);
  originalPayload[0] = 123; originalPayload.set(raw.subarray(prefix.length), 1);
  requireValue(await sha256(originalPayload) === course.content_version, 'Playable content version hash mismatch.');
  validateCourse(course);
  const refs = new Set(course.holes.flatMap(h => h.imagery.flatMap(i => i.tiles.map(t => `objects/${t.object}.img`))));
  requireValue(refs.size === entries.size - 2 && [...refs].every(name => entries.has(name)), 'Missing or unexpected imagery objects.');
  return {course, manifest, entries, archiveSha256: await sha256(buffer)};
}
