const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const C = require('./core.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

// helper: drive a session with a key string, apply events to ledger
function drive(ledger, sess, keys, rng) {
  let last;
  for (const k of keys) {
    last = C.press(sess, k, { state: C.derive(ledger), rng });
    C.applyEvents(ledger, last.events, 1000);
  }
  return last;
}
const enroll = (ledger, rng, site, choices) => { // choices e.g. '1111' (1=yes 2=no per purpose)
  const s = C.newSession({ site });
  const r = drive(ledger, s, ['1', '1', ...choices.split(''), '2', '1', '1'], rng);
  return { s, r };
};

t('sha256 matches node crypto (incl. multi-block and unicode)', () => {
  for (const x of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'ọ̀rọ̀ àdúrà']) {
    assert.equal(C.sha256hex(x), crypto.createHash('sha256').update(x).digest('hex'));
  }
});

t('ledger verifies and detects tampering anywhere', () => {
  const L = C.makeLedger();
  for (let i = 0; i < 5; i++) C.append(L, 'X', { i }, i);
  assert.equal(C.verify(L).ok, true);
  const copy = JSON.parse(JSON.stringify(L)); copy.entries[2].data.i = 99;
  assert.deepEqual([C.verify(copy).ok, C.verify(copy).brokenAt], [false, 2]);
  const del = JSON.parse(JSON.stringify(L)); del.entries.splice(1, 1);
  assert.equal(C.verify(del).ok, false);
});

t('full English enrolment saves consents and a 6-digit code', () => {
  const L = C.makeLedger(), rng = C.mulberry32(1);
  const { s, r } = enroll(L, rng, 'Ibadan', '1121');
  assert.equal(r.end, true);
  const st = C.derive(L), p = st.participants[s.pid];
  assert.match(s.pid, /^\d{6}$/);
  assert.deepEqual(p.consents, { care_record: true, community_research: true, ai_model_training: false, external_sharing: true });
  assert.match(r.say, /Saved/);
});

t('Pidgin session speaks Pidgin and saves language', () => {
  const L = C.makeLedger(), rng = C.mulberry32(2);
  const s = C.newSession({ site: 'Ibadan' });
  const r1 = drive(L, s, ['2']);
  assert.match(r1.say, /Slum and Rural Health Initiative community health line be this/);
  drive(L, s, ['1', '1', '1', '1', '1', '2', '1', '1'], rng);
  assert.equal(C.derive(L).participants[s.pid].lang, 'pcm');
});

t('saying no to the clinic record saves nothing identifiable', () => {
  const L = C.makeLedger();
  const s = C.newSession({}); const r = drive(L, s, ['1', '1', '2']);
  assert.equal(r.end, true);
  const st = C.derive(L);
  assert.equal(Object.keys(st.participants).length, 0);
  assert.equal(st.declined, 1);
});

t('failed comprehension check twice saves nothing and defers to a CHW visit', () => {
  const L = C.makeLedger(), rng = C.mulberry32(3);
  const s = C.newSession({});
  const r = drive(L, s, ['1', '1', '1', '1', '1', '1', '1', '1'], rng); // tb1 wrong ('1'), wrong again
  assert.equal(r.end, true);
  assert.match(r.say, /community health worker/);
  const st = C.derive(L);
  assert.equal(Object.keys(st.participants).length, 0);
  assert.equal(st.deferred, 1);
});

t('one wrong comprehension answer re-explains then allows a second try', () => {
  const L = C.makeLedger(), rng = C.mulberry32(4);
  const s = C.newSession({});
  const r = drive(L, s, ['1', '1', '1', '1', '1', '1', '1'], rng); // tb1 wrong once
  assert.match(r.say, /Let me explain again/);
  assert.equal(r.end, false);
  const r2 = drive(L, s, ['2', '1', '1'], rng);
  assert.equal(r2.end, true);
  assert.equal(Object.keys(C.derive(L).participants).length, 1);
});

t('9 repeats the last prompt; start-over resets choices', () => {
  const L = C.makeLedger(), s = C.newSession({});
  drive(L, s, ['1', '1']);
  const a = drive(L, s, ['9']);
  assert.match(a.say, /First\. May your community health worker/);
  drive(L, s, ['1', '1', '1', '1', '2', '1', '2']); // confirm -> 2 restart
  assert.equal(s.step, 'purpose'); assert.equal(s.idx, 0);
});

t('returning caller: bad code, then change a choice, then hear choices', () => {
  const L = C.makeLedger(), rng = C.mulberry32(5);
  const { s: e } = enroll(L, rng, 'Ibadan', '1111');
  const s = C.newSession({ mode: 'returning' });
  const bad = drive(L, s, ['1', '1', '2', '3', '4', '5', '6', '#']);
  assert.match(bad.say, /could not find/);
  drive(L, s, [...e.pid.split(''), '#', '2', '3', '2']); // change AI training -> no
  assert.equal(C.derive(L).participants[e.pid].consents.ai_model_training, false);
  const mine = drive(L, s, ['1']);
  assert.match(mine.say, /No to training health AI/);
});

t('withdraw everything sets all to false and logs an erasure request', () => {
  const L = C.makeLedger(), rng = C.mulberry32(6);
  const { s: e } = enroll(L, rng, 'Ibadan', '1111');
  const s = C.newSession({ mode: 'returning' });
  const r = drive(L, s, ['1', ...e.pid.split(''), '#', '4']);
  assert.equal(r.end, true);
  const st = C.derive(L);
  assert.ok(Object.values(st.participants[e.pid].consents).every(v => v === false));
  assert.equal(st.erasures.length, 1);
});

