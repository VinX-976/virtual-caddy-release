// PD-38: accept only a provider timestamp at or after this request's start.
export function acquisition(onResult, geo = navigator.geolocation, timeout = 30000) {
  let active = null;
  function finish(session, status, message, position = null) {
    if (active !== session) return;
    active = null;
    clearTimeout(session.timer);
    if (session.watch !== null) geo.clearWatch(session.watch);
    onResult({started_at: session.started, ended_at: new Date().toISOString(),
      duration_ms: Math.max(0, Math.round(performance.now() - session.clock)),
      status, message, position});
  }
  return {
    start() {
      if (active) return;
      const session = {started: new Date().toISOString(), clock: performance.now(), watch: null};
      active = session;
      session.timer = setTimeout(() => finish(session, 'timeout', 'No fresh position was obtained before the deadline.'), timeout);
      if (!geo) { finish(session, 'unsupported', 'Location is unavailable in this browser.'); return; }
      try {
        const watch = geo.watchPosition(result => {
          if (active !== session) return;
          if (performance.now() - session.clock >= timeout) {
            finish(session, 'timeout', 'No fresh position was obtained before the deadline.'); return;
          }
          if (!Number.isFinite(result.timestamp)) return;
          const date = new Date(result.timestamp);
          if (Number.isNaN(date.valueOf()) || date.valueOf() < Date.parse(session.started)) return;
          const c = result.coords;
          if (!Number.isFinite(c.latitude) || Math.abs(c.latitude) > 90 ||
              !Number.isFinite(c.longitude) || Math.abs(c.longitude) > 180) {
            finish(session, 'unavailable', 'Location returned invalid coordinates.'); return;
          }
          finish(session, 'success', 'Fresh position acquired.', {lat: c.latitude, lon: c.longitude,
            accuracy_m: Number.isFinite(c.accuracy) && c.accuracy >= 0 ? c.accuracy : null,
            timestamp: date.toISOString()});
        }, error => {
          const status = {1: 'permission-denied', 2: 'unavailable', 3: 'timeout'}[error.code] || 'unavailable';
          finish(session, status, status === 'timeout' ? 'No fresh position was obtained before timeout.' : String(error.message || status).slice(0, 500));
        }, {enableHighAccuracy: true, maximumAge: 0, timeout});
        session.watch = watch;
        // Also handles providers/mocks which settle synchronously.
        if (active !== session) geo.clearWatch(watch);
      } catch (error) {
        finish(session, 'unavailable', String(error.message || 'Location unavailable.').slice(0, 500));
      }
    },
    stop(message = 'Acquisition stopped.') {
      if (active) finish(active, 'stopped', message);
    },
    get active() { return active !== null; }
  };
}
