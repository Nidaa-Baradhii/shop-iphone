// Runs Python + the shop program in the background of the iPhone app. Data is kept in the browser's storage.
import { loadPyodide } from './pyodide/pyodide.mjs';
let py, glue;
const RO = /ro=1/.test(self.location.search);  // the 3D page: read only, never writes the saved data
function save() { if (RO) return Promise.resolve(); return new Promise((res, rej) => py.FS.syncfs(false, (e) => (e ? rej(e) : res()))); }
const ready = (async () => {
  py = await loadPyodide({ indexURL: new URL('pyodide/', self.location.href).href });
  const FS = py.FS;
  FS.mkdirTree('/shop/app');
  FS.mkdirTree('/shop/data');
  FS.mount(FS.filesystems.IDBFS, {}, '/shop/data');
  await new Promise((res, rej) => FS.syncfs(true, (e) => (e ? rej(e) : res())));
  for (const f of ['server.py', 'iphone_glue.py']) FS.writeFile('/shop/app/' + f, await (await fetch(f, { cache: 'no-cache' })).text());
  FS.writeFile('/shop/PHONE', 'iphone');
  py.runPython("import sys; sys.path.insert(0, '/shop/app')");
  glue = py.pyimport('iphone_glue');
  glue.start();
  await save();
})();
ready.catch((e) => self.postMessage({ fatal: String(e && e.message || e) }));
let chain = Promise.resolve();
self.onmessage = (e) => {
  const { id, fn, args } = e.data;
  chain = chain.then(async () => {
    try {
      await ready;
      const result = glue[fn](...(args || []));
      if (!(fn === 'call' && args[0] === 'GET') && fn !== 'sync_begin' && fn !== 'sync_push_body') await save();
      self.postMessage({ id, result });
    } catch (err) {
      self.postMessage({ id, error: String(err && err.message || err) });
    }
  });
};
