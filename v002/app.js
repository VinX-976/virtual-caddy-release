import {validatePackage} from './package.js';
import {renderHole10} from './render.js';
import {loadStored, saveStored} from './storage.js';
const picker = document.getElementById('package'), status = document.getElementById('import-status');
function message(text, error = false) { status.textContent = text; status.dataset.state = error ? 'error' : 'ready'; }
function display(bundle, rendered) {
  const {course} = bundle;
  document.getElementById('course-name').textContent = course.course.name;
  document.getElementById('version').textContent = course.content_version;
  document.getElementById('archive-sha').textContent = bundle.archiveSha256;
  document.getElementById('availability').textContent = 'Available offline · verified and stored locally';
  const table = document.getElementById('scorecard'); table.replaceChildren();
  function row(label, values, header = false) {
    const tr = document.createElement('tr'), th = document.createElement('th'); th.textContent = label; th.scope = 'row'; tr.append(th);
    for (const value of values) { const cell = document.createElement(header ? 'th' : 'td'); cell.textContent = String(value); if (header) cell.scope = 'col'; tr.append(cell); }
    table.append(tr);
  }
  row('Hole', course.scorecard.holes.map(h => h.number), true);
  row('Par', course.scorecard.holes.map(h => h.par));
  row('Stroke Index', course.scorecard.holes.map(h => h.stroke_index));
  for (const tee of course.scorecard.tees) row(tee.name + ' (yd)', tee.distances.map(d => (d.yd ?? d.m / .9144).toFixed(1)));
  for (const tee of course.scorecard.tees) for (const rating of tee.ratings) row(tee.name + ' ' + (rating.category ?? 'Rating'), [`Course ${rating.course_rating ?? '—'}`, `Slope ${rating.slope_rating ?? '—'}`]);
  document.getElementById('imagery').replaceChildren(rendered.canvas);
  document.getElementById('attribution').textContent = rendered.source.attribution || 'Source imagery contributors';
  document.getElementById('course').hidden = false;
}
async function cacheReadiness() {
  const node = document.getElementById('readiness');
  try {
    if (!isSecureContext || !navigator.serviceWorker) throw Error('HTTPS and service worker support are required.');
    if (!navigator.serviceWorker.controller) {
      await navigator.serviceWorker.register('./sw.js', {scope: './'});
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Reopen this release to activate its worker.')), 15000);
        navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve(); }, {once: true});
        if (navigator.serviceWorker.controller) { clearTimeout(timer); resolve(); }
      });
    }
    const result = await new Promise((resolve, reject) => {
      const channel = new MessageChannel(), timer = setTimeout(() => { channel.port1.close(); reject(Error('Cache check timed out.')); }, 10000);
      channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data); };
      navigator.serviceWorker.controller.postMessage('CHECK_OFFLINE', [channel.port2]);
    });
    if (!result.complete || result.release !== 'v002' || result.resources !== 12) throw Error('Some application resources are missing.');
    node.textContent = 'Application ready offline · v002 · 12/12 resources cached'; node.dataset.state = 'ready';
  } catch (error) { node.textContent = 'Application not ready offline: ' + error.message; node.dataset.state = 'error'; }
}
async function persistence() {
  const node = document.getElementById('storage-status');
  try {
    const granted = await navigator.storage?.persisted?.() || await navigator.storage?.persist?.();
    node.textContent = granted ? 'Persistent storage granted; browser data can still be cleared.' : 'Persistent storage not granted or unsupported; cached data may be evicted.';
  } catch (_) { node.textContent = 'Storage persistence could not be confirmed.'; }
}
picker.addEventListener('change', async () => {
  const file = picker.files[0]; if (!file) return;
  picker.disabled = true; message('Validating ZIP and imagery…');
  try {
    const bundle = await validatePackage(file), rendered = await renderHole10(bundle);
    message('Saving verified course locally…');
    // Persist a Blob, not the file-picker handle or its original filename/path.
    await saveStored(new Blob([file], {type: 'application/zip'}), bundle.archiveSha256);
    display(bundle, rendered); message('Import complete. Course is available offline.');
  } catch (error) { message('Import failed. Previously saved course is unchanged. ' + error.message, true); }
  finally { picker.disabled = false; picker.value = ''; }
});
cacheReadiness(); persistence();
try {
  const saved = await loadStored();
  if (saved) {
    message('Verifying locally stored course…');
    const bundle = await validatePackage(saved.blob);
    if (bundle.archiveSha256 !== saved.sha256) throw Error('Stored archive checksum mismatch.');
    display(bundle, await renderHole10(bundle)); message('Stored course reopened without the original ZIP.');
  } else message('No course stored. Select a CS-008 ZIP.');
} catch (error) { message('Stored course unavailable. ' + error.message, true); }
finally { picker.disabled = false; }
