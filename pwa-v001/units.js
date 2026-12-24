// Provider-independent presentation units. Canonical measurements remain metres.
export const DEFAULT_UNIT = 'yd';
export const METRES_PER_YARD = 0.9144;
export const PREFERENCE_KEY = 'virtual-caddy.distance-unit';

export function validUnit(unit) {
  return unit === 'm' || unit === 'yd' ? unit : DEFAULT_UNIT;
}

export function metresToYards(metres) {
  return metres / METRES_PER_YARD;
}

export function yardsToMetres(yards) {
  return yards * METRES_PER_YARD;
}

export function formatMeasurement(metres, unit, signed = false) {
  unit = validUnit(unit);
  const value = unit === 'yd' ? metresToYards(metres) : metres;
  // Normalize rounded negative zero while retaining one decimal place.
  const rounded = Number(value.toFixed(1));
  const prefix = signed && rounded >= 0 ? '+' : '';
  return `${prefix}${rounded.toFixed(1)} ${unit}`;
}

export function loadUnit(storage) {
  try {
    return validUnit((storage ?? globalThis.localStorage).getItem(PREFERENCE_KEY));
  } catch (_) {
    return DEFAULT_UNIT;
  }
}

export function saveUnit(unit, storage) {
  unit = validUnit(unit);
  try {
    (storage ?? globalThis.localStorage).setItem(PREFERENCE_KEY, unit);
  } catch (_) {
    // Storage can be blocked or full; the current session still uses this unit.
  }
  return unit;
}
