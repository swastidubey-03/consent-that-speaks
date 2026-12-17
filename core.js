/* Our Voices, Our Terms (Consent That Speaks) - core engine (no dependencies, runs in browser and Node).
 * 1. tamper-evident ledger (hash chain)
 * 2. state derived by replaying the ledger
 * 3. community-council policy: every data request is decided by the council (yes, no, or yes on our terms),
 *    with k-threshold, red lines, benefit floor for commercial use, licences that expire, lived-experience block
 * 4. one-question voice/keypad consent call a day after care (adults only), English + Naija Pidgin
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
  const DAY = 86400000, MONTH = 30 * DAY;
  const USES = {
    academic_research: 'Academic research',
    public_health_programme: 'Public health programme',
    model_development: 'AI model development',
    commercial_product: 'Commercial product',
    insurance_underwriting: 'Insurance underwriting',
    employment_screening: 'Employment screening',
    advertising_targeting: 'Advertising targeting',
    law_enforcement_no_court_order: 'Law enforcement without a court order'
  };
  const POLICY = {
    K_MIN: 10, // never release a group smaller than this (re-identification risk)
    MAX_LICENCE_MONTHS: 24, // every licence expires
    seats: [
      { id: 'c1', name: 'Community health worker A', role: 'chw' },
      { id: 'c2', name: 'Community health worker B', role: 'chw' },
      { id: 'c3', name: 'Community health worker C', role: 'chw' },
      { id: 'y1', name: 'Young person A', role: 'youth' },
      { id: 'y2', name: 'Young person B', role: 'youth' },
      { id: 'l1', name: 'Lived-experience member A', role: 'lived' },
      { id: 'l2', name: 'Lived-experience member B', role: 'lived' }
    ],
    commercialUses: ['model_development', 'commercial_product'],
    rules: {
      noncommercial: { need: 4, minBenefitPct: 0 },   // simple majority of 7
      commercial: { need: 5, minBenefitPct: 10 }      // 2/3 supermajority, and 10% of fees into the community fund
    },
    redLines: ['insurance_underwriting', 'employment_screening', 'advertising_targeting', 'law_enforcement_no_court_order'],
    // conditions written into every licence by code, not goodwill
    licenceDefaults: { retrainOnWithdrawal: true, findingsFirst: true }
  };
  const isCommercial = use => POLICY.commercialUses.includes(use);
  const ruleFor = req => (isCommercial(req.use) ? POLICY.rules.commercial : POLICY.rules.noncommercial);

  // ---------- State = replay of the ledger ----------
  function derive(ledger) {
    const st = { participants: {}, requests: {}, accesses: [], decisions: [], deferred: 0, underAge: 0, erasures: [], fund: 0, lastTs: 0 };
    for (const e of ledger.entries) {
      const d = e.data;
      st.lastTs = Math.max(st.lastTs, e.ts);
      switch (e.type) {
        case 'ENROLLED': st.participants[d.pid] = { pid: d.pid, lang: d.lang, site: d.site, channel: d.channel, enrolledAt: e.ts, consent: undefined, changed: 0 }; break;
        case 'CONSENT_SET': { const p = st.participants[d.pid]; if (p) { p.consent = d.value; p.changed = e.seq; } break; }
        case 'NOT_ENROLLED': if (d.reason === 'under_18') st.underAge++; break;
        case 'DEFERRED': st.deferred++; break;
        case 'ERASURE_REQUESTED': st.erasures.push({ pid: d.pid, seq: e.seq, ts: e.ts }); break;
        case 'REQUEST_SUBMITTED': st.requests[d.id] = Object.assign({}, d, { votes: {}, voteTerms: {}, status: 'open', reasons: [], terms: [], submittedSeq: e.seq }); break;
        case 'VOTE': { const r = st.requests[d.id]; if (r) { r.votes[d.seat] = d.choice; if (d.terms) r.voteTerms[d.seat] = d.terms; } break; }
        case 'REQUEST_DECIDED': { const r = st.requests[d.id]; if (r) { r.status = d.status; r.reasons = d.reasons || []; r.terms = d.terms || []; st.decisions.push({ id: d.id, requester: r.requester, use: r.use, status: d.status, terms: r.terms, seq: e.seq, ts: e.ts }); } break; }
        case 'ACCESS_RELEASED': st.accesses.push(Object.assign({ seq: e.seq, ts: e.ts }, d)); st.fund += d.fund || 0; break;
      }
    }
    return st;
  }

  // ---------- Access rules ----------
  function eligible(st, site) {
    return Object.values(st.participants)
      .filter(p => p.consent === true && (!site || site === 'all' || p.site === site))
      .map(p => p.pid);
  }
  function checkRequest(st, req) {
    const reasons = [];
    if (!USES[req.use]) reasons.push('Unknown use: ' + req.use);
    if (POLICY.redLines.includes(req.use)) reasons.push('Red line: "' + (USES[req.use] || req.use) + '" is never allowed');
    const rule = ruleFor(req);
    if (!(Number(req.benefitPct) >= rule.minBenefitPct)) reasons.push('Benefit share ' + (Number(req.benefitPct) || 0) + '% is below the required ' + rule.minBenefitPct + '% for commercial use');
    const m = Number(req.licenceMonths);
    if (!(m >= 1)) reasons.push('Every licence must expire: set an end date of 1 to ' + POLICY.MAX_LICENCE_MONTHS + ' months');
    else if (m > POLICY.MAX_LICENCE_MONTHS) reasons.push('A ' + m + '-month licence is longer than the ' + POLICY.MAX_LICENCE_MONTHS + ' months allowed');
    const el = eligible(st, req.site);
    if (el.length < POLICY.K_MIN) reasons.push('Only ' + el.length + ' people chose "let the council decide" here; at least ' + POLICY.K_MIN + ' are needed so nobody can be singled out');
    return { ok: reasons.length === 0, reasons, eligible: el };
  }
  function decide(st, req) {
    const chk = checkRequest(st, req);
    if (!chk.ok) return { status: 'denied', reasons: chk.reasons, terms: [] };
    const rule = ruleFor(req);
    const votes = Object.entries(req.votes);
    const role = id => (POLICY.seats.find(s => s.id === id) || {}).role;
    if (votes.some(([id, c]) => c === 'block' && role(id) === 'lived')) return { status: 'blocked', reasons: ['A lived-experience member blocked this request'], terms: [] };
    const yes = votes.filter(([, c]) => c === 'approve' || c === 'approve_terms');
    const no = votes.filter(([, c]) => c === 'reject').length;
    const livedYes = yes.some(([id]) => role(id) === 'lived');
    if (yes.length >= rule.need && livedYes) {
      const terms = yes.filter(([, c]) => c === 'approve_terms').map(([id]) => req.voteTerms[id]).filter(Boolean);
      return { status: 'approved', reasons: [], terms };
    }
    if (no > POLICY.seats.length - rule.need) return { status: 'rejected', reasons: ['Too many rejections to reach ' + rule.need + ' of ' + POLICY.seats.length], terms: [] };
    if (yes.length >= rule.need && !livedYes) return { status: 'open', reasons: ['Needs at least one lived-experience member to approve'], terms: [] };
    return { status: 'open', reasons: [], terms: [] };
  }
  function submitRequest(ledger, req, ts) { return append(ledger, 'REQUEST_SUBMITTED', req, ts); }
  // choice: approve | approve_terms (yes on our terms; terms text required) | reject | block (lived-experience seats only block)
  function castVote(ledger, id, seat, choice, ts, terms) {
    const st = derive(ledger);
    if (!st.requests[id] || st.requests[id].status !== 'open') throw new Error('Request is not open');
    if (!POLICY.seats.some(s => s.id === seat)) throw new Error('Unknown council seat');
    if (!['approve', 'approve_terms', 'reject', 'block'].includes(choice)) throw new Error('Bad vote');
    if (choice === 'approve_terms' && !(terms && String(terms).trim())) throw new Error('Say what the terms are');
    append(ledger, 'VOTE', { id, seat, choice, terms: choice === 'approve_terms' ? String(terms).trim() : '' }, ts);
    const st2 = derive(ledger);
    const out = decide(st2, st2.requests[id]);
    if (out.status !== 'open') append(ledger, 'REQUEST_DECIDED', { id, status: out.status, reasons: out.reasons, terms: out.terms }, ts);
    return out;
  }
  // Release happens only for an approved request, only for people whose choice is "let the council decide" right now,
  // and only under a licence that expires, requires retraining without withdrawn data, and returns findings first.
  function release(ledger, id, ts) {
    const st = derive(ledger);
    const r = st.requests[id];
    if (!r || r.status !== 'approved') throw new Error('Request is not approved');
    if (st.accesses.some(a => a.requestId === id)) throw new Error('Already released');
    const chk = checkRequest(st, r);
    if (!chk.ok) throw new Error('Cannot release: ' + chk.reasons.join('; '));
    const t = ts == null ? Date.now() : ts;
    const fee = Number(r.fee) || 0, pct = Number(r.benefitPct) || 0, months = Number(r.licenceMonths);
    return append(ledger, 'ACCESS_RELEASED', {
      requestId: id, requester: r.requester, use: r.use, site: r.site, pids: chk.eligible, count: chk.eligible.length,
      fee, benefitPct: pct, fund: Math.round(fee * pct) / 100,
      licenceMonths: months, expiresTs: t + months * MONTH, terms: r.terms || [],
      retrainOnWithdrawal: POLICY.licenceDefaults.retrainOnWithdrawal, findingsFirst: POLICY.licenceDefaults.findingsFirst
    }, t);
  }
  const isActive = (a, now) => now < a.expiresTs;
  // People who withdrew after a release: the recipient must stop using their data and retrain any model without it.
  // Expired licences owe nothing further. "now" defaults to the latest time in the ledger.
  function withdrawalNotices(st, now) {
    const t = now == null ? st.lastTs : now, out = [];
    for (const a of st.accesses) {
      if (!isActive(a, t)) continue;
      for (const pid of a.pids) {
        const p = st.participants[pid];
        if (p && p.consent === false && p.changed > a.seq) out.push({ requestId: a.requestId, requester: a.requester, pid, retrain: !!a.retrainOnWithdrawal });
      }
    }
    return out;
  }

  // ---------- Voice/keypad session ----------
  const TEXT = {
    en: {
      lang: 'For English, press 1. For Naija Pidgin, press 2.',
      intro: 'Hello. This is the community health line of the Slum and Rural Health Initiative, calling a day after your visit. This call is separate from your health worker. We want to ask you one question about your voice and screening information. This is your choice. Saying no will never change the care you get. Press 1 to continue. Press 2 to stop. Press 9 to hear this again.',
      age: 'Are you 18 or older? Press 1 for yes. Press 2 for no.',
      under_18: 'Thank you. This pilot is only for people aged 18 and over. Nothing has been saved, and your care does not change. Goodbye.',
      q: 'Here is the question. Researchers and companies sometimes ask to use health information, with your name taken off. A council of community members, including young people and people with lived experience, decides every request. It can say no, or yes on its own terms. Part of any money earned goes into a fund the council spends. Press 1 to let the council decide for you. Press 2 to never use your information beyond your own care. Press 9 to hear this again.',
      tb1: 'A quick check, to be sure we explained well. If you say no to something, will your care stop? Press 1 for yes. Press 2 for no.',
      tb2: 'Can you change your mind later? Press 1 for yes. Press 2 for no.',
      retry: 'Let me explain again. Saying no never stops your care. And you can change your mind at any time by calling this line.',
      deferred: 'Thank you. A community health worker will visit to explain in person. Nothing has been saved.',
      goodbye: 'Goodbye.',
      summary_yes: 'Let the council decide.',
      summary_no: 'Never use my information beyond my care.',
      confirm: 'You said: {summary} Press 1 to save this. Press 2 to start again.',
      saved: 'Saved. Your code is {code}. Keep it safe. Call any time, press 2 to change your mind, or 3 to hear who has used your information.',
      ask_pid: 'Please enter your six digit code, then press hash.',
      bad_pid: 'We could not find that code. Please try again.',
      menu: 'Press 1 to hear your choice. Press 2 to change it. Press 3 to hear who has used your information. Press 4 to stop everything and ask for your record to be deleted. Press 5 to hear recent council decisions.',
      my_choices: 'Your choice now. {summary}',
      change_val: 'Press 1 to let the council decide for you. Press 2 to never use your information beyond your own care.',
      changed: 'Done. Your choice is changed from now on.',
      no_use: 'Nobody has used your information yet.',
      used: 'Your information was included {n} time(s). The latest was {who}, for {use}. Their licence ends on {until}, and they must retrain any model without data from people who withdraw. {told}',
      told_yes: 'You changed your mind after that, so they were told to stop using it and to retrain without it.',
      told_no: '',
      withdrawn_all: 'Done. We have stopped all future use and asked for your record to be deleted. Goodbye.',
      decisions: 'Recent council decisions. {list}',
      dec_item: '{who}, for {use}: {status}.',
      none_dec: 'The council has not decided any requests yet.',
      st_approved: 'approved', st_rejected: 'refused', st_blocked: 'blocked by a member with lived experience', st_denied: 'not allowed by the rules', st_open: 'still open'
    },
    pcm: {
      lang: 'For English, press 1. For Naija Pidgin, press 2.',
      intro: 'Hello. Na Slum and Rural Health Initiative community health line dey call you, one day after your visit. This call no get anything to do with your health worker. We wan ask you one question about your voice and screening information. Na your choice. If you talk say no, the care wey you dey get no go change. Press 1 make we continue. Press 2 make we stop. Press 9 make you hear am again.',
      age: 'You don reach 18 years or more? Press 1 for yes. Press 2 for no.',
      under_18: 'Thank you. This one na only for people wey reach 18 years and above. We no save anything, and your care no change. Bye bye.',
      q: 'Na the question be this. Sometimes researchers and companies dey ask to use health information, dem go comot your name. Council of community people, including young people and people wey don pass through am, dey decide every request. Dem fit say no, or say yes with their own conditions. Part of any money wey dem make go enter fund wey the council dey spend. Press 1 make council decide for you. Press 2 make dem never use your information outside your own care. Press 9 make you hear am again.',
      tb1: 'Small check make we sure say we explain well. If you talk say no to something, the care go stop? Press 1 for yes. Press 2 for no.',
      tb2: 'You fit change your mind later? Press 1 for yes. Press 2 for no.',
      retry: 'Make I explain again. If you talk say no, dem no go stop your care. And you fit change your mind any time, just call this line.',
      deferred: 'Thank you. Community health worker go visit make e explain for person. We never save anything.',
      goodbye: 'Bye bye.',
      summary_yes: 'Make the council decide.',
      summary_no: 'Make dem never use my information outside my care.',
      confirm: 'You talk say: {summary} Press 1 make we save am. Press 2 make we start again.',
      saved: 'We don save am. Your code na {code}. Keep am well. Call any time, press 2 to change your mind, or 3 to hear who don use your information.',
      ask_pid: 'Abeg enter your six digit code, then press hash.',
      bad_pid: 'We no see that code. Abeg try again.',
      menu: 'Press 1 to hear your choice. Press 2 to change am. Press 3 to hear who don use your information. Press 4 to stop everything and ask make dem delete your record. Press 5 to hear wetin council don decide.',
      my_choices: 'Your choice now. {summary}',
      change_val: 'Press 1 make council decide for you. Press 2 make dem never use your information outside your own care.',
      changed: 'E don do. Your choice don change from now.',
      no_use: 'Nobody never use your information.',
      used: 'Dem don include your information {n} time(s). The last one na {who}, for {use}. Their permission go end for {until}, and dem must train any model again without data of people wey comot. {told}',
      told_yes: 'You change your mind after that one, so dem don tell them make dem stop use am and train again without am.',
      told_no: '',
      withdrawn_all: 'E don do. We don stop all future use and ask make dem delete your record. Bye bye.',
      decisions: 'Wetin council don decide recently. {list}',
      dec_item: '{who}, for {use}: {status}.',
      none_dec: 'Council never decide any request yet.',
      st_approved: 'dem agree', st_rejected: 'dem refuse', st_blocked: 'person wey don pass through am block am', st_denied: 'the rules no allow am', st_open: 'dem never finish'
    }
  };
  const T = (lang, id, vars) => (TEXT[lang][id] || '').replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  const summarize = (lang, choice) => T(lang, choice === true ? 'summary_yes' : 'summary_no');
  const dateOf = ts => new Date(ts).toISOString().slice(0, 10);
  function decisionsSpoken(lang, st) {
    const d = st.decisions.slice(-3).reverse();
    if (!d.length) return T(lang, 'none_dec');
    return T(lang, 'decisions', { list: d.map(x => T(lang, 'dec_item', { who: x.requester, use: USES[x.use] || x.use, status: T(lang, 'st_' + x.status) })).join(' ') });
  }

  function newSession(opts) {
    opts = opts || {};
    return { step: 'lang', lang: 'en', mode: opts.mode || 'new', site: opts.site || 'Ibadan', channel: opts.channel || 'voice', choice: null, tbFail: 0, pid: null, buf: '', pidTries: 0, last: '' };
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
        if (key === '1') { s.step = 'age'; return say('age'); }
        if (key === '2') return end('goodbye');
        return say('intro');
      case 'age':
        if (key === '1') { s.step = 'question'; s.choice = null; return say('q'); }
        if (key === '2') { ev.push({ type: 'NOT_ENROLLED', data: { reason: 'under_18', lang: s.lang, site: s.site } }); return end('under_18'); }
        return say('age');
      case 'question':
        if (!yn) return say('q');
        s.choice = key === '1';
        s.step = 'tb1'; return say('tb1');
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
        s.step = 'confirm'; return say('confirm', { summary: summarize(s.lang, s.choice) });
      }
      case 'confirm': {
        if (key === '2') { s.step = 'question'; s.choice = null; s.tbFail = 0; return say('q'); }
        if (key !== '1') return say('confirm', { summary: summarize(s.lang, s.choice) });
        let pid;
        do { pid = String(100000 + Math.floor(ctx.rng() * 900000)); } while (ctx.state.participants[pid]);
        s.pid = pid;
        ev.push({ type: 'ENROLLED', data: { pid, lang: s.lang, site: s.site, channel: s.channel } });
        ev.push({ type: 'CONSENT_SET', data: { pid, value: s.choice === true } });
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
        if (key === '1') return say('my_choices', { summary: summarize(s.lang, p.consent === true) }, T(s.lang, 'menu'));
        if (key === '2') { s.step = 'change_val'; return say('change_val'); }
        if (key === '3') {
          const mine = ctx.state.accesses.filter(a => a.pids.includes(s.pid));
          if (!mine.length) return say('no_use', null, T(s.lang, 'menu'));
          const last = mine[mine.length - 1];
          const told = withdrawalNotices(ctx.state).some(n => n.pid === s.pid && n.requestId === last.requestId);
          return say('used', { n: mine.length, who: last.requester, use: USES[last.use] || last.use, until: dateOf(last.expiresTs), told: told ? T(s.lang, 'told_yes') : '' }, T(s.lang, 'menu'));
        }
        if (key === '4') {
          ev.push({ type: 'CONSENT_SET', data: { pid: s.pid, value: false } });
          ev.push({ type: 'ERASURE_REQUESTED', data: { pid: s.pid } });
          return end('withdrawn_all');
        }
        if (key === '5') { s.last = decisionsSpoken(s.lang, ctx.state) + ' ' + T(s.lang, 'menu'); return { say: s.last, events: ev, end: false }; }
        return say('menu');
      }
      case 'change_val':
        if (!yn) return say('change_val');
        ev.push({ type: 'CONSENT_SET', data: { pid: s.pid, value: key === '1' } });
        s.step = 'menu'; return say('changed', null, T(s.lang, 'menu'));
    }
    return { say: s.last, events: ev, end: false };
  }

  // ---------- helpers ----------
  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function applyEvents(ledger, events, ts) { events.forEach(e => append(ledger, e.type, e.data, ts)); }

  return { sha256hex, makeLedger, append, verify, derive, POLICY, USES, MONTH, isCommercial, ruleFor, eligible, checkRequest, decide, submitRequest, castVote, release, isActive, withdrawalNotices, decisionsSpoken, dateOf, TEXT, T, newSession, greeting, press, summarize, mulberry32, applyEvents };
});
