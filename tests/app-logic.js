// Loads the app's own logic files into Node, without a browser, so the rules
// for seating, importing, sharing and saving can be checked in a second.
// The page is a stand-in that quietly accepts anything, and storage is kept
// in memory. Use:  const app = loadApp();  const { store, normalizePlan } = app;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILES = ['util', 'model', 'geometry', 'rules', 'sample', 'storage', 'store', 'share', 'import', 'ask-actions'];

// Anything: any property, call or `new` gives back another stand-in. A
// promise from the page (fonts loading, say) just never finishes.
function standIn() {
  const target = function () {};
  const proxy = new Proxy(target, {
    get: (t, key) => (key === Symbol.toPrimitive ? () => '' : proxy),
    set: () => true,
    apply: () => proxy,
    construct: () => proxy,
  });
  return proxy;
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: k => { data.delete(k); },
    clear: () => data.clear(),
    key: i => [...data.keys()][i] ?? null,
    get length() { return data.size; },
  };
}

function loadApp() {
  const toasts = [];
  const context = vm.createContext({
    document: standIn(),
    window: standIn(),
    navigator: standIn(),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: fn => setTimeout(fn, 0),
    location: { hash: '', protocol: 'http:', origin: 'http://localhost', pathname: '/app.html' },
    localStorage: memoryStorage(),
    console, setTimeout, clearTimeout, crypto: globalThis.crypto, structuredClone,
    Blob, Response, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, btoa, atob,
  });
  for (const name of FILES) {
    const file = path.join(__dirname, '..', 'js', name + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  // Messages the app shows, for checking; and a way to reach every name the
  // files declare (their consts and lets aren't properties of the context).
  vm.runInContext('toast = (message) => __toasts.push(message); globalThis.__get = name => eval(name);', Object.assign(context, { __toasts: toasts }));
  return new Proxy({ toasts }, { get: (own, key) => (key in own ? own[key] : context.__get(key)) });
}

module.exports = { loadApp };
