import { STORAGE_KEY, loadData, makeId, saveData } from './model.js?v=12';

class StaleRevision extends Error {
  constructor() { super('Browser storage is out of sync. Refresh and retry. If the issue persists, download a backup before clearing this site’s data.'); }
}

// Browser processes can briefly see different localStorage snapshots even with
// Web Locks. This transaction stores only the committed revision, never records.
function withRevisionTransaction(change) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(STORAGE_KEY + '.writer', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('writes');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      let result;
      let failure;
      try {
        const transaction = db.transaction('writes', 'readwrite');
        transaction.oncomplete = () => { db.close(); resolve(result); };
        transaction.onabort = () => { db.close(); reject(failure || transaction.error || new Error('Saving was interrupted.')); };
        const store = transaction.objectStore('writes');
        const revision = store.get('revision');
        revision.onsuccess = () => {
          try {
            result = change(revision.result);
            store.put(result.storageRevision, 'revision');
          }
          catch (error) { failure = error; transaction.abort(); }
        };
      } catch (error) { db.close(); reject(error); }
    };
  });
}

async function saveWithCurrentRevision(change) {
  const deadline = performance.now() + 1200;
  for (;;) {
    try { return await withRevisionTransaction(change); }
    catch (error) {
      if (!(error instanceof StaleRevision) || performance.now() >= deadline) throw error;
      // Yield so the browser can deliver the other tab's updated storage.
      // Every retry must still match the committed revision inside its lock.
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  }
}

function withBrowserLock(change) {
  if (!globalThis.indexedDB) throw new Error('Safe saving is unavailable in this browser. Download your session or open Focus Lab in a current browser.');
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(STORAGE_KEY, () => saveWithCurrentRevision(change));
  return saveWithCurrentRevision(change);
}

// Editable form fields are scalar. Merge independent edits and flag a stale
// form that would replace a different value saved in another tab.
export function mergeEditedFields(current, original, edited) {
  const next = { ...current };
  for (const [key, value] of Object.entries(edited)) {
    if (value === original[key]) continue;
    if (current[key] !== original[key] && current[key] !== value) {
      throw new Error('Another tab changed this field. Reopen this page to review the saved value before editing again.');
    }
    next[key] = value;
  }
  return next;
}

export function createLocalWriter() {
  let tail = Promise.resolve();
  let pending = 0;
  return {
    get pending() { return pending; },
    idle() { return tail; },
    update(change) {
      pending++;
      const operation = tail.then(() => withBrowserLock(revision => {
        const next = loadData();
        if (revision !== undefined && next.storageRevision !== revision) throw new StaleRevision();
        change(next);
        next.storageRevision = makeId();
        return saveData(next);
      })).finally(() => { pending--; });
      // A rejected write is reported to its caller. Later saves may still run.
      tail = operation.then(() => {}, () => {});
      return operation;
    }
  };
}
