import { findRoute, recordedRoutes, refusedRoutes, replayKey, staticDemoError } from './routes.js';

const minute = 60_000;
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/;
const calendarKeys = new Set(['period', 'quarter', 'quarters']);
const realFetch = globalThis.fetch.bind(globalThis);
const recording = realFetch(new URL('replay.json', import.meta.url)).then(response => {
  if (!response.ok) throw new Error(`The replay recording could not be loaded (HTTP ${response.status}).`);
  return response.json();
});

/**
 * The hosted replay shim's report. Loaded before `app.js` on the static `/demo` page only, the shim answers Unfold's API
 * from the recording in `replay.json`, so `fetch` for `/api/` never leaves the browser. The product never loads this
 * file. `unmatched` lists requests the recording has no answer for and `refused` the
 * mutations it refused; the conformance check reads both.
 */
export const replayReport = { unmatched: [], refused: [], ready: recording.then(() => true) };
globalThis.__unfoldReplay = replayReport;

function shiftTimes(value, by, key = '') {
  if (calendarKeys.has(key)) return value;
  if (typeof value === 'string') {
    if (!isoTime.test(value)) return value;
    const moved = new Date(Date.parse(value) + by).toISOString();
    return value.includes('.') ? moved : moved.replace(/\.\d{3}Z$/, 'Z');
  }
  if (Array.isArray(value)) return value.map(item => shiftTimes(item, by));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, shiftTimes(item, by, name)]));
  return value;
}

const viewShift = data => Math.floor(Date.now() / minute) * minute - Date.parse(data.anchor);
function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function refuse(key) {
  replayReport.refused.push(key);
  return json(409, { error: staticDemoError });
}

function unmatched(key) {
  replayReport.unmatched.push(key);
  console.warn(`[replay] no recorded answer for ${key}`);
  return json(404, { error: staticDemoError });
}

async function answer(method, url) {
  const data = await recording;
  const key = replayKey(method, url);
  if (method === 'POST' && url.pathname === '/api/insight/events') return new Response(null, { status: 204 });
  const recorded = data.routes[key];
  if (recorded) return json(recorded.status, shiftTimes(recorded.body, viewShift(data)));
  if (method === 'GET' && findRoute(recordedRoutes, method, url.pathname)) return unmatched(key);
  if (findRoute(refusedRoutes, method, url.pathname)) return refuse(key);
  return unmatched(key);
}

globalThis.fetch = async function replayFetch(input, init = {}) {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = String(init.method ?? request?.method ?? 'GET').toUpperCase();
  return answer(method, url);
};
