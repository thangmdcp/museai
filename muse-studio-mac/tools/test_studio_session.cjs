const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'ui/node_modules/typescript'));
const source = fs.readFileSync(path.join(root, 'ui/src/lib/studio-session.ts'), 'utf8');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: exportsObject, Set, Error, URL });
const { rowCharacterMode, rowCharacterImages, generatedCharacters, findStudioVideoTask, createRowsResource, canRecoverRow, recoverBatch, applyRecoveryResult, canonicalMediaUrl, reconcileCompletedRow } = exportsObject;
const row = (id, patch = {}) => ({ id, taskId: `task_${id}`, status: 'error', submission: 'sent', thread_url: 'https://muse.ai/thread/fixture', ...patch });

async function main() {
  const explicitAi = { characterMode: 'generated', modelImage: 'old-face', kolImages: ['old-face'], kolImage: 'old-face', voiceSample: 'old-clone' };
  assert.equal(rowCharacterMode(explicitAi), 'generated');
  assert.equal(rowCharacterImages(explicitAi).length, 0, 'explicit AI mode ignores every stale face');
  assert.equal(rowCharacterMode({}), 'generated', 'legacy rows without own references must not take the global default KOL');
  assert.deepEqual(Array.from(rowCharacterImages({ kolImages: ['kol1','kol2'] })), ['kol1','kol2']);
  const cleared = generatedCharacters({ ...explicitAi, characterMode: 'reference', creativePlan: { version: 3 } });
  assert.equal(cleared.voiceSample, undefined);
  assert.equal(cleared.creativePlan, undefined);
  assert.equal(rowCharacterImages(cleared).length, 0);
  assert.equal(rowCharacterImages({ characterMode: 'reference', kolImages: ['kol'] }, true).length, 0, 'POV remains separate');

  const productRow = row('creative', { title: 'Kệ sách', taskId: undefined, status: 'ready' });
  const writer = { id: 'chat', mode: 'chat', status: 'succeeded', prompt: 'Viết kịch bản Kệ sách', internal_parent: 'prepare' };
  const prepare = { id: 'prepare', mode: 'creative', status: 'succeeded', prompt: 'Kệ sách', row_id: productRow.id };
  const renderChild = { id: 'render_child', mode: 'video', status: 'succeeded', prompt: 'Kệ sách', internal_parent: 'pipeline' };
  assert.equal(findStudioVideoTask([writer,prepare,renderChild], productRow), undefined, 'preview/chat completion must never mark a product video done');
  const pipeline = { id: 'pipeline', mode: 'video', status: 'running', prompt: 'Kệ sách', row_id: productRow.id };
  assert.equal(findStudioVideoTask([writer,prepare,renderChild,pipeline], productRow), pipeline, 'only the video workflow owns progress');
  assert.equal(findStudioVideoTask([pipeline], { ...productRow, id: 'new-same-product', taskId: undefined }), undefined, 'a new row with the same title must not inherit an old video or script');
  assert.equal(findStudioVideoTask([pipeline], { ...productRow, id: 'legacy', taskId: pipeline.id }), pipeline, 'explicit legacy task association remains valid');

  const signedA = 'http://127.0.0.1:18638/v1/media/video%5Ffinal%2Emp4?expires=10&signature=first';
  const signedB = 'http://127.0.0.1:19000/admin/media/video_final.mp4?expires=20&signature=second';
  assert.equal(canonicalMediaUrl(signedA), canonicalMediaUrl(signedB));
  assert.equal(canonicalMediaUrl('/admin/media/D%C3%A9p%20m%E1%BB%9Bi.mp4'), '/v1/media/D%C3%A9p%20m%E1%BB%9Bi.mp4');
  assert.notEqual(canonicalMediaUrl('https://cdn.example/video.mp4?v=1'), canonicalMediaUrl('https://cdn.example/video.mp4?v=2'), 'do not conflate remote files');
  const completed = row('stable', { status: 'done', progress: 100, videoUrl: signedA });
  let writes = 0;
  for (let tick = 0; tick < 100; tick++) {
    if (reconcileCompletedRow(completed, completed.taskId, signedB + tick) !== completed) writes++;
  }
  assert.equal(writes, 0, 'rotating signatures must never trigger another full batch save');
  const changed = reconcileCompletedRow(completed, completed.taskId, '/v1/media/new.mp4');
  assert.notEqual(changed, completed, 'a genuinely different video must update');
  assert.equal(changed.videoUrl, '/v1/media/new.mp4');
  const firstCompletion = reconcileCompletedRow(row('fresh'), 'task_fresh', signedA);
  assert.equal(firstCompletion.status, 'done');
  assert.equal(firstCompletion.videoUrl, '/v1/media/video_final.mp4');
  assert.equal(reconcileCompletedRow(firstCompletion, 'task_fresh', signedB), firstCompletion, 'save completion once');
  const review = applyRecoveryResult(row('review', { videoUrl: '/stale.mp4' }), {task:{id:'task_review', status:'needs_review', quality:{issues:['CTA cần xem']}}, thread:''});
  assert.equal(review.status, 'needs_review');
  assert.equal(review.videoUrl, undefined, 'a draft must not inherit an old completed video');
  assert.equal(canRecoverRow(review), false, 'review must not trigger a fresh generation');
  let calls = 0, resolveRead;
  const loadedRows = [row('a')];
  const resource = createRowsResource(() => { calls++; return new Promise(resolve => { resolveRead = resolve }); });
  const initial = resource.load();
  assert.equal(initial, resource.load(), 'share a delayed read while switching views');
  assert.equal(calls, 1);
  resolveRead(loadedRows);
  assert.equal(await initial, loadedRows);
  assert.equal(await resource.load(), loadedRows, 'return cached rows after returning to Studio');
  assert.equal(calls, 1, 'do not reload the large product payload');

  let attempts = 0;
  const retry = createRowsResource(async () => {
    attempts++;
    if (attempts === 1) throw new Error('offline');
    return [];
  });
  await assert.rejects(retry.load(), /offline/);
  assert.equal((await retry.load()).length, 0, 'a successful empty read stays empty, with no sample products');
  assert.equal(attempts, 2);
  await assert.rejects(createRowsResource(async () => null).load(), /không hợp lệ/);

  assert.equal(canRecoverRow(row('a')), true);
  assert.equal(canRecoverRow(row('legacy', { submission: undefined, thread_url: undefined, errorMsg: 'Kiểm tra thread trước khi chạy lại' })), true);
  for (const patch of [{ status: 'done' }, { status: 'rendering' }, { status: 'queued' }, { taskId: undefined }, { videoUrl: '/final.mp4' }, { submission: 'not_sent', thread_url: undefined }]) {
    assert.equal(canRecoverRow(row('a', patch)), false);
  }

  const received = [], callbacks = [];
  let active = 0;
  const items = [row('a'), row('bad'), row('a'), row('done', { status: 'done' }), row('b')].map(row => ({ row, thread: row.thread_url }));
  const results = await recoverBatch(items, async id => {
    active++;
    assert.equal(active, 1, 'recovery requests are sequential');
    received.push(id);
    await Promise.resolve();
    active--;
    if (id === 'task_bad') throw new Error('thread unavailable');
    return { task: { id, status: 'recovering', submission: 'sent' } };
  }, result => callbacks.push(result));
  assert.deepEqual(received, ['task_a', 'task_bad', 'task_b'], 'recover only the selected eligible tasks, deduplicate by task ID');
  assert.equal(results.length, 3);
  assert.equal(callbacks.length, 3);
  assert.equal(results[1].error, 'thread unavailable', 'continue after a per-task failure');
  assert.equal(applyRecoveryResult(row('a'), results[0]).status, 'rendering');
  assert.equal(applyRecoveryResult(row('bad'), results[1]).status, 'error');
  const done = applyRecoveryResult(row('a'), { thread: 'thread', task: { id: 'task_a', status: 'succeeded', result: { video: { url: '/final.mp4' } } } });
  assert.equal(done.status, 'done', 'an already completed task must not become rendering');
  assert.equal(done.videoUrl, '/final.mp4');
  assert.equal(applyRecoveryResult(row('a'), { thread: 'thread', task: { id: 'task_a', status: 'interrupted', error: 'Muse 503' } }).errorMsg, 'Muse 503');
  console.log('PASS: stable signed media identity/no repeated saves, delayed loading/cache, retry/empty/error reads, selection eligibility, sequential/deduplicated batch recovery, partial failures, returned task states');
}
main().catch(error => { console.error(error); process.exitCode = 1 });
