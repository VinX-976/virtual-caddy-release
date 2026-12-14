'use strict';
const readiness = document.getElementById('readiness');
let count = 0;
document.getElementById('increment').addEventListener('click', () => {
  document.getElementById('count').textContent = String(++count);
});
function connection() {
  document.getElementById('connection').textContent = navigator.onLine
    ? 'Network available (browser indication); not required once ready.'
    : 'Offline (browser indication).';
}
connection();
addEventListener('online', connection);
addEventListener('offline', connection);
async function storage() {
  const status = document.getElementById('storage');
  try {
    if (!navigator.storage?.persisted) { status.textContent = 'Persistent storage is not supported by this browser.'; return; }
    let persistent = await navigator.storage.persisted();
    if (!persistent && navigator.storage.persist) persistent = await navigator.storage.persist();
    status.textContent = persistent ? 'Persistent storage granted; clearing browser data still removes this app’s resources.'
      : 'Persistent storage not granted; local resources may be evicted.';
  } catch (_) { status.textContent = 'Storage persistence could not be confirmed; offline caching is checked separately.'; }
}
async function offline() {
  try {
    if (!isSecureContext || !('serviceWorker' in navigator)) throw Error('A secure browser with service worker support is required.');
    let controller = navigator.serviceWorker.controller;
    if (!controller) {
      await navigator.serviceWorker.register('./sw.js', {scope: './'});
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Local worker is not controlling this page. Reopen this release.')), 15000);
        navigator.serviceWorker.addEventListener('controllerchange', () => {clearTimeout(timer); resolve();}, {once: true});
        if (navigator.serviceWorker.controller) {clearTimeout(timer); resolve();}
      });
      controller = navigator.serviceWorker.controller;
    }
    const result = await new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {channel.port1.close(); reject(Error('Local cache verification timed out.'));}, 10000);
      channel.port1.onmessage = event => {clearTimeout(timer); channel.port1.close(); resolve(event.data);};
      controller.postMessage('CHECK_OFFLINE', [channel.port2]);
    });
    if (result.release !== 'v001' || !result.complete || result.resources !== 8) throw Error('Required local resources are missing. Reinstall while online.');
    readiness.dataset.state = 'ready';
    readiness.textContent = 'Ready for offline use · v001 · all 8 resources cached.';
  } catch (error) {
    readiness.dataset.state = 'error';
    readiness.textContent = `Not ready for offline use. ${error.message}`;
  }
}
storage();
offline();
