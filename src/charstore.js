// The player character chosen in the Character Studio, kept in this browser (IndexedDB).
const DB = 'eclipse-studio', STORE = 'character', KEY = 'active';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), s = t.objectStore(STORE), r = fn(s);
    t.oncomplete = () => { db.close(); res(r && r.result); };
    t.onerror = () => { db.close(); rej(t.error); };
  });
}
// { glb: ArrayBuffer, name, savedAt }
export const saveCharacter = (glb, name) => tx('readwrite', (s) => s.put({ glb, name, savedAt: Date.now() }, KEY));
export const loadCharacter = async () => { try { return (await tx('readonly', (s) => s.get(KEY))) || null; } catch { return null; } };
export const clearCharacter = () => tx('readwrite', (s) => s.delete(KEY));
