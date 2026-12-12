const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'ui/node_modules/typescript'));
const modules = {};
function load(name) {
  if (modules[name]) return modules[name];
  const exports = modules[name] = {};
  const source = fs.readFileSync(path.join(root, 'ui/src/lib', name + '.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: spec => load(spec.replace('./', '')), Set, Map, Error, URL });
  return exports;
}
const { createLibraryResource, reconcileMediaItems } = load('library-session');
const signed = (name, expires, signature = 'new') => `http://127.0.0.1:18638/v1/media/${name}?expires=${expires}&signature=${signature}`;
const item = patch => ({ name: 'clip.mp4', url: signed('clip.mp4', 9000, 'old'), thumbnail_url: signed('clip_thumb.jpg', 9000, 'old'), size: 100, modified: 10, type: 'video', ...patch });

async function main() {
  let reads = 0, resolveRead;
  const resource = createLibraryResource(() => { reads++; return new Promise(resolve => { resolveRead = resolve; }); });
  const initialSnapshot = resource.getSnapshot();
  assert.equal(initialSnapshot.data, undefined, 'unloaded is distinct from a successful empty result');
  assert.equal(initialSnapshot, resource.getSnapshot(), 'snapshot identity must be stable for React');
  let notifications = 0;
  const unsubscribe = resource.subscribe(() => { notifications++; });
  const pending = resource.refresh();
  assert.equal(pending, resource.refresh(), 'Home and tabs share one read');
  await Promise.resolve();
  assert.equal(reads, 1);
  const data = [item()];
  resolveRead(data);
  await pending;
  assert.equal(resource.getSnapshot().data, data);
  assert.equal(resource.getSnapshot().refreshing, false);
  const background = resource.refresh();
  assert.equal(resource.getSnapshot().data, data, 'background refresh never clears the visible list');
  await Promise.resolve();
  const saved = [item({ name: 'saved.mp4' })];
  resource.publish(saved);
  resolveRead(data);
  assert.equal(await background, saved, 'an old read cannot overwrite a successful KOL save');
  assert.equal(resource.getSnapshot().data, saved);
  unsubscribe();
  const previousNotifications = notifications;
  resource.publish([]);
  assert.equal(notifications, previousNotifications);

  let fail = false;
  const retry = createLibraryResource(async () => { if (fail) throw new Error('offline'); return []; });
  await retry.refresh();
  const empty = retry.getSnapshot().data;
  assert.equal(empty.length, 0);
  fail = true;
  await assert.rejects(retry.refresh(), /offline/);
  assert.equal(retry.getSnapshot().data, empty, 'failure retains the last successful result');
  assert.equal(retry.getSnapshot().error, 'offline');
  assert.equal(retry.getSnapshot().refreshing, false);
  fail = false;
  await retry.refresh();
  assert.equal(retry.getSnapshot().error, undefined, 'retry recovers');
  const failedFirst = createLibraryResource(async () => { throw new Error('first read'); });
  await assert.rejects(failedFirst.refresh(), /first read/);
  assert.equal(failedFirst.getSnapshot().data, undefined, 'failed first read is never an empty library');

  const before = [item()];
  const rotated = [item({ url: signed('clip.mp4', 10000), thumbnail_url: signed('clip_thumb.jpg', 10000) })];
  assert.equal(reconcileMediaItems(before, rotated, 1000), before, 'signature-only polling keeps array, cards and image src stable');
  assert.equal(reconcileMediaItems(before, rotated, 8800)[0].thumbnail_url, rotated[0].thumbnail_url, 'renew before expiry');
  assert.equal(reconcileMediaItems(before, rotated, 1000, new Set(['clip.mp4']))[0].url, rotated[0].url, 'image failure/manual refresh renews immediately');
  assert.equal(reconcileMediaItems(before, [item({ modified: 11, url: signed('clip.mp4', 10000) })], 1000)[0].url, signed('clip.mp4', 10000), 'replacement file invalidates old media');
  const renamed = reconcileMediaItems(before, [item({ product_title: 'New title', url: signed('clip.mp4', 10000) })], 1000);
  assert.equal(renamed[0].product_title, 'New title');
  assert.equal(renamed[0].url, before[0].url, 'metadata updates do not reload the same file');
  assert.equal(reconcileMediaItems(before, [], 1000).length, 0, 'a real deletion clears the library');
  const remote = [item({ url: 'https://cdn.example/v.mp4?v=1' })];
  assert.equal(reconcileMediaItems(remote, [item({ url: 'https://cdn.example/v.mp4?v=2' })], 1000)[0].url, 'https://cdn.example/v.mp4?v=2', 'external query parameters are not conflated');
  console.log('PASS: shared reads, stable snapshots, retained loading/error data, save/read race, retry/empty states, stable thumbnails, expiry/forced renewal and changed files');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
