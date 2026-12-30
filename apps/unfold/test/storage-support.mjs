const kept = new Map();

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) },
});
