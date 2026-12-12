// Regression fixtures for Muse's poster/video props and legacy log payloads.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'resources/scripts/js_get_attachments.js'), 'utf8');
function element(tag, attrs = {}, children = {}) {
  return {
    tagName: tag, ...attrs,
    matches(selector) { return selector === tag.toLowerCase() || (tag === 'A' && selector === 'a[href]'); },
    closest() { return attrs.excluded ? {} : null; },
    getAttribute(name) { return attrs[name] || ''; },
    querySelector(selector) { return children[selector] || null; },
  };
}
function collect(attachments, bubbles = [], videos = []) {
  return vm.runInNewContext(script, { URL, location: { href: 'https://muse.ai/thread/fixture' }, document: {
    querySelectorAll(selector) {
      if (selector.startsWith('[data-testid')) return attachments;
      if (selector === 'video') return videos;
      return bubbles;
    },
  }});
}
const poster = element('IMG', { src: 'https://cdn.example/poster.jpg' });
const attachment = element('DIV', { 'data-testid': 'hatch-chat-attachment-presentation-video' }, { img: poster });
assert.equal(collect([attachment]).length, 0, 'poster alone must not be downloaded as video');
attachment.__reactFiberFixture = { memoizedProps: { presentation: { data: { videos: [
  { variants: { original: 'https://cdn.example/final.mp4' }, byteLen: 1234 },
] } } } };
assert.equal(collect([attachment])[0].vSrc, 'https://cdn.example/final.mp4', 'video props win over poster');
const video = element('VIDEO', { src: 'https://cdn.example/real.mp4', duration: 30 });
const link = element('A', { href: 'https://cdn.example/download?id=1', download: 'final_stitched_30s.mp4' });
const results = collect([], [video, link], [video]);
assert.equal(results.length, 2, 'deduplicate video and collect downloadable MP4 link');
assert.equal(results[0].dur, 30);
assert.equal(results[1].hasVideo, true);
const exportedImage = element('A', {href:'https://cdn.example/cast_export.webp',download:'cast_export.webp'});
assert.equal(collect([], [exportedImage])[0].hasVideo,false,'exporting the existing cast image is not a video');
const publicImage = element('IMG', {currentSrc:'https://cdn.example/cast-public.webp',src:'https://cdn.example/cast-public.webp'});
const imageCard = element('DIV', {'data-testid':'hatch-chat-attachment-presentation-image'}, {img:publicImage});
imageCard.__reactFiberFixture = {memoizedProps:{presentation:{data:{images:[{variants:{original:'https://expired.metaaivm.com/media/raw/cast.webp'}}]}}}};
assert.equal(collect([imageCard])[0].iSrc,'https://cdn.example/cast-public.webp','download the displayed public image rather than an internal VM original');
const castAnchor = element('IMG', { src: 'https://cdn.example/cast_anchor.png' });
const withAnchor = collect([], [castAnchor, video], [video]);
assert.equal(withAnchor.filter(item => item.hasVideo).length, 1, 'cast anchor remains intermediate image, not another completed video');
assert.equal(withAnchor.find(item => item.iSrc.endsWith('cast_anchor.png')).hasVideo, false);
assert.equal(collect([], [], [element('VIDEO', { src: 'https://cdn.example/avatar.mp4', excluded: true })]).length, 0);
assert.equal(collect([], [element('IMG', { src: 'https://cdn.example/reference.jpg', excluded: true })]).length, 0);
const ts = require(path.join(root, 'ui/node_modules/typescript'));
const apiSource = ts.transpileModule(fs.readFileSync(path.join(root, 'ui/src/lib/api.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const exportsObject = {};
const dependencies = {};
function loadDependency(specifier) {
  if (dependencies[specifier]) return dependencies[specifier];
  const exports = dependencies[specifier] = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, 'ui/src/lib', specifier + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, { exports, require: loadDependency, URL, Set, Map, Error });
  return exports;
}
vm.runInNewContext(apiSource, { exports: exportsObject, require: loadDependency, window: { location: { origin: 'tauri://localhost' },
  __TAURI__: { core: { invoke: async () => ({ logs: [{ time: '2026-11-24', level: 'warn', message: 'Lỗi video' }, 'legacy log', null] }) } },
}});
exportsObject.api.getLogs().then(logs => {
  assert.equal(logs[0], '2026-11-24 · warn · Lỗi video');
  assert.equal(logs[1], 'legacy log');
  assert.equal(logs[2], '');
  logs.forEach(line => assert.doesNotThrow(() => line.includes('error')));
  console.log('PASS: poster, video props, media links, exclusions, deduplication, log compatibility');
}).catch(error => { console.error(error); process.exitCode = 1; });
