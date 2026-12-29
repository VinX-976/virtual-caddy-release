// One cancellable attempt. No watch survives a result, stop or deadline.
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
      session.timer = setTimeout(() => finish(session, 'timeout', 'Acquisition timed out.'), timeout);
      if (!geo) { finish(session, 'unsupported', 'Location is unavailable in this browser.'); return; }
      try {
        const watch = geo.watchPosition(result => {
          const c = result.coords;
          if (!Number.isFinite(c.latitude) || Math.abs(c.latitude) > 90 ||
              !Number.isFinite(c.longitude) || Math.abs(c.longitude) > 180) {
            finish(session, 'unavailable', 'Location returned invalid coordinates.'); return;
          }
          const date = new Date(result.timestamp);
          finish(session, 'success', 'Position acquired.', {lat: c.latitude, lon: c.longitude,
            accuracy_m: Number.isFinite(c.accuracy) && c.accuracy >= 0 ? c.accuracy : null,
            timestamp: Number.isFinite(result.timestamp) && !Number.isNaN(date.valueOf()) ? date.toISOString() : null});
        }, error => {
          const status = {1: 'permission-denied', 2: 'unavailable', 3: 'timeout'}[error.code] || 'unavailable';
          finish(session, status, String(error.message || status).slice(0, 500));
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
