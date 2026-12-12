const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const api = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/screenAnalytics.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: api, AbortController });
const settle = () => new Promise(setImmediate);
function fixture(send) {
    let time = 0, id = 0;
    const batches = [];
    const tracker = api.createScreenTracker({ now: () => time, makeId: () => `event-${++id}`,
        send: send ?? (async (token, events) => batches.push({ token, events })) });
    return { tracker, batches, at: t => time = t, events: () => batches.flatMap(b => b.events) };
}
test('routes exclude auth and params, classify time screen correctly, split video tabs', () => {
    assert.equal(api.screenForRoute(['(tabs)'], 'shorts'), 'home');
    assert.equal(api.screenForRoute([], 'shorts'), null);
    assert.equal(api.screenForRoute(['(routes)', 'login'], 'shorts'), null);
    assert.equal(api.screenForRoute(['(routes)', 'loving'], 'shorts'), 'orthodontic_time');
    assert.equal(api.screenForRoute(['(routes)', 'image-gallery', 'patient-123'], 'shorts'), 'gallery');
    for (const tab of ['shorts', 'videos', 'saved']) {
        assert.equal(api.screenForRoute(['(routes)', 'video'], tab), tab === 'saved' ? 'saved_videos' : tab);
    }
});
test('rerenders do not count visits; navigation and returning do', async () => {
    const f = fixture();
    f.tracker.update('home', true, 'A');
    f.at(1000); f.tracker.update('home', true, 'A');
    f.at(2000); f.tracker.update('shorts', true, 'A');
    f.at(5000); f.tracker.update('home', true, 'A');
    await f.tracker.flush();
    assert.equal(f.events().reduce((n, e) => n + e.visits, 0), 3);
    assert.equal(f.events().filter(e => e.screen === 'home').reduce((n, e) => n + e.duration_ms, 0), 2000);
    assert.equal(f.events().filter(e => e.screen === 'shorts').reduce((n, e) => n + e.duration_ms, 0), 3000);
});
test('background and suspended timer gaps are not included in duration', async () => {
    const f = fixture(); f.tracker.update('home', true, 'A');
    f.at(5000); f.tracker.update('home', false, 'A'); await settle();
    f.at(100000); f.tracker.update('home', true, 'A');
    f.at(200000); await f.tracker.flush();
    assert.equal(f.events().reduce((n, e) => n + e.duration_ms, 0), 5000);
    assert.equal(f.events().reduce((n, e) => n + e.visits, 0), 2);
});
test('logout and token replacement cannot attach old buffers to a new identity', async () => {
    const f = fixture(); f.tracker.update('home', true, null); await f.tracker.flush();
    assert.equal(f.batches.length, 0);
    f.tracker.update('home', true, 'A'); f.at(5000);
    f.tracker.update(null, true, null);
    f.tracker.update('shorts', true, 'B'); await f.tracker.flush();
    assert.equal(f.batches.length, 1); assert.equal(f.batches[0].token, 'B');
    assert.ok(f.events().every(e => e.screen === 'shorts' && e.duration_ms === 0));
});
test('failed batches are dropped without retry; queue is bounded', async () => {
    let calls = 0;
    const f = fixture(async (_, events) => { calls++; assert.ok(events.length <= 50); throw Error('offline'); });
    for (let i = 0; i < 200; i++) f.tracker.update(i % 2 ? 'home' : 'shorts', true, 'A');
    await f.tracker.flush(); await f.tracker.flush(); assert.equal(calls, 1);
});
test('overlapping flushes do not duplicate events and IDs remain unique', async () => {
    let finish; const events = [];
    const f = fixture(async (_, batch) => { events.push(...batch); await new Promise(resolve => finish = resolve); });
    f.tracker.update('home', true, 'A'); const first = f.tracker.flush();
    f.at(1000); await f.tracker.flush(); assert.equal(events.length, 1);
    finish(); await first;
    const second = f.tracker.flush(); finish(); await second;
    assert.equal(events.reduce((n, e) => n + e.duration_ms, 0), 1000);
    assert.equal(new Set(events.map(e => e.event_id)).size, events.length);
});
test('identity boundary aborts a pending request and discards buffered old profile time', async () => {
    let signal, finish;
    const tracker = api.createScreenTracker({ makeId: () => 'identity-event', send: async (_, events, current) => {
        signal = current; await new Promise(resolve => finish = resolve);
    } });
    tracker.update('account', true, 'same-jwt');
    const pending = tracker.flush();
    tracker.update(null, false, null);
    assert.equal(signal.aborted, true);
    finish(); await pending;
});
