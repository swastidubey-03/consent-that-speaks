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
// full new call: language 1 (English), continue, adult, answer ('1' = let the council decide, '2' = never), teach-back right, save
const enroll = (ledger, rng, site, choice) => {
  const s = C.newSession({ site });
  const r = drive(ledger, s, ['1', '1', '1', choice, '2', '1', '1'], rng);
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

// ---- the call ----
t('the call asks one question, then saves the choice and a 6-digit code', () => {
  const L = C.makeLedger(), rng = C.mulberry32(1);
  const { s, r } = enroll(L, rng, 'Ibadan', '1');
  assert.equal(r.end, true);
  const st = C.derive(L), p = st.participants[s.pid];
  assert.match(s.pid, /^\d{6}$/);
  assert.equal(p.consent, true);
  assert.match(r.say, /Saved/);
});

t('"never use beyond my care" is saved as a no, and that person is never eligible', () => {
  const L = C.makeLedger(), rng = C.mulberry32(2);
  const { s } = enroll(L, rng, 'Ibadan', '2');
  const st = C.derive(L);
  assert.equal(st.participants[s.pid].consent, false);
  assert.equal(C.eligible(st, 'all').includes(s.pid), false);
});

t('the intro says saying no never changes care, and the call is separate from the health worker', () => {
  const s = C.newSession({});
  const r = C.press(s, '1', { state: C.derive(C.makeLedger()), rng: Math.random });
  assert.match(r.say, /a day after your visit/);
  assert.match(r.say, /separate from your health worker/);
  assert.match(r.say, /Saying no will never change the care you get/);
});

t('Pidgin session speaks Pidgin and saves language', () => {
  const L = C.makeLedger(), rng = C.mulberry32(3);
  const s = C.newSession({ site: 'Ibadan' });
  const r1 = drive(L, s, ['2']);
  assert.match(r1.say, /Slum and Rural Health Initiative community health line dey call you/);
  drive(L, s, ['1', '1', '1', '2', '1', '1'], rng);
  assert.equal(C.derive(L).participants[s.pid].lang, 'pcm');
});

t('under-18s: the call stops, nothing identifiable is saved, care is unchanged', () => {
  const L = C.makeLedger();
  const s = C.newSession({}); const r = drive(L, s, ['1', '1', '2']);
  assert.equal(r.end, true);
  assert.match(r.say, /only for people aged 18 and over/);
  assert.match(r.say, /your care does not change/);
  const st = C.derive(L);
  assert.equal(Object.keys(st.participants).length, 0);
  assert.equal(st.underAge, 1);
});

t('failed comprehension check twice saves nothing and defers to a CHW visit', () => {
  const L = C.makeLedger(), rng = C.mulberry32(4);
  const s = C.newSession({});
  const r = drive(L, s, ['1', '1', '1', '1', '1', '1'], rng); // lang, continue, adult, choice, tb1 wrong, tb1 wrong again
  assert.equal(r.end, true);
  assert.match(r.say, /community health worker/);
  const st = C.derive(L);
  assert.equal(Object.keys(st.participants).length, 0);
  assert.equal(st.deferred, 1);
});

t('one wrong comprehension answer re-explains then allows a second try', () => {
  const L = C.makeLedger(), rng = C.mulberry32(5);
  const s = C.newSession({});
  const r = drive(L, s, ['1', '1', '1', '1', '1'], rng); // tb1 wrong once
  assert.match(r.say, /Let me explain again/);
  assert.equal(r.end, false);
  const r2 = drive(L, s, ['2', '1', '1'], rng);
  assert.equal(r2.end, true);
  assert.equal(Object.keys(C.derive(L).participants).length, 1);
});

t('9 repeats the last prompt; start-over resets the choice', () => {
  const L = C.makeLedger(), s = C.newSession({});
  drive(L, s, ['1', '1', '1']);
  const a = drive(L, s, ['9']);
  assert.match(a.say, /Here is the question/);
  drive(L, s, ['2', '2', '1', '2']); // choice 2, teach-back right, right, confirm -> 2 restart
  assert.equal(s.step, 'question'); assert.equal(s.choice, null);
});

t('returning caller: bad code, then change the choice, then hear it', () => {
  const L = C.makeLedger(), rng = C.mulberry32(6);
  const { s: e } = enroll(L, rng, 'Ibadan', '1');
  const s = C.newSession({ mode: 'returning' });
  const bad = drive(L, s, ['1', '1', '2', '3', '4', '5', '6', '#']);
  assert.match(bad.say, /could not find/);
  drive(L, s, [...e.pid.split(''), '#', '2', '2']); // change -> never use beyond my care
  assert.equal(C.derive(L).participants[e.pid].consent, false);
  const mine = drive(L, s, ['1']);
  assert.match(mine.say, /Never use my information beyond my care/);
});

t('leaving takes one call: withdraw everything sets the choice to no and logs an erasure request', () => {
  const L = C.makeLedger(), rng = C.mulberry32(7);
  const { s: e } = enroll(L, rng, 'Ibadan', '1');
  const s = C.newSession({ mode: 'returning' });
  const r = drive(L, s, ['1', ...e.pid.split(''), '#', '4']);
  assert.equal(r.end, true);
  const st = C.derive(L);
  assert.equal(st.participants[e.pid].consent, false);
  assert.equal(st.erasures.length, 1);
});

// ---- the council ----
function community(L, rng, site, count, choice) { for (let i = 0; i < count; i++) enroll(L, rng, site, choice || '1'); }
const req = (o) => Object.assign({ id: 'r1', requester: 'Univ', use: 'academic_research', site: 'all', benefitPct: 0, fee: 0, licenceMonths: 12, description: 'x' }, o);

t('k-threshold: a small group is denied even if the council approves', () => {
  const L = C.makeLedger(), rng = C.mulberry32(8);
  community(L, rng, 'Kuchingoro', 4);
  C.submitRequest(L, req({ site: 'Kuchingoro' }), 1);
  const out = C.castVote(L, 'r1', 'l1', 'approve', 2);
  assert.equal(out.status, 'denied');
  assert.match(out.reasons[0], /at least 10/);
});

t('red-line uses are denied outright', () => {
  const L = C.makeLedger(), rng = C.mulberry32(9);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req({ id: 'r2', use: 'insurance_underwriting', benefitPct: 50 }), 1);
  const out = C.castVote(L, 'r2', 'c1', 'approve', 2);
  assert.equal(out.status, 'denied'); assert.match(out.reasons[0], /Red line/);
});

