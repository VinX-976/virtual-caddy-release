import {acquisition} from './acquisition.js';
import {documentFor, parse, MAX_BYTES} from './observations.js';
import {read, save} from './storage.js';

const $ = id => document.getElementById(id);
let current = null, saved = [], busy = false, storageReady = false;
const feedback = message => { $('feedback').textContent = message; };
const attempt = acquisition(result => {
  current = {...result, id: crypto.randomUUID(), saved_at: null, comment: ''};
  $('status').textContent = result.message;
  $('current').replaceChildren(details(result));
  controls();
});

function details(item) {
  const p = item.position;
  const values = [
    ['Status', item.status], ['Latitude', p ? p.lat.toFixed(7) : 'Unavailable'],
    ['Longitude', p ? p.lon.toFixed(7) : 'Unavailable'],
    ['Accuracy', p?.accuracy_m != null ? `${p.accuracy_m.toFixed(1)} m` : 'Unavailable'],
    ['Position time', p?.timestamp ?? 'Unavailable'], ['Duration', `${(item.duration_ms / 1000).toFixed(1)} s`],
    ['Started', item.started_at], ['Ended', item.ended_at]
  ];
  const dl = document.createElement('dl');
  for (const [label, value] of values) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label; dd.textContent = value; dl.append(dt, dd);
  }
  return dl;
}
function controls() {
  $('acquire').disabled = attempt.active || busy;
  $('stop').disabled = !attempt.active;
  $('save').disabled = !storageReady || busy || attempt.active || !current || Boolean(current.saved_at);
  $('comment').disabled = busy || attempt.active || !current || Boolean(current.saved_at);
  $('export').disabled = !storageReady || busy || !saved.length;
  $('import').disabled = !storageReady || busy;
}
function render() {
  $('count').textContent = String(saved.length);
  $('observations').replaceChildren();
  for (const item of saved) {
    const li = document.createElement('li'), title = document.createElement('strong');
    title.textContent = `Saved ${item.saved_at}`;
    const message = document.createElement('p'); message.textContent = item.message;
    const comment = document.createElement('p'); comment.textContent = item.comment;
    li.append(title, details(item), message, comment); $('observations').append(li);
  }
  controls();
}
async function refresh() {
  try { saved = await read(); storageReady = true; render(); }
  catch { storageReady = false; feedback('Cannot open observation storage. Reopen the experiment and retry.'); controls(); }
}
$('acquire').onclick = () => {
  current = null; $('comment').value = ''; $('current').replaceChildren();
  $('status').textContent = 'Waiting for a fresh position… (up to 30 seconds)';
  attempt.start(); controls();
};
$('stop').onclick = () => attempt.stop();
$('save').onclick = async () => {
  if (!current || current.saved_at || busy || attempt.active) return;
  busy = true; controls();
  const item = {...current, comment: $('comment').value, saved_at: new Date().toISOString()};
  try {
    const result = await save([item]); saved = result.values; current = item;
    feedback('Observation saved locally.'); render();
  } catch (error) { feedback(`Save failed: ${error.message} Your unsaved observation is still available; retry Save.`); }
  finally { busy = false; controls(); }
};
$('import').onclick = () => { $('file').value = ''; $('file').click(); };
$('file').onchange = async () => {
  const file = $('file').files[0]; if (!file || busy) return;
  busy = true; controls();
  try {
    if (file.size > MAX_BYTES) throw new Error('File exceeds the 2 MiB limit.');
    const incoming = parse(await file.text());
    const result = await save(incoming); saved = result.values; render();
    feedback(`Import complete: ${result.added} added; ${incoming.length - result.added} already saved. Total ${saved.length}.`);
  } catch (error) { feedback(`Import failed: ${error.message}`); }
  finally { busy = false; $('file').value = ''; controls(); }
};
$('export').onclick = async () => {
  if (!saved.length || busy) return;
  busy = true; controls();
  try {
    // Construct synchronously: share() must retain the button's user activation.
    const stamp = new Date().toISOString().replace(/[-:.]/g, '');
    const file = new File([JSON.stringify(documentFor(saved), null, 2)], `phase3a-observations-${stamp}.json`, {type: 'application/json'});
    if (navigator.canShare?.({files: [file]}) && navigator.share) {
      await navigator.share({files: [file]});
      feedback('File handed to the share sheet. Confirm the saved JSON in iPhone Files.');
    } else {
      const url = URL.createObjectURL(file), anchor = document.createElement('a');
      anchor.href = url; anchor.download = file.name; anchor.hidden = true;
      document.body.append(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      feedback('JSON download requested. Check your downloads and save it in Files.');
    }
  } catch (error) {
    feedback(error.name === 'AbortError' ? 'Export cancelled. Observations remain saved.' : `Export failed: ${error.message}`);
  } finally { busy = false; controls(); }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) attempt.stop('Acquisition stopped when the app was hidden.');
  else if (!busy) refresh();
});
window.addEventListener('pagehide', () => {
  attempt.stop('Acquisition stopped when the page closed.');
  current = null; $('comment').value = ''; $('current').replaceChildren(); controls();
});
window.addEventListener('pageshow', () => { if (!busy) refresh(); });

async function offlineReadiness() {
  try {
    if (!('serviceWorker' in navigator)) throw new Error('Service workers unsupported');
    await navigator.serviceWorker.register('./sw.js', {scope: './'});
    const registration = await navigator.serviceWorker.ready;
    const channel = new MessageChannel();
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Offline check timed out')), 10000);
      channel.port1.onmessage = event => { clearTimeout(timer); resolve(event.data); };
      registration.active.postMessage({type: 'CHECK_OFFLINE'}, [channel.port2]);
    });
    if (!result.ready || result.release !== 'phase3a-v002' || result.count !== 11) throw new Error('Offline resources incomplete');
    $('readiness').textContent = 'Offline resources ready · phase3a-v002';
    $('readiness').dataset.state = 'ready';
  } catch { $('readiness').textContent = 'Offline resources unavailable. Reopen online before outdoor use.'; }
}
refresh();
offlineReadiness();