// ---- governance ----
function community(L, rng, site, count, choices) { for (let i = 0; i < count; i++) enroll(L, rng, site, choices); }
const req = (o) => Object.assign({ id: 'r1', requester: 'Univ', use: 'academic_research', purpose: 'community_research', site: 'all', benefitPct: 0, fee: 0, description: 'x' }, o);

t('k-threshold: a small consenting group is denied even if the council approves', () => {
  const L = C.makeLedger(), rng = C.mulberry32(7);
  community(L, rng, 'Kuchingoro', 4, '1111');
  C.submitRequest(L, req({ site: 'Kuchingoro' }), 1);
  const out = C.castVote(L, 'r1', 'l1', 'approve', 2);
  assert.equal(out.status, 'denied');
  assert.match(out.reasons[0], /at least 10/);
});

t('red-line uses are denied outright', () => {
  const L = C.makeLedger(), rng = C.mulberry32(8);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req({ id: 'r2', use: 'insurance_underwriting', purpose: 'external_sharing', benefitPct: 50 }), 1);
  const out = C.castVote(L, 'r2', 'c1', 'approve', 2);
  assert.equal(out.status, 'denied'); assert.match(out.reasons[0], /Red line/);
});

t('benefit floor: AI training with 5% benefit is denied; 10% passes the check', () => {
  const L = C.makeLedger(), rng = C.mulberry32(9);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req({ id: 'a', purpose: 'ai_model_training', use: 'model_development', benefitPct: 5 }), 1);
  assert.equal(C.castVote(L, 'a', 'c1', 'approve', 2).status, 'denied');
  C.submitRequest(L, req({ id: 'b', purpose: 'ai_model_training', use: 'model_development', benefitPct: 10 }), 3);
  assert.equal(C.castVote(L, 'b', 'c1', 'approve', 4).status, 'open');
});

t('research needs 4 of 7 incl. a lived-experience approval; AI needs 5 of 7', () => {
  const L = C.makeLedger(), rng = C.mulberry32(10);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3', 'y1']) C.castVote(L, 'r1', s, 'approve', 2);
  assert.equal(C.derive(L).requests.r1.status, 'open'); // 4 yes, no lived-experience yes
  assert.equal(C.castVote(L, 'r1', 'l1', 'approve', 3).status, 'approved');
  C.submitRequest(L, req({ id: 'ai', purpose: 'ai_model_training', use: 'model_development', benefitPct: 15 }), 4);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'ai', s, 'approve', 5);
  assert.equal(C.derive(L).requests.ai.status, 'open');
  assert.equal(C.castVote(L, 'ai', 'y1', 'approve', 6).status, 'approved');
});

t('a lived-experience block stops a request even with a majority', () => {
  const L = C.makeLedger(), rng = C.mulberry32(11);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3']) C.castVote(L, 'r1', s, 'approve', 2);
  assert.equal(C.castVote(L, 'r1', 'l2', 'block', 3).status, 'blocked');
  assert.throws(() => C.castVote(L, 'r1', 'l1', 'approve', 4), /not open/);
});

t('enough rejections make approval impossible', () => {
  const L = C.makeLedger(), rng = C.mulberry32(12);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req(), 1);
  let out; for (const s of ['c1', 'c2', 'c3', 'y1']) out = C.castVote(L, 'r1', s, 'reject', 2);
  assert.equal(out.status, 'rejected');
});

t('release only includes people whose consent is active, funds the community, and is logged', () => {
  const L = C.makeLedger(), rng = C.mulberry32(13);
  community(L, rng, 'Ibadan', 11, '1111');
  const out = enroll(L, rng, 'Ibadan', '1211'); // this person said NO to research
  C.submitRequest(L, req({ benefitPct: 10, fee: 1000 }), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const e = C.release(L, 'r1', 3);
  assert.equal(e.data.count, 11); assert.ok(!e.data.pids.includes(out.s.pid));
  assert.equal(e.data.fund, 100);
  assert.equal(C.derive(L).fund, 100);
  assert.throws(() => C.release(L, 'r1', 4), /Already released/);
  assert.equal(C.verify(L).ok, true);
});

t('withdrawal after release: future releases exclude them, and the recipient is notified', () => {
  const L = C.makeLedger(), rng = C.mulberry32(14);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const rel = C.release(L, 'r1', 3);
  const pid = rel.data.pids[0];
  const s = C.newSession({ mode: 'returning' });
  drive(L, s, ['1', ...pid.split(''), '#', '2', '2', '2']); // change research -> no
  const st = C.derive(L);
  assert.deepEqual(C.withdrawalNotices(st).map(n => n.pid), [pid]);
  assert.equal(C.eligible(st, 'community_research', 'all').includes(pid), false);
  const told = drive(L, s, ['3']);
  assert.match(told.say, /told to stop using it and delete it/);
});

t('"who used my data" tells a participant who, for what', () => {
  const L = C.makeLedger(), rng = C.mulberry32(15);
  community(L, rng, 'Ibadan', 12, '1111');
  C.submitRequest(L, req({ requester: 'Univ of Ibadan' }), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const pid = C.release(L, 'r1', 3).data.pids[0];
  const s = C.newSession({ mode: 'returning' });
  const r = drive(L, s, ['1', ...pid.split(''), '#', '3']);
  assert.match(r.say, /Univ of Ibadan, for Academic research/);
});

console.log('\n' + n + ' tests passed');
