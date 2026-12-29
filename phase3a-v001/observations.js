export const FORMAT = 'virtual-caddy-phase3a-observations';
export const MAX_BYTES = 2 * 1024 * 1024;
const STATUSES = ['success', 'permission-denied', 'unavailable', 'timeout', 'stopped', 'unsupported'];
function requireValue(condition) {
  if (!condition) throw new Error('Invalid observation file. No observations were imported.');
}
function fields(value, names) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === names.split(' ').sort().join(','));
}
function date(value) {
  return typeof value === 'string' && value.length <= 30 &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}
export function observation(value) {
  fields(value, 'id started_at ended_at duration_ms status message position comment saved_at');
  requireValue(typeof value.id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value.id));
  requireValue(date(value.started_at) && date(value.ended_at) && date(value.saved_at));
  requireValue(Number.isSafeInteger(value.duration_ms) && value.duration_ms >= 0);
  requireValue(STATUSES.includes(value.status) && typeof value.message === 'string' && value.message.length <= 500);
  requireValue(typeof value.comment === 'string' && value.comment.length <= 2000);
  let position = null;
  if (value.status === 'success') {
    fields(value.position, 'lat lon accuracy_m timestamp');
    const p = value.position;
    requireValue(Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180);
    requireValue(p.accuracy_m === null || (Number.isFinite(p.accuracy_m) && p.accuracy_m >= 0));
    requireValue(p.timestamp === null || date(p.timestamp));
    position = {lat: p.lat, lon: p.lon, accuracy_m: p.accuracy_m, timestamp: p.timestamp};
  } else requireValue(value.position === null);
  return {id: value.id, started_at: value.started_at, ended_at: value.ended_at,
    duration_ms: value.duration_ms, status: value.status, message: value.message,
    position, comment: value.comment, saved_at: value.saved_at};
}
export function ordered(values) {
  return [...values].sort((a, b) => a.saved_at.localeCompare(b.saved_at) || a.id.localeCompare(b.id));
}
export function documentFor(values) {
  return {format: FORMAT, format_version: 1, exported_at: new Date().toISOString(), observations: ordered(values)};
}
export function combine(existing, incoming) {
  const result = new Map();
  for (const raw of [...existing, ...incoming]) {
    const item = observation(raw);
    if (result.has(item.id) && JSON.stringify(result.get(item.id)) !== JSON.stringify(item)) {
      throw new Error('An observation ID has different contents. Nothing was imported.');
    }
    result.set(item.id, item);
  }
  const values = ordered(result.values());
  if (values.length > 1000 || new Blob([JSON.stringify(documentFor(values), null, 2)]).size > MAX_BYTES) {
    throw new Error('Observation storage limit: 1,000 observations / 2 MiB. Nothing was saved or imported.');
  }
  return values;
}
export function parse(text) {
  if (new Blob([text]).size > MAX_BYTES) throw new Error('File exceeds the 2 MiB limit.');
  const value = JSON.parse(text);
  fields(value, 'format format_version exported_at observations');
  requireValue(value.format === FORMAT && value.format_version === 1 && date(value.exported_at) && Array.isArray(value.observations));
  return combine([], value.observations);
}
