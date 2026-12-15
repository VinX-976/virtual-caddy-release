// One experiment slot, committed atomically only after full validation and render.
const NAME = 'virtual-caddy-dl004a3-v002';
function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('course');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Close other v002 windows and try again.'));
  });
}
export async function loadStored() {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('course', 'readonly'), request = tx.objectStore('course').get('active');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error || Error('Local storage read failed.'));
    });
  } finally { db.close(); }
}
export async function saveStored(blob, sha256) {
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('course', 'readwrite');
      tx.objectStore('course').put({blob, sha256}, 'active');
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () => reject(tx.error || Error('Local storage save failed; the previous course is retained.'));
    });
  } finally { db.close(); }
}