t('commercial users must pay into the community fund: 5% is denied, 10% passes the check', () => {
  const L = C.makeLedger(), rng = C.mulberry32(10);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req({ id: 'a', use: 'model_development', benefitPct: 5 }), 1);
  assert.equal(C.castVote(L, 'a', 'c1', 'approve', 2).status, 'denied');
  C.submitRequest(L, req({ id: 'b', use: 'model_development', benefitPct: 10 }), 3);
  assert.equal(C.castVote(L, 'b', 'c1', 'approve', 4).status, 'open');
  assert.equal(C.isCommercial('academic_research'), false);
});

t('every licence must expire: none, or longer than 24 months, is denied', () => {
  const L = C.makeLedger(), rng = C.mulberry32(11);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req({ id: 'f', licenceMonths: 0 }), 1);
  const a = C.castVote(L, 'f', 'c1', 'approve', 2);
  assert.equal(a.status, 'denied'); assert.match(a.reasons[0], /must expire/);
  C.submitRequest(L, req({ id: 'g', licenceMonths: 36 }), 3);
  const b = C.castVote(L, 'g', 'c1', 'approve', 4);
  assert.equal(b.status, 'denied'); assert.match(b.reasons[0], /longer than the 24 months/);
});

t('non-commercial needs 4 of 7 incl. a lived-experience approval; commercial needs 5 of 7', () => {
  const L = C.makeLedger(), rng = C.mulberry32(12);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3', 'y1']) C.castVote(L, 'r1', s, 'approve', 2);
  assert.equal(C.derive(L).requests.r1.status, 'open'); // 4 yes, no lived-experience yes
  assert.equal(C.castVote(L, 'r1', 'l1', 'approve', 3).status, 'approved');
  C.submitRequest(L, req({ id: 'ai', use: 'model_development', benefitPct: 15 }), 4);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'ai', s, 'approve', 5);
  assert.equal(C.derive(L).requests.ai.status, 'open');
  assert.equal(C.castVote(L, 'ai', 'y1', 'approve', 6).status, 'approved');
});

t('a lived-experience block stops a request even with a majority', () => {
  const L = C.makeLedger(), rng = C.mulberry32(13);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3']) C.castVote(L, 'r1', s, 'approve', 2);
  assert.equal(C.castVote(L, 'r1', 'l2', 'block', 3).status, 'blocked');
  assert.throws(() => C.castVote(L, 'r1', 'l1', 'approve', 4), /not open/);
});

t('enough rejections make approval impossible: the council can say no', () => {
  const L = C.makeLedger(), rng = C.mulberry32(14);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req(), 1);
  let out; for (const s of ['c1', 'c2', 'c3', 'y1']) out = C.castVote(L, 'r1', s, 'reject', 2);
  assert.equal(out.status, 'rejected');
});

t('"yes on our terms" needs the terms written down, and they travel into the licence', () => {
  const L = C.makeLedger(), rng = C.mulberry32(15);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req(), 1);
  assert.throws(() => C.castVote(L, 'r1', 'c1', 'approve_terms', 2, ''), /terms/);
  C.castVote(L, 'r1', 'c1', 'approve_terms', 2, 'Results first to the council, in Yoruba and Pidgin');
  for (const s of ['c2', 'y1']) C.castVote(L, 'r1', s, 'approve', 3);
  const out = C.castVote(L, 'r1', 'l1', 'approve', 4);
  assert.equal(out.status, 'approved');
  assert.deepEqual(out.terms, ['Results first to the council, in Yoruba and Pidgin']);
  const e = C.release(L, 'r1', 5);
  assert.deepEqual(e.data.terms, ['Results first to the council, in Yoruba and Pidgin']);
});

