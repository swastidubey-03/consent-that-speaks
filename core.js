/* Consent That Speaks - core engine (no dependencies, runs in browser and Node).
 * 1. tamper-evident ledger (hash chain)
 * 2. state derived by replaying the ledger
 * 3. community-council policy: k-threshold, red lines, benefit floor, votes, lived-experience block
 * 4. voice/keypad consent session (IVR-style state machine), English + Naija Pidgin
 * SIMULATION ONLY: no telephony, no real participants. Pidgin text needs native-speaker review. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ConsentCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- SHA-256 (sync, so it works the same everywhere) ----------
  function sha256hex(str) {
    const bytes = new TextEncoder().encode(str);
    const primes = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n);
    const frac = x => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
    const K = primes.map(p => frac(Math.cbrt(p)));
    const H = primes.slice(0, 8).map(p => frac(Math.sqrt(p)));
    const l = bytes.length, total = ((l + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(bytes); buf[l] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor((l * 8) / 4294967296));
    dv.setUint32(total - 4, (l * 8) >>> 0);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    const w = new Uint32Array(64);
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
  }

  // ---------- Ledger ----------
  const makeLedger = () => ({ entries: [] });
  function bodyOf(e) { return JSON.stringify({ seq: e.seq, ts: e.ts, type: e.type, data: e.data, prev: e.prev }); }
  function append(ledger, type, data, ts) {
    const n = ledger.entries.length;
    const e = { seq: n, ts: ts == null ? Date.now() : ts, type, data, prev: n ? ledger.entries[n - 1].hash : 'GENESIS' };
    e.hash = sha256hex(bodyOf(e));
    ledger.entries.push(e);
    return e;
  }
  function verify(ledger) {
    let prev = 'GENESIS';
    for (let i = 0; i < ledger.entries.length; i++) {
      const e = ledger.entries[i];
      if (e.seq !== i || e.prev !== prev || e.hash !== sha256hex(bodyOf(e))) return { ok: false, brokenAt: i };
      prev = e.hash;
    }
    return { ok: true, brokenAt: -1, length: ledger.entries.length, head: prev };
  }

  // ---------- Policy (this is what the community charter would set) ----------
  const PURPOSES = ['care_record', 'community_research', 'ai_model_training', 'external_sharing'];
  const PURPOSE_LABEL = {
    en: { care_record: 'your clinic record', community_research: 'community research', ai_model_training: 'training health AI', external_sharing: 'sharing with outside groups' },
    pcm: { care_record: 'your clinic record', community_research: 'research for your community', ai_model_training: 'to train AI for health work', external_sharing: 'to share with outside groups' }
  };
  const USES = {
    academic_research: 'Academic research',
    public_health_programme: 'Public health programme',
    model_development: 'AI model development',
    insurance_underwriting: 'Insurance underwriting',
    employment_screening: 'Employment screening',
    advertising_targeting: 'Advertising targeting',
    law_enforcement_no_court_order: 'Law enforcement without a court order'
  };
  const POLICY = {
    K_MIN: 10, // never release a group smaller than this (re-identification risk)
    seats: [
      { id: 'c1', name: 'Community health worker A', role: 'chw' },
      { id: 'c2', name: 'Community health worker B', role: 'chw' },
      { id: 'c3', name: 'Community health worker C', role: 'chw' },
      { id: 'y1', name: 'Young person A', role: 'youth' },
      { id: 'y2', name: 'Young person B', role: 'youth' },
      { id: 'l1', name: 'Lived-experience member A', role: 'lived' },
      { id: 'l2', name: 'Lived-experience member B', role: 'lived' }
    ],
    purposes: {
      community_research: { need: 4, minBenefitPct: 0 },   // simple majority of 7
      ai_model_training: { need: 5, minBenefitPct: 10 },   // 2/3 supermajority
      external_sharing: { need: 5, minBenefitPct: 10 }
    },
    redLines: ['insurance_underwriting', 'employment_screening', 'advertising_targeting', 'law_enforcement_no_court_order']
  };

  // ---------- State = replay of the ledger ----------
  function derive(ledger) {
    const st = { participants: {}, requests: {}, accesses: [], declined: 0, deferred: 0, erasures: [], fund: 0 };
    for (const e of ledger.entries) {
      const d = e.data;
      switch (e.type) {
        case 'ENROLLED': st.participants[d.pid] = { pid: d.pid, lang: d.lang, site: d.site, channel: d.channel, enrolledAt: e.ts, consents: {}, changed: {} }; break;
        case 'CONSENT_SET': { const p = st.participants[d.pid]; if (p) { p.consents[d.purpose] = d.value; p.changed[d.purpose] = e.seq; } break; }
        case 'DECLINED': st.declined++; break;
        case 'DEFERRED': st.deferred++; break;
        case 'ERASURE_REQUESTED': st.erasures.push({ pid: d.pid, seq: e.seq, ts: e.ts }); break;
        case 'REQUEST_SUBMITTED': st.requests[d.id] = Object.assign({}, d, { votes: {}, status: 'open', reasons: [], submittedSeq: e.seq }); break;
        case 'VOTE': { const r = st.requests[d.id]; if (r) r.votes[d.seat] = d.choice; break; }
        case 'REQUEST_DECIDED': { const r = st.requests[d.id]; if (r) { r.status = d.status; r.reasons = d.reasons || []; } break; }
        case 'ACCESS_RELEASED': st.accesses.push(Object.assign({ seq: e.seq, ts: e.ts }, d)); st.fund += d.fund || 0; break;
      }
    }
    return st;
  }

  // ---------- Access rules ----------
  function eligible(st, purpose, site) {
    return Object.values(st.participants)
      .filter(p => p.consents[purpose] === true && p.consents.care_record === true && (!site || site === 'all' || p.site === site))
      .map(p => p.pid);
  }
  function checkRequest(st, req) {
    const reasons = [];
    const rule = POLICY.purposes[req.purpose];
    if (!rule) reasons.push('Unknown purpose: ' + req.purpose);
    if (POLICY.redLines.includes(req.use)) reasons.push('Red line: "' + (USES[req.use] || req.use) + '" is never allowed');
    if (rule && !(Number(req.benefitPct) >= rule.minBenefitPct)) reasons.push('Benefit share ' + (Number(req.benefitPct) || 0) + '% is below the required ' + rule.minBenefitPct + '%');
    const el = eligible(st, req.purpose, req.site);
    if (el.length < POLICY.K_MIN) reasons.push('Only ' + el.length + ' people consented for this use here; at least ' + POLICY.K_MIN + ' are needed so nobody can be singled out');
    return { ok: reasons.length === 0, reasons, eligible: el };
  }
  function decide(st, req) {
    const chk = checkRequest(st, req);
    if (!chk.ok) return { status: 'denied', reasons: chk.reasons };
    const rule = POLICY.purposes[req.purpose];
    const votes = Object.entries(req.votes);
    const role = id => (POLICY.seats.find(s => s.id === id) || {}).role;
    if (votes.some(([id, c]) => c === 'block' && role(id) === 'lived')) return { status: 'blocked', reasons: ['A lived-experience member blocked this request'] };
    const yes = votes.filter(([, c]) => c === 'approve');
    const no = votes.filter(([, c]) => c === 'reject').length;
    const livedYes = yes.some(([id]) => role(id) === 'lived');
    if (yes.length >= rule.need && livedYes) return { status: 'approved', reasons: [] };
    if (no > POLICY.seats.length - rule.need) return { status: 'rejected', reasons: ['Too many rejections to reach ' + rule.need + ' of ' + POLICY.seats.length] };
    if (yes.length >= rule.need && !livedYes) return { status: 'open', reasons: ['Needs at least one lived-experience member to approve'] };
    return { status: 'open', reasons: [] };
  }
  function submitRequest(ledger, req, ts) { return append(ledger, 'REQUEST_SUBMITTED', req, ts); }
  function castVote(ledger, id, seat, choice, ts) {
    const st = derive(ledger);
    if (!st.requests[id] || st.requests[id].status !== 'open') throw new Error('Request is not open');
    if (!POLICY.seats.some(s => s.id === seat)) throw new Error('Unknown council seat');
    if (!['approve', 'reject', 'block'].includes(choice)) throw new Error('Bad vote');
    append(ledger, 'VOTE', { id, seat, choice }, ts);
    const st2 = derive(ledger);
    const out = decide(st2, st2.requests[id]);
    if (out.status !== 'open') append(ledger, 'REQUEST_DECIDED', { id, status: out.status, reasons: out.reasons }, ts);
    return out;
  }
  // Release happens only for an approved request, and only for people whose consent is active right now.
  function release(ledger, id, ts) {
    const st = derive(ledger);
    const r = st.requests[id];
    if (!r || r.status !== 'approved') throw new Error('Request is not approved');
    if (st.accesses.some(a => a.requestId === id)) throw new Error('Already released');
    const chk = checkRequest(st, r);
    if (!chk.ok) throw new Error('Cannot release: ' + chk.reasons.join('; '));
    const fee = Number(r.fee) || 0, pct = Number(r.benefitPct) || 0;
    return append(ledger, 'ACCESS_RELEASED', { requestId: id, requester: r.requester, purpose: r.purpose, use: r.use, site: r.site, pids: chk.eligible, count: chk.eligible.length, fee, benefitPct: pct, fund: Math.round(fee * pct) / 100 }, ts);
  }
  // People who withdrew after a release: the recipient must be told to stop using and delete.
  function withdrawalNotices(st) {
    const out = [];
    for (const a of st.accesses) {
      for (const pid of a.pids) {
        const p = st.participants[pid];
        if (p && p.consents[a.purpose] === false && p.changed[a.purpose] > a.seq) out.push({ requestId: a.requestId, requester: a.requester, pid });
      }
    }
    return out;
  }

  // ---------- Voice/keypad session ----------
  const TEXT = {
    en: {
      lang: 'For English, press 1. For Naija Pidgin, press 2.',
      intro: 'Hello. This is the community health line of the Slum and Rural Health Initiative. We want to ask how your health information may be used. This is your choice. Saying no will never change the care you get. Press 1 to continue. Press 2 to stop. Press 9 to hear this again.',
      p_care_record: 'First. May your community health worker keep a record of your health visits, to look after you? Only your health worker and clinic can see it. Press 1 for yes. Press 2 for no. Press 9 to hear this again.',
      p_community_research: 'Second. May your record, with your name taken off, be used by researchers to understand health problems in your community? A council of community members, including young people and people with lived experience, must approve every request. Press 1 for yes. Press 2 for no. Press 9 to hear this again.',
      p_ai_model_training: 'Third. May your record, with your name taken off, be used to train computer programs, called AI, that help health workers? The council must approve every request by a large majority, and part of any money earned goes back to your community. Press 1 for yes. Press 2 for no. Press 9 to hear this again.',
      p_external_sharing: 'Fourth. May your record, with your name taken off, be shared with outside groups such as government agencies or companies? The council must approve every request by a large majority, some uses are never allowed, and part of any money earned goes back to your community. Press 1 for yes. Press 2 for no. Press 9 to hear this again.',
      tb1: 'A quick check, to be sure we explained well. If you say no to something, will your care stop? Press 1 for yes. Press 2 for no.',
      tb2: 'Can you change your mind later? Press 1 for yes. Press 2 for no.',
      retry: 'Let me explain again. Saying no never stops your care. And you can change your mind at any time by calling this line.',
      deferred: 'Thank you. A community health worker will visit to explain in person. Nothing has been saved.',
      declined_care: 'Okay. Nothing is saved, and your care does not change. Goodbye.',
      goodbye: 'Goodbye.',
      confirm: 'You said: {summary} Press 1 to save this. Press 2 to start again.',
      yes_part: 'Yes to {list}.', no_part: 'No to {list}.',
      saved: 'Saved. Your code is {code}. Keep it safe. Call any time, press 2 to change your mind, or 3 to hear who has used your information.',
      ask_pid: 'Please enter your six digit code, then press hash.',
      bad_pid: 'We could not find that code. Please try again.',
      menu: 'Press 1 to hear your choices. Press 2 to change a choice. Press 3 to hear who has used your information. Press 4 to stop everything and ask for your record to be deleted.',
      my_choices: 'Your choices now. {summary}',
      change_which: 'Which one? Press 1 for clinic record. Press 2 for community research. Press 3 for training AI. Press 4 for sharing with outside groups.',
      change_val: 'For {what}. Press 1 for yes. Press 2 for no.',
      changed: 'Done. Your choice is changed from now on.',
      no_use: 'Nobody has used your information yet.',
      used: 'Your information was included {n} time(s). The latest was {who}, for {use}. {told}',
      told_yes: 'You changed your mind after that, so they were told to stop using it and delete it.',
      told_no: '',
      withdrawn_all: 'Done. We have stopped all sharing and asked for your record to be deleted. Goodbye.',
      none: 'nothing'
    },
    pcm: {
      lang: 'For English, press 1. For Naija Pidgin, press 2.',
      intro: 'Hello. Na Slum and Rural Health Initiative community health line be this. We wan ask how dem fit use your health information. Na your choice. If you talk say no, the care wey you dey get no go change. Press 1 make we continue. Press 2 make we stop. Press 9 make you hear am again.',
      p_care_record: 'First one. You gree make your community health worker keep record of your health visit so dem fit take care of you? Na only your health worker and clinic fit see am. Press 1 for yes. Press 2 for no. Press 9 make you hear am again.',
      p_community_research: 'Second one. You gree make dem use your record, but dem go comot your name, for research wey go help dem understand health wahala for your community? Council of community people, including young people and people wey don pass through am, must agree for every request. Press 1 for yes. Press 2 for no. Press 9 make you hear am again.',
      p_ai_model_training: 'Third one. You gree make dem use your record, dem comot your name, train computer program wey dem dey call AI, wey go help health workers? The council must agree with plenty votes for every request, and part of any money wey dem make go come back to your community. Press 1 for yes. Press 2 for no. Press 9 make you hear am again.',
      p_external_sharing: 'Fourth one. You gree make dem share your record, dem comot your name, with outside people like government office or company? The council must agree with plenty votes for every request, some use dem no go ever allow, and part of any money wey dem make go come back to your community. Press 1 for yes. Press 2 for no. Press 9 make you hear am again.',
      tb1: 'Small check make we sure say we explain well. If you talk say no to something, the care go stop? Press 1 for yes. Press 2 for no.',
      tb2: 'You fit change your mind later? Press 1 for yes. Press 2 for no.',
      retry: 'Make I explain again. If you talk say no, dem no go stop your care. And you fit change your mind any time, just call this line.',
      deferred: 'Thank you. Community health worker go visit make e explain for person. We never save anything.',
      declined_care: 'Okay. We no save anything, and your care no change. Bye bye.',
      goodbye: 'Bye bye.',
      confirm: 'You talk say: {summary} Press 1 make we save am. Press 2 make we start again.',
      yes_part: 'Yes to {list}.', no_part: 'No to {list}.',
      saved: 'We don save am. Your code na {code}. Keep am well. Call any time, press 2 to change your mind, or 3 to hear who don use your information.',
      ask_pid: 'Abeg enter your six digit code, then press hash.',
      bad_pid: 'We no see that code. Abeg try again.',
      menu: 'Press 1 to hear your choices. Press 2 to change one. Press 3 to hear who don use your information. Press 4 to stop everything and ask make dem delete your record.',
      my_choices: 'Your choices now. {summary}',
      change_which: 'Which one? Press 1 for clinic record. Press 2 for research. Press 3 for AI training. Press 4 for share with outside groups.',
      change_val: 'For {what}. Press 1 for yes. Press 2 for no.',
      changed: 'E don do. Your choice don change from now.',
      no_use: 'Nobody never use your information.',
      used: 'Dem don include your information {n} time(s). The last one na {who}, for {use}. {told}',
      told_yes: 'You change your mind after that one, so dem don tell them make dem stop use am and delete am.',
      told_no: '',
      withdrawn_all: 'E don do. We don stop all sharing and ask make dem delete your record. Bye bye.',
      none: 'nothing'
    }
  };
  const T = (lang, id, vars) => (TEXT[lang][id] || '').replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  const list = (lang, arr) => (arr.length ? arr.map(p => PURPOSE_LABEL[lang][p]).join(', ') : TEXT[lang].none);
  function summarize(lang, choices) {
    const yes = PURPOSES.filter(p => choices[p] === true), no = PURPOSES.filter(p => choices[p] === false);
    return [yes.length ? T(lang, 'yes_part', { list: list(lang, yes) }) : '', no.length ? T(lang, 'no_part', { list: list(lang, no) }) : ''].filter(Boolean).join(' ');
  }

  function newSession(opts) {
    opts = opts || {};
    return { step: 'lang', lang: 'en', mode: opts.mode || 'new', site: opts.site || 'Ibadan', channel: opts.channel || 'voice', idx: 0, choices: {}, tbFail: 0, pid: null, buf: '', pidTries: 0, target: null, last: '' };
  }
  function greeting(s) { s.last = T('en', 'lang'); return s.last; }

  // press(session, key, ctx) -> { say, events:[{type,data}], end }
  // ctx = { state: derive(ledger), rng: () => [0,1) }. The caller appends events to the ledger.
  function press(s, key, ctx) {
    const ev = [];
    const say = (id, vars, extra) => { s.last = T(s.lang, id, vars) + (extra ? ' ' + extra : ''); return { say: s.last, events: ev, end: false }; };
    const end = (id, vars) => { s.last = T(s.lang, id, vars); return { say: s.last, events: ev, end: true }; };
    const yn = key === '1' || key === '2';
    if (key === '9' && s.step !== 'enter_pid' && s.step !== 'lang') return { say: s.last, events: ev, end: false };

    switch (s.step) {
      case 'lang':
        if (key === '1' || key === '2') {
          s.lang = key === '1' ? 'en' : 'pcm';
          if (s.mode === 'returning') { s.step = 'enter_pid'; return say('ask_pid'); }
          s.step = 'intro'; return say('intro');
        }
        return { say: s.last, events: ev, end: false };
      case 'intro':
        if (key === '1') { s.step = 'purpose'; s.idx = 0; s.choices = {}; return say('p_' + PURPOSES[0]); }
        if (key === '2') return end('goodbye');
        return say('intro');
      case 'purpose': {
        if (!yn) return say('p_' + PURPOSES[s.idx]);
        s.choices[PURPOSES[s.idx]] = key === '1';
        if (s.idx === 0 && key === '2') { ev.push({ type: 'DECLINED', data: { lang: s.lang, site: s.site } }); return end('declined_care'); }
        s.idx++;
        if (s.idx < PURPOSES.length) return say('p_' + PURPOSES[s.idx]);
        s.step = 'tb1'; return say('tb1');
      }
      case 'tb1':
      case 'tb2': {
        if (!yn) return say(s.step);
        const correct = s.step === 'tb1' ? '2' : '1';
        if (key !== correct) {
          s.tbFail++;
          if (s.tbFail >= 2) { ev.push({ type: 'DEFERRED', data: { lang: s.lang, site: s.site, reason: 'comprehension' } }); return end('deferred'); }
          return say('retry', null, T(s.lang, s.step));
        }
        if (s.step === 'tb1') { s.step = 'tb2'; return say('tb2'); }
        s.step = 'confirm'; return say('confirm', { summary: summarize(s.lang, s.choices) });
      }
      case 'confirm': {
        if (key === '2') { s.step = 'purpose'; s.idx = 0; s.choices = {}; s.tbFail = 0; return say('p_' + PURPOSES[0]); }
        if (key !== '1') return say('confirm', { summary: summarize(s.lang, s.choices) });
        let pid;
        do { pid = String(100000 + Math.floor(ctx.rng() * 900000)); } while (ctx.state.participants[pid]);
        s.pid = pid;
        ev.push({ type: 'ENROLLED', data: { pid, lang: s.lang, site: s.site, channel: s.channel } });
        for (const p of PURPOSES) ev.push({ type: 'CONSENT_SET', data: { pid, purpose: p, value: s.choices[p] === true } });
        return end('saved', { code: pid.split('').join(' ') });
      }
      case 'enter_pid': {
        if (/^[0-9]$/.test(key)) { s.buf += key; return { say: s.last, events: ev, end: false }; }
        if (key === '*') { s.buf = ''; return { say: s.last, events: ev, end: false }; }
        if (key === '#') {
          if (ctx.state.participants[s.buf]) { s.pid = s.buf; s.buf = ''; s.step = 'menu'; return say('menu'); }
          s.buf = ''; s.pidTries++;
          if (s.pidTries >= 3) return end('goodbye');
          return say('bad_pid', null, T(s.lang, 'ask_pid'));
        }
        return { say: s.last, events: ev, end: false };
      }
      case 'menu': {
        const p = ctx.state.participants[s.pid];
        if (key === '1') { const c = {}; PURPOSES.forEach(x => { c[x] = p.consents[x] === true; }); return say('my_choices', { summary: summarize(s.lang, c) }, T(s.lang, 'menu')); }
        if (key === '2') { s.step = 'change'; return say('change_which'); }
        if (key === '3') {
          const mine = ctx.state.accesses.filter(a => a.pids.includes(s.pid));
          if (!mine.length) return say('no_use', null, T(s.lang, 'menu'));
          const last = mine[mine.length - 1];
          const told = withdrawalNotices(ctx.state).some(n => n.pid === s.pid && n.requestId === last.requestId);
          return say('used', { n: mine.length, who: last.requester, use: USES[last.use] || last.use, told: told ? T(s.lang, 'told_yes') : '' }, T(s.lang, 'menu'));
        }
        if (key === '4') {
          for (const x of PURPOSES) ev.push({ type: 'CONSENT_SET', data: { pid: s.pid, purpose: x, value: false } });
          ev.push({ type: 'ERASURE_REQUESTED', data: { pid: s.pid } });
          return end('withdrawn_all');
        }
        return say('menu');
      }
      case 'change':
        if (/^[1-4]$/.test(key)) { s.target = PURPOSES[Number(key) - 1]; s.step = 'change_val'; return say('change_val', { what: PURPOSE_LABEL[s.lang][s.target] }); }
        return say('change_which');
      case 'change_val':
        if (!yn) return say('change_val', { what: PURPOSE_LABEL[s.lang][s.target] });
        ev.push({ type: 'CONSENT_SET', data: { pid: s.pid, purpose: s.target, value: key === '1' } });
        s.step = 'menu'; return say('changed', null, T(s.lang, 'menu'));
    }
    return { say: s.last, events: ev, end: false };
  }

  // ---------- helpers ----------
  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function applyEvents(ledger, events, ts) { events.forEach(e => append(ledger, e.type, e.data, ts)); }

  return { sha256hex, makeLedger, append, verify, derive, POLICY, PURPOSES, PURPOSE_LABEL, USES, eligible, checkRequest, decide, submitRequest, castVote, release, withdrawalNotices, TEXT, T, newSession, greeting, press, summarize, mulberry32, applyEvents };
});
