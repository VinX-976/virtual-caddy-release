import {combine} from './observations.js';
let connection;
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-caddy-phase3a', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('observations', {keyPath: 'id'});
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
    request.onerror = () => { connection = null; reject(request.error); };
    request.onblocked = () => { connection = null; reject(new Error('Observation storage is blocked. Close other experiment windows and retry.')); };
  });
  return connection;
}
export async function read() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('observations', 'readonly');
    const request = tx.objectStore('observations').getAll();
    tx.oncomplete = () => {
      try { resolve(combine([], request.result)); } catch (error) { reject(error); }
    };
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Cannot read observations.'));
  });
}
export async function save(incoming) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('observations', 'readwrite');
    const store = tx.objectStore('observations');
    let values, failure, added;
    const request = store.getAll();
    request.onsuccess = () => {
      try {
        values = combine(request.result, incoming);
        const ids = new Set(request.result.map(item => item.id));
        added = values.filter(item => !ids.has(item.id));
        for (const item of added) store.add(item);
      } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => resolve({values, added: added.length});
    tx.onabort = tx.onerror = () => reject(failure || tx.error || new Error('Observation save failed.'));
  });
}