t('release covers only people who chose the council, pays the fund, carries an expiry, and is logged', () => {
  const L = C.makeLedger(), rng = C.mulberry32(16);
  community(L, rng, 'Ibadan', 11);
  const out = enroll(L, rng, 'Ibadan', '2'); // this person said NEVER
  C.submitRequest(L, req({ use: 'model_development', benefitPct: 10, fee: 1000, licenceMonths: 6 }), 1);
  for (const s of ['c1', 'c2', 'c3', 'y1', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const e = C.release(L, 'r1', 3);
  assert.equal(e.data.count, 11); assert.ok(!e.data.pids.includes(out.s.pid));
  assert.equal(e.data.fund, 100);
  assert.equal(C.derive(L).fund, 100);
  assert.equal(e.data.expiresTs, 3 + 6 * C.MONTH);
  assert.equal(e.data.retrainOnWithdrawal, true); assert.equal(e.data.findingsFirst, true);
  assert.throws(() => C.release(L, 'r1', 4), /Already released/);
  assert.equal(C.verify(L).ok, true);
});

t('withdrawal after release: future releases exclude them, and the recipient must stop and retrain', () => {
  const L = C.makeLedger(), rng = C.mulberry32(17);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req(), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const rel = C.release(L, 'r1', 3);
  const pid = rel.data.pids[0];
  const s = C.newSession({ mode: 'returning' });
  drive(L, s, ['1', ...pid.split(''), '#', '2', '2']); // change -> never
  const st = C.derive(L);
  assert.deepEqual(C.withdrawalNotices(st).map(x => [x.pid, x.retrain]), [[pid, true]]);
  assert.equal(C.eligible(st, 'all').includes(pid), false);
  const told = drive(L, s, ['3']);
  assert.match(told.say, /told to stop using it and to retrain without it/);
});

t('an expired licence owes no further notices', () => {
  const L = C.makeLedger(), rng = C.mulberry32(18);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req({ licenceMonths: 1 }), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', 2);
  const rel = C.release(L, 'r1', 3);
  const pid = rel.data.pids[0];
  const s = C.newSession({ mode: 'returning' });
  drive(L, s, ['1', ...pid.split(''), '#', '2', '2']);
  const st = C.derive(L);
  assert.equal(C.withdrawalNotices(st).length, 1);               // still in licence
  assert.equal(C.withdrawalNotices(st, 3 + 2 * C.MONTH).length, 0); // licence ended
});

t('"who used my data" says who, for what, and when their licence ends', () => {
  const L = C.makeLedger(), rng = C.mulberry32(19);
  community(L, rng, 'Ibadan', 12);
  C.submitRequest(L, req({ requester: 'Univ of Ibadan' }), Date.UTC(2027, 0, 1));
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'r1', s, 'approve', Date.UTC(2027, 0, 2));
  const pid = C.release(L, 'r1', Date.UTC(2027, 0, 3)).data.pids[0];
  const s = C.newSession({ mode: 'returning' });
  const r = drive(L, s, ['1', ...pid.split(''), '#', '3']);
  assert.match(r.say, /Univ of Ibadan, for Academic research/);
  assert.match(r.say, /licence ends on 2027-12-29/); // 12 months counted as 12 x 30 days from release on 3 Jan 2027
});

t('the public log can be heard on the call: recent council decisions, newest first', () => {
  const L = C.makeLedger(), rng = C.mulberry32(20);
  community(L, rng, 'Ibadan', 12);
  const { s: e } = enroll(L, rng, 'Ibadan', '1');
  const s0 = C.newSession({ mode: 'returning' });
  assert.match(drive(L, s0, ['1', ...e.pid.split(''), '#', '5']).say, /has not decided any requests yet/);
  C.submitRequest(L, req({ id: 'x', requester: 'Univ of Ibadan' }), 1);
  for (const s of ['c1', 'c2', 'c3', 'l1']) C.castVote(L, 'x', s, 'approve', 2);
  C.submitRequest(L, req({ id: 'y', requester: 'Insurer', use: 'insurance_underwriting' }), 3);
  C.castVote(L, 'y', 'c1', 'approve', 4);
  const s1 = C.newSession({ mode: 'returning' });
  const say = drive(L, s1, ['1', ...e.pid.split(''), '#', '5']).say;
  assert.match(say, /Insurer, for Insurance underwriting: not allowed by the rules\. Univ of Ibadan, for Academic research: approved\./);
});

console.log('\n' + n + ' tests passed');
