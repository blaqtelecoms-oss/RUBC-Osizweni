/**
 * Two caches for the library:
 *   - localStorage for small Gutendex catalog responses (with a TTL)
 *   - IndexedDB for the full text of a book, which is far too large for localStorage
 * Everything is browser-only and fails soft: a cache miss or a blocked store just
 * means the book is fetched again.
 */

const DB_NAME = "rubc-library";
const STORE = "book-text";

function hasWindow() {
  return typeof window !== "undefined";
}

export function readLocal(key, ttlMs) {
  if (!hasWindow()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || typeof entry.saved !== "number") return null;
    if (ttlMs && Date.now() - entry.saved > ttlMs) return null;
    return entry.value ?? null;
  } catch {
    return null;
  }
}

export function writeLocal(key, value) {
  if (!hasWindow()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ saved: Date.now(), value }));
  } catch {
    // Quota or private mode — caching is optional.
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!hasWindow() || !window.indexedDB) {
      reject(new Error("IndexedDB is not available."));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open the book cache."));
  });
}

export async function getCachedText(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedText(key, text) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(text, key);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  } catch {
    // Caching is optional.
  }
}
