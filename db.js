// Lưu lịch sử thông báo bằng IndexedDB (dùng chung cho trang và service worker).
const DB = {
  open() {
    return new Promise((ok, fail) => {
      const r = indexedDB.open('app-mau', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('messages', { autoIncrement: true });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((ok, fail) => {
      const tx = db.transaction('messages', mode);
      const req = fn(tx.objectStore('messages'));
      tx.oncomplete = () => { db.close(); ok(req.result); };
      tx.onerror = () => { db.close(); fail(tx.error); };
    });
  },
  add(m) { return this.run('readwrite', s => s.add(m)); },
  all() { return this.run('readonly', s => s.getAll()); },
  clear() { return this.run('readwrite', s => s.clear()); }
};
