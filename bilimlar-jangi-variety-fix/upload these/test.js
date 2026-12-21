/* Tests: node test.js  (no internet or database needed) */
'use strict';
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const zlib = require('zlib');
const { createApp } = require('./server');
const { memoryStore } = require('./store');
const { checkInitData } = require('./bot');
const { makeSet, pointsFor } = require('./challenges');
const { makeStore } = require('./store');
const { weekOf, seasonOf, dayOf, daysLeftInWeek } = require('./league');

let clock = Date.parse('2026-12-21T06:00:00Z'); // Monday 11:00 in Tashkent
const now = () => clock;
let passed = 0;
const ok = (name) => { passed++; console.log('  ✓ ' + name); };

async function main() {
  // ---------- the list ----------
  const dir = require('./schools.json');
  const ids = new Set(dir.list.map((x) => x[0]));
  assert.strictEqual(ids.size, dir.list.length, 'ids are unique');
  assert(dir.list.length > 10900, 'over 10,900 entries');
  assert(dir.list.every((x) => dir.districts[x[2]]), 'every entry has a district');
  assert(dir.list.filter((x) => x[3] === 'u').length >= 215, 'at least the 215 official universities');
  assert.strictEqual(dir.regions.length, 14);
  ok(`list: ${dir.list.length} schools and universities, ${dir.districts.length} districts and cities`);

  // ---------- dates ----------
  assert.strictEqual(dayOf(Date.parse('2026-12-21T19:30:00Z')), '2026-12-22'); // after midnight in Tashkent
  assert.strictEqual(weekOf(Date.parse('2026-12-27T18:00:00Z')), 'w2026-12-21'); // Sunday 23:00 Tashkent
  assert.strictEqual(weekOf(Date.parse('2026-12-27T19:30:00Z')), 'w2026-12-28'); // Monday 00:30 Tashkent
  assert.strictEqual(seasonOf(Date.parse('2026-12-21T06:00:00Z')), 'y2026-27');
  assert.strictEqual(seasonOf(Date.parse('2027-06-01T06:00:00Z')), 'y2026-27');
  assert.strictEqual(daysLeftInWeek(Date.parse('2026-12-21T06:00:00Z')), 7);
  ok('Tashkent dates, weeks and school-year seasons');

  // ---------- challenge ----------
  const a = makeSet('2026-12-21', '1'), b = makeSet('2026-12-21', '1'), c2 = makeSet('2026-12-21', '2');
  assert.deepStrictEqual(a, b); assert.notDeepStrictEqual(a, c2);
  assert(a.every((q) => q.q.uz && q.q.ru && q.choices.every((ch) => ch.uz && ch.ru)));
  assert.strictEqual(pointsFor(1000), 2000); assert.strictEqual(pointsFor(7000), 1500); assert.strictEqual(pointsFor(12000), 1000); assert.strictEqual(pointsFor(20000), 1000);
  assert.strictEqual(pointsFor(7000, 'A'), 1700); // classes 1-4 get more time for the speed bonus
  ok('daily questions: same for one player, different between players, Uzbek and Russian');
  const { makeRound } = require('./challenges');
  for (const lv of ['A', 'B', 'C', 'D', 'U']) { const rr = makeRound('2026-12-21', 'x', lv, []); assert.strictEqual(rr.length, 10); assert(new Set(rr.filter((q) => q.subj).map((q) => q.subj)).size >= 5, 'mixes subjects'); }
  ok('rounds for every level (classes 1-4, 5-7, 8-9, 10-11, university) mix at least 5 subjects');
  const uq = makeSet('2026-12-21', '1', 'u'); const kinds = new Set(uq.map((q) => q.kind));
  assert(['quant', 'logic', 'english', 'factU'].some((k) => kinds.has(k)) && !kinds.has('fact') && !kinds.has('clock'));
  assert(uq.every((q) => q.q.uz && q.q.ru && q.choices.length === 4 && q.choices.every((ch) => ch.uz && ch.ru)));
  ok('university students get their own harder questions (quant, logic, English, general knowledge)');

  // ---------- server ----------
  const store = memoryStore(null);
  const sent = [];
  const fakeFetch = async (url, o) => {
    const method = url.split('/').pop(); const body = JSON.parse(o.body || '{}'); sent.push({ method, body });
    const result = method === 'getMe' ? { id: 1, username: 'TestLeagueBot' } : true;
    return { ok: true, json: async () => ({ ok: true, result }) };
  };
  const app = createApp({ DEV_LOGIN: '1', ADMIN_KEY: 'k' }, { store, now });
  const srv = http.createServer(app.handle); await new Promise((r) => srv.listen(0, r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const call = async (path, body, user, extra) => {
    const h = Object.assign({ 'Content-Type': 'application/json' }, user ? { 'X-Dev-User': String(user), 'X-Dev-Name': 'Ali' + user } : {}, extra || {});
    const r = await fetch(base + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };

  let r = await fetch(base + '/health'); assert.strictEqual((await r.json()).ok, true);
  r = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
  const html = (await r.text()); assert(html.includes('Bilimlar jangi'));
  r = await fetch(base + '/schools.json'); const sj = await r.json(); assert.strictEqual(sj.list.length, dir.list.length);
  ok('serves the app, the list and /health');

  assert.strictEqual((await call('/api/me', {}, null)).status, 401);
  ok('API refuses players who are not from Telegram');

  const andijon12 = dir.list.find((x) => x[1].startsWith('12-sonli') && dir.districts[x[2]][1] === 'Andijon shahri');
  const andijon13 = dir.list.find((x) => x[1].startsWith('13-sonli') && dir.districts[x[2]][1] === 'Andijon shahri');
  const tashkent1 = dir.list.find((x) => dir.districts[x[2]][1] === 'Chilonzor tumani');
  let me = (await call('/api/me', {}, 101)).body;
  assert.strictEqual(me.school, null); assert.strictEqual(me.user.name, 'Ali101');
  me = (await call('/api/join', { school: tashkent1[0] }, 101)).body; assert.strictEqual(me.school.id, tashkent1[0]);
  me = (await call('/api/join', { school: andijon12[0] }, 101)).body; assert.strictEqual(me.school.id, andijon12[0]); assert.strictEqual(me.user.changes, 1);
  assert.strictEqual((await call('/api/join', { school: andijon13[0] }, 101)).status, 409);
  assert.strictEqual((await call('/api/join', { school: 'nope' }, 102)).status, 400);
  ok('joining a school, one change allowed, unknown schools refused');

  // classes: school players pick their class before playing
  assert.strictEqual((await call('/api/play/start', {}, 101)).status, 428);
  assert.strictEqual((await call('/api/group', { group: 'g99' }, 101)).status, 400);
  me = (await call('/api/group', { group: 'g9' }, 101)).body; assert.strictEqual(me.user.group, 'g9');
  ok('school players pick their class (1-11 or teacher) before the first round');

  // play a round: right answers, 3 seconds each
  async function playRound(uid, opts) {
    opts = opts || {};
    const st = (await call('/api/play/start', { again: !!opts.again }, uid)).body; assert.strictEqual(st.status, 'playing');
    const day = dayOf(clock); const p = await store.get('p:' + day + ':' + uid);
    let res;
    for (let i = 0; i < p.qs.length; i++) {
      clock += opts.fast ? 300 : 3000;
      const right = opts.wrongEvery && i % opts.wrongEvery === 0 ? (p.qs[i].answer + 1) % 4 : p.qs[i].answer;
      res = (await call('/api/play/answer', { i, c: right }, uid)).body;
    }
    return Object.assign(res, { _p: p, _st: st });
  }
  // what a round is worth at 3 s an answer: 10 + speed bonus each, the day's hard question (1st round) x3
  const worth = (p, wrongEvery) => p.qs.reduce((a, q, i) => a + (wrongEvery && i % wrongEvery === 0 ? 0 : pointsFor(3000, p.level) * (q.hard ? 3 : 1)), 0);
  let res = await playRound(101);
  assert.strictEqual(res.done, true); assert.strictEqual(res.correct, 10); assert.strictEqual(res.score, worth(res._p)); const full1 = res.score;
  assert.strictEqual(res._p.qs.filter((q) => q.hard).length, 1); assert(res._p.qs[9].hard, 'the hard question closes the first round');
  assert.strictEqual(res._st.seconds, 60); assert.strictEqual(res._p.level, 'C');
  assert.strictEqual(res.newBest, true); assert.strictEqual(res.gained, full1);
  ok(`class 9: 60 seconds, class 8-9 level questions; a full correct round at 3 s an answer scores ${res.score} (speed bonus, hard question x3)`);

  const ids1 = res._p.qs.filter((q) => q.id).map((q) => q.id);
  let res2 = await playRound(101, { again: true, wrongEvery: 1 });
  assert.strictEqual(res2._st.round, 2); assert.strictEqual(res2.score, 0); assert.strictEqual(res2.best, full1); assert(!res2._p.qs.some((q) => q.hard), 'one hard question a day'); assert.strictEqual(res2.gained, 0);
  assert(!res2._p.qs.some((q) => q.id && ids1.includes(q.id)), 'no repeated questions in later rounds');
  let st = (await call('/api/play/start', {}, 101)).body; assert.strictEqual(st.status, 'done'); assert.strictEqual(st.best, full1);
  ok('unlimited rounds: new questions each round; a round with no right answers adds nothing');

  await call('/api/me', {}, 102); await call('/api/join', { school: andijon12[0] }, 102); await call('/api/group', { group: 'g9' }, 102);
  res = await playRound(102, { fast: true });
  assert.strictEqual(res.score, 0, 'answers under 0.8 s do not count');
  ok('suspiciously fast answers score nothing');

  await call('/api/me', {}, 103); await call('/api/join', { school: andijon13[0] }, 103); await call('/api/group', { group: 'g3' }, 103);
  res = await playRound(103, { wrongEvery: 2 }); assert.strictEqual(res.correct, 5); const first103 = res.score; assert.strictEqual(first103, worth(res._p, 2));
  assert.strictEqual(res._st.seconds, 108); assert.strictEqual(res._p.level, 'A');
  assert(res._p.qs.some((q) => q.kind === 'bank'));
  ok('class 3: 108 seconds and class 1-4 level questions from every subject');
  // rating = sum / (players + 10)
  let team = (await call('/api/team', {}, 101)).body;
  const r12 = Math.round((full1 / (1 + 10)) * 10) / 10;
  assert.strictEqual(team.week.rating, r12); assert.strictEqual(team.week.players, 1); // player 102 scored 0, not counted
  assert.strictEqual(team.week.district.rank, 1); assert.strictEqual(team.week.district.total, 2);
  assert.strictEqual(team.members[0].name, 'Ali101');
  assert.strictEqual(team.derby.first, true); assert.strictEqual(team.derby.rival.id, andijon13[0]);
  assert.strictEqual(team.groups[0].group, 'g9');
  const team3 = (await call('/api/team', {}, 103)).body; assert.strictEqual(team3.week.district.rank, 2); assert(team3.derby.diff < 0);
  // a better round later adds only the difference
  res = await playRound(103, { again: true }); assert.strictEqual(res.newBest, true); assert.strictEqual(res.counted, 'perfect'); assert.strictEqual(res.gained, worth(res._p));
  const team3b = (await call('/api/team', {}, 103)).body; assert.strictEqual(team3b.week.sum, first103 + worth(res._p));
  ok('school rating = points ÷ (players + 10), class contest, derby; an all-right replay adds its full score');

  // replays: half points, all-right replays full, at most 40,000 a day from replays
  const sumOf = async (uid) => (await call('/api/team', {}, uid)).body.week.sum;
  let before101 = await sumOf(101); // round 1 (full) and round 2 (all wrong: 0) so far
  res = await playRound(101, { again: true, wrongEvery: 2 }); // 5 right out of 10
  assert.strictEqual(res.counted, 'half'); assert.strictEqual(res.gained, Math.round(worth(res._p, 2) / 2));
  assert.strictEqual(await sumOf(101), before101 + res.gained); let repUsed = res.gained;
  res = await playRound(101, { again: true }); assert.strictEqual(res.counted, 'perfect'); assert.strictEqual(res.gained, worth(res._p)); repUsed += res.gained;
  assert.strictEqual(res.replayLeft, 40000 - repUsed);
  res = await playRound(101, { again: true }); assert.strictEqual(res.capped, true); assert.strictEqual(res.gained, 40000 - repUsed); assert.strictEqual(res.replayLeft, 0);
  before101 = await sumOf(101);
  res = await playRound(101, { again: true }); assert.strictEqual(res.gained, 0); assert.strictEqual(res.capped, true); assert.strictEqual(await sumOf(101), before101);
  st = (await call('/api/play/start', {}, 101)).body; assert.strictEqual(st.replayLeft, 0); assert(st.teamToday > 40000);
  ok('replays: round 1 counts in full, later rounds half (all right: full), replays add at most 40,000 a day');

  // universities: real faculties from faculties.json
  const facs = require('./faculties.json');
  const fields = {}; for (const [uid, list] of Object.entries(facs).filter(([k]) => /^u\d+$/.test(k))) list.forEach(([n, f], i) => { (fields[f] = fields[f] || []).push([uid, i]); });
  const shared = Object.entries(fields).find(([f, l]) => new Set(l.map((x) => x[0])).size >= 2);
  const [fld, pairs] = shared; const uA = pairs[0]; const uB = pairs.find((x) => x[0] !== uA[0]);
  const otherFac = facs[uA[0]].findIndex((x) => x[1] !== fld);
  const plan = [[201, uA[0], 'f' + uA[1], 2], [202, uA[0], 'f' + (otherFac >= 0 ? otherFac : uA[1]), 1], [203, uB[0], 'f' + uB[1], 3]];
  for (const [uid, uni, grp, course] of plan) {
    await call('/api/me', {}, uid); await call('/api/join', { school: uni }, uid);
    assert.strictEqual((await call('/api/group', { group: 'g9' }, uid)).status, 400);
    assert.strictEqual((await call('/api/group', { group: 'econ' }, uid)).status, 400); // old generic fields are gone
    assert.strictEqual((await call('/api/group', { group: 'f99' }, uid)).status, 400);
    me = (await call('/api/group', { group: grp, course }, uid)).body; assert.strictEqual(me.user.course, course);
  }
  const ru = await playRound(201); assert.strictEqual(ru._p.level, 'U'); assert.strictEqual(ru._st.seconds, 60);
  await playRound(202, { wrongEvery: 2 }); await playRound(203);
  const tu = (await call('/api/team', {}, 201)).body;
  assert(tu.groups.length >= 1 && tu.groups[0].group === plan[0][2]);
  assert.strictEqual(tu.week.country.total, 2); // universities rank among universities only
  const sch = (await call('/api/rank', { period: 'week', kind: 's', scope: 'all' }, 201)).body; assert(sch.rows.every((r) => r.id[0] === 's'));
  const fr = (await call('/api/fieldrank', { period: 'week', field: fld }, 201)).body;
  assert.strictEqual(fr.rows.length, 2); assert(fr.rows.every((r) => r.players === 1));
  r = await fetch(base + '/faculties.json'); assert.strictEqual(Object.keys(await r.json()).length, Object.keys(facs).length); const nFac = Object.keys(facs).filter((k) => /^u\d+$/.test(k)).length;
  ok(`universities: real faculties (${nFac} universities), faculty contest, national ranking by field (${fld})`);

  // students get questions from their own field of study only
  const MATH_KINDS = new Set(['quant', 'logic', 'percent', 'sequence', 'missing', 'compare', 'odd', 'shop']);
  assert(ru._p.qs.every((q) => q.subj === fld || MATH_KINDS.has(q.kind)), 'only ' + fld + ' questions: ' + ru._p.qs.map((q) => q.subj || q.kind).join(','));
  assert(ru._p.qs.filter((q) => q.subj === fld).length >= 7);
  const facAll = require('./bank-fields.json'); assert(Object.keys(facAll).length === 12 && Object.values(facAll).every((l) => l.length >= 40));
  // Foundation year: its own questions
  await call('/api/me', {}, 211); await call('/api/join', { school: uA[0] }, 211);
  assert.strictEqual((await call('/api/play/start', {}, 211)).status, 428, 'university students pick their faculty first');
  me = (await call('/api/group', { group: 'found', course: 3 }, 211)).body; assert.strictEqual(me.user.group, 'found'); assert.strictEqual(me.user.course, null);
  const rf = await playRound(211); assert.strictEqual(rf._p.level, 'F'); assert(rf._p.qs.every((q) => q.subj === 'found' || MATH_KINDS.has(q.kind)));
  ok(`faculty questions: a ${fld} student gets only ${fld} questions; Foundation year has its own; 12 fields, ${Object.values(facAll).reduce((a, l) => a + l.length, 0)} questions`);

  // no repeated questions: rounds over several days never repeat a question until the set is used up
  const clockSaved = clock; const seenIds = new Set(); let repeats = 0;
  for (let d = 0; d < 3; d++) {
    for (let k = 0; k < 2; k++) {
      const rr = await playRound(211, { again: true });
      for (const q of rr._p.qs) { if (q.hard) continue; if (seenIds.has(q.id)) repeats++; seenIds.add(q.id); }
    }
    clock += 86400000;
  }
  assert.strictEqual(repeats, 0, 'no question repeats for the same player'); assert(seenIds.size >= 55);
  clock = clockSaved;
  ok(`no repeats: ${seenIds.size} different questions in 6 rounds over 3 days for one player`);

  // variety: at most one number-template question a round, never the same template in recent rounds, many subjects
  await call('/api/me', {}, 213); await call('/api/join', { school: andijon12[0] }, 213); await call('/api/group', { group: 'g9' }, 213);
  const kindsSeen = []; const bankIds = new Set(); let bankRepeats = 0;
  for (let k = 0; k < 6; k++) {
    const rr = await playRound(213, { again: true });
    const tpl = rr._p.qs.filter((q) => q.tpl); assert(tpl.length <= 1, 'one template a round at most');
    for (const q of tpl) { assert(!kindsSeen.slice(-4).includes(q.kind), 'template ' + q.kind + ' came back too soon'); kindsSeen.push(q.kind); }
    const subjects = new Set(rr._p.qs.filter((q) => !q.tpl).map((q) => q.subj)); assert(subjects.size >= 5, 'subjects: ' + [...subjects]);
    for (const q of rr._p.qs) { if (q.tpl || q.hard) continue; if (bankIds.has(q.id)) bankRepeats++; bankIds.add(q.id); }
  }
  assert.strictEqual(bankRepeats, 0);
  const { POOL } = require('./challenges'); for (const lv of ['A', 'B', 'C', 'D']) assert(['uzlang', 'rulang', 'eng', 'logic', 'math', 'gen'].every((sj) => (POOL[lv][sj] || []).length >= 28), lv);
  ok('variety: one number puzzle a round at most, not the same kind again soon, questions from Uzbek, Russian, English, logic, maths, history, geography and more');

  // Daho 5: five very hard questions once a day, after the first round, worth a lot
  await call('/api/me', {}, 212); await call('/api/join', { school: uA[0] }, 212); await call('/api/group', { group: 'f' + uA[1], course: 1 }, 212);
  assert.strictEqual((await call('/api/genius/start', {}, 212)).status, 423, 'locked until the first round');
  me = (await call('/api/me', {}, 212)).body; assert.strictEqual(me.genius.status, 'locked');
  await playRound(212);
  const sumG = (await call('/api/team', {}, 212)).body.week.sum;
  let gs = (await call('/api/genius/start', {}, 212)).body; assert.strictEqual(gs.status, 'playing'); assert.strictEqual(gs.total, 5); assert.strictEqual(gs.seconds, 100);
  const gq = await store.get('gq:' + dayOf(clock) + ':212'); assert(gq.qs.every((q) => /^gs:/.test(q.id)));
  let gr; for (let i = 0; i < 5; i++) { clock += 3000; gr = (await call('/api/genius/answer', { i, c: gq.qs[i].answer }, 212)).body; }
  assert.strictEqual(gr.done, true); assert.strictEqual(gr.correct, 5); assert.strictEqual(gr.score, 50000); assert.strictEqual(gr.gained, 50000);
  assert.strictEqual((await call('/api/team', {}, 212)).body.week.sum, sumG + 50000);
  gs = (await call('/api/genius/start', {}, 212)).body; assert.strictEqual(gs.status, 'done', 'once a day');
  const { geniusRound } = require('./challenges'); assert(geniusRound('2026-12-21', 'A').every((q) => /^gj:/.test(q.id)), 'classes 1-7 get their own Daho 5');
  assert.notDeepStrictEqual(geniusRound('2026-12-21', 'C').map((q) => q.id), geniusRound('2026-12-22', 'C').map((q) => q.id));
  ok('Daho 5: opens after the first round, 5 very hard questions, 10,000 each with speed, once a day, all to the team');

  // a university with no faculty list yet: the student adds theirs, the owner approves
  const noFac = dir.list.find((x) => x[3] === 'u' && !facs[x[0]]);
  await call('/api/me', {}, 204); await call('/api/join', { school: noFac[0] }, 204);
  const fq = (await call('/api/request', { type: 'fac', name: 'Faculty of Business', field: 'econ' }, 204)).body; assert.strictEqual(fq.request.status, 'pending');
  r = await fetch(base + '/admin?key=k'); assert((await r.text()).includes('Faculty of Business'));
  await fetch(base + '/admin?key=k', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: fq.request.id, ok: true }) });
  me = (await call('/api/me', {}, 204)).body; assert.strictEqual(me.user.group, 'c0');
  const cust = await (await fetch(base + '/api/custom')).json(); assert.strictEqual(cust.fac[noFac[0]][0][0], 'Faculty of Business');
  await playRound(204);
  const fr2 = (await call('/api/fieldrank', { period: 'week', field: 'econ' }, 204)).body; assert(fr2.rows.some((x) => x.id === noFac[0]));
  ok('missing faculty: student adds it, owner approves, it joins the faculty contest and the field ranking');

  let top = (await call('/api/rank', { period: 'week', kind: 's', scope: 'all' }, 101)).body;
  assert.deepStrictEqual(top.rows.map((x) => x.id).sort(), [andijon12[0], andijon13[0]].sort()); assert.strictEqual(top.total, 2);
  top = (await call('/api/rank', { period: 'season', kind: 's', scope: 'r', idx: dir.districts[andijon12[2]][0] }, 101)).body; assert.strictEqual(top.rows.length, 2);
  ok('national and regional rankings, week and season');

  // next day: streak and a time-out
  clock += 86400000;
  st = (await call('/api/play/start', {}, 101)).body; assert.strictEqual(st.status, 'playing'); assert.strictEqual(st.round, 1);
  clock += 61000;
  res = (await call('/api/play/answer', { i: 0, c: 0 }, 101)).body; assert.strictEqual(res.done, true); assert.strictEqual(res.timeUp, true);
  me = (await call('/api/me', {}, 101)).body; assert.strictEqual(me.user.streak, 2);
  ok('the time limit ends the round; streak counts days in a row');

  // next week: weekly ranking starts fresh, season keeps
  clock += 7 * 86400000;
  team = (await call('/api/team', {}, 101)).body; assert.strictEqual(team.week.district.rank, null); assert(team.season.district.rank >= 1);
  ok('weekly ranking resets on Monday, season ranking stays');

  // "I can't find my school"
  await call('/api/me', {}, 104);
  const dIdx = dir.districts.findIndex((d) => d[1] === 'Chust tumani');
  assert.strictEqual((await call('/api/request', { name: 'ab', kind: 's', d: dIdx }, 104)).status, 400);
  const rq = (await call('/api/request', { name: 'Chust tumanidagi "Kelajak" xususiy maktabi', kind: 's', d: dIdx }, 104)).body;
  assert.strictEqual(rq.request.status, 'pending');
  assert.strictEqual((await call('/api/request', { name: 'Yana bir maktab', kind: 's', d: dIdx }, 104)).status, 429);
  r = await fetch(base + '/admin?key=k'); assert((await r.text()).includes('Kelajak'));
  r = await fetch(base + '/admin?key=k', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: rq.request.id, ok: true }) });
  assert.strictEqual((await r.json()).ok, true);
  me = (await call('/api/me', {}, 104)).body; assert.strictEqual(me.school.name, 'Chust tumanidagi "Kelajak" xususiy maktabi'); assert.strictEqual(me.school.district, 'Chust tumani');
  const custom = await (await fetch(base + '/api/custom')).json(); assert.strictEqual(custom.list.length, 1);
  assert.strictEqual((await fetch(base + '/admin?key=wrong')).status, 403);
  ok('missing school request → owner approves → school added and player joined');

  // share card
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  r = await fetch(base + '/api/card', { method: 'POST', headers: { 'X-Dev-User': '101' }, body: png });
  const cardUrl = (await r.json()).url; assert(/\/card\/[\w-]+\.png$/.test(cardUrl));
  r = await fetch(base + new URL(cardUrl, base).pathname); assert.strictEqual(r.headers.get('content-type'), 'image/png');
  const jpg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]).toString('base64');
  r = await fetch(base + '/api/card?k=tg', { method: 'POST', headers: { 'X-Dev-User': '101' }, body: jpg }); const jurl = (await r.json()).url; assert(/\.jpg$/.test(jurl));
  r = await fetch(base + new URL(jurl, base).pathname); assert.strictEqual(r.headers.get('content-type'), 'image/jpeg');
  ok('story and share pictures (PNG and JPEG) saved for Telegram and Instagram');
  r = await fetch(base + '/admin?key=k'); const adm = await r.text();
  assert(adm.includes('How people found the game') && adm.includes('Schools with the most players') && adm.includes('Best inviters') && adm.includes('Regions'));
  const st0 = await app.league.stats();
  assert.strictEqual(st0.shares.tg.today, 1); assert.strictEqual(st0.shares.card.today, 1);
  assert(st0.topSchools.length > 0 && st0.topSchools[0].players >= 1); assert.strictEqual(st0.src.self + st0.src.before, st0.users);
  ok('owner stats page: how people came, top schools, universities, regions, inviters, shares');
  srv.close();

  // ---------- Telegram sign-in check ----------
  const token = '123456:TEST-token';
  const user = JSON.stringify({ id: 777, first_name: 'Malika', language_code: 'ru' });
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAA', user });
  const check = [...params.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, v]) => k + '=' + v).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex'));
  assert.strictEqual(checkInitData(params.toString(), token, 3600).user.id, 777);
  assert.strictEqual(checkInitData(params.toString(), 'other:token', 3600), null);
  params.set('user', JSON.stringify({ id: 1, first_name: 'Hacker' })); assert.strictEqual(checkInitData(params.toString(), token, 3600), null);
  ok('Telegram Mini App sign-in is verified; tampered data refused');

  // ---------- bot ----------
  const store2 = memoryStore(null);
  const app2 = createApp({ TELEGRAM_BOT_TOKEN: token, OWNER_ID: '999', PUBLIC_URL: 'https://league.example.com' }, { store: store2, now, fetch: fakeFetch });
  await app2.bot.setup();
  assert(sent.some((s) => s.method === 'setWebhook' && s.body.url === 'https://league.example.com/tg/hook' && s.body.allowed_updates.includes('inline_query')));
  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Jasur', language_code: 'uz' }, text: '/start s_' + andijon12[0].slice(1).replace(/^/, '') } });
  await app2.bot.handle({ message: { chat: { id: 556, type: 'private' }, from: { id: 556, first_name: 'Olga', language_code: 'ru' }, text: '/start s_' + andijon12[0] } });
  const inv = sent.find((s) => s.body.chat_id === 556 && s.body.reply_markup);
  assert(inv.body.text.includes('Тебя пригласили'));
  assert(sent.some((s) => s.body.chat_id === 556 && /Основатель/.test(s.body.text) && /2-й игрок/.test(s.body.text)), 'new player hears their founder number'); assert(inv.body.reply_markup.inline_keyboard[0][0].web_app.url.includes('?s=' + andijon12[0]));
  ok('bot /start with an invite link: Russian for Russian Telegram, opens the game on that school');

  const u556 = await app2.league.getUser('556'); assert.strictEqual(u556.ref, andijon12[0]); assert.strictEqual(u556.lang, 'ru');
  await app2.league.join('556', andijon12[0]);
  sent.length = 0;
  await app2.bot.handle({ inline_query: { id: 'iq1', from: { id: 556 }, query: '' } });
  const ans = sent.find((s) => s.method === 'answerInlineQuery');
  assert(ans.body.results[0].reply_markup.inline_keyboard[0][0].url.endsWith('?start=s_' + andijon12[0] + '_i556'));
  ok('inline invite card links classmates straight to the school, with the inviter in the link');

  // ---------- how players came: invite, story, shared link, found it themselves ----------
  const jasurMsgs = sent.length; // (Jasur came with no link earlier and was asked where he heard about us)
  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 600, type: 'private' }, from: { id: 600, first_name: 'Dilnoza' }, text: '/start s_' + andijon12[0] + '_i556' } });
  await app2.bot.handle({ message: { chat: { id: 601, type: 'private' }, from: { id: 601, first_name: 'Bekzod' }, text: '/start s_' + andijon12[0] + '_t556' } });
  await app2.bot.handle({ message: { chat: { id: 602, type: 'private' }, from: { id: 602, first_name: 'Sardor' }, text: '/start s_' + andijon12[0] + '_i602' } });
  await app2.bot.handle({ message: { chat: { id: 600, type: 'private' }, from: { id: 600, first_name: 'Dilnoza' }, text: '/start s_' + andijon13[0] + '_i601' } }); // second visit changes nothing
  assert(!sent.some((x) => x.body.reply_markup && JSON.stringify(x.body.reply_markup).includes('heard:')), 'players who came by a link are not asked');
  const u600 = await app2.league.getUser('600'); assert.strictEqual(u600.src, 'invite'); assert.strictEqual(u600.by, '556'); assert.strictEqual(u600.ref, andijon13[0]); // the newest team link is suggested; who invited stays
  assert.strictEqual((await app2.league.getUser('601')).src, 'story'); assert.strictEqual((await app2.league.getUser('602')).src, 'link');
  const u555 = await app2.league.getUser('555'); assert.strictEqual(u555.src, 'self');
  await app2.bot.handle({ callback_query: { id: 'h1', from: { id: 555 }, data: 'heard:insta', message: { chat: { id: 555 }, message_id: 3 } } });
  await app2.bot.handle({ callback_query: { id: 'h2', from: { id: 555 }, data: 'heard:tiktok', message: { chat: { id: 555 }, message_id: 3 } } }); // only the first answer counts
  assert.strictEqual((await app2.league.getUser('555')).heard, 'insta');
  await app2.league.join('600', andijon12[0]); await app2.league.setGroup('600', 'g8'); await app2.league.start('600');
  await app2.league.join('601', andijon13[0]); await app2.league.join('601', andijon12[0]); // one change: moves from 13 to 12
  assert.strictEqual(app2.league.parseRef('app_i42', '7').src, 'invite'); assert.strictEqual(app2.league.parseRef('hello', '7').src, 'self'); assert.strictEqual(app2.league.parseRef('s_s12', '7').src, 'link');
  ok('tracks how each player came: friend\'s invite, friend\'s story, shared link, or found it (and asks where they heard)');
  void jasurMsgs;

  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Jasur' }, text: '/stats' } });
  assert.strictEqual(sent.length, 1); assert(!/Users:/.test(sent[0].body.text)); // not the owner: gets help instead
  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 999, type: 'private' }, from: { id: 999, first_name: 'Owner' }, text: '/stats' } });
  const stx = sent[0].body.text;
  assert(/Users: <b>6<\/b>/.test(stx), stx);
  assert(/Friend's invite: 1 /.test(stx) && /Friend's story: 1 /.test(stx) && /Shared team link: 2 /.test(stx) && /Found it themselves: 2 /.test(stx), stx);
  assert(/Instagram 1/.test(stx) && /invites 1/.test(stx), stx);
  const st2 = await app2.league.stats();
  assert.strictEqual(st2.inviters[0].id, '556'); assert.strictEqual(st2.inviters[0].invited, 2); assert.strictEqual(st2.inviters[0].played, 1);
  assert.strictEqual(st2.topSchools[0].id, andijon12[0]); assert.strictEqual(st2.topSchools[0].players, 3);
  assert(!st2.topSchools.some((x) => x.id === andijon13[0]), 'a player who moved schools is counted only at the new one');
  assert.strictEqual(st2.regions[0].players, 3); assert.strictEqual(st2.withSchool, 3); assert.strictEqual(st2.played.invite, 1);
  assert.strictEqual(st2.newToday, 6); assert.strictEqual(st2.lang.ru, 1);
  assert(sent[0].body.text.length < 4096);
  // players from before this update are counted once from their records
  const before = { id: '700', name: 'Old', lang: 'uz', school: andijon12[0], created: now() - 3 * 86400000, lastDay: '2026-12-19' };
  await store2.set('u:700', before);
  await app2.league.backfillStats(true);
  const st3 = await app2.league.stats();
  assert.strictEqual(st3.src.before, 1); assert.strictEqual(st3.topSchools[0].players, 4); assert.strictEqual(st3.src.invite, 1); assert.strictEqual(st3.users, 7);
  ok('/stats only for the owner: users, how they came, inviters, top schools and regions; earlier players counted once');

  // ---------- fight for 1st place ----------
  app2.bot.sendGapMs = 0; const settle = () => new Promise((r) => setTimeout(r, 30));
  let tk = await app2.league.addPoints('600', andijon12[0], 50, 'g8');
  assert(tk.took.includes('district') && tk.took.includes('country')); // first team on the board takes the crown
  await app2.league.join('602', andijon13[0]);
  sent.length = 0;
  tk = await app2.league.addPoints('602', andijon13[0], 500, null); await settle();
  assert(tk.took.includes('district'));
  const lostMsg = sent.find((x) => x.body.chat_id === '600');
  assert(lostMsg && /1-o'rinni/.test(lostMsg.body.text) && lostMsg.body.text.includes('13-sonli'), 'players of the old leader are told');
  assert(!sent.some((x) => x.body.chat_id === '602'), 'the new leader is not messaged');
  sent.length = 0;
  tk = await app2.league.addPoints('556', andijon12[0], 100, null); await settle();
  assert(tk.took.includes('school'));
  assert(sent.some((x) => x.body.chat_id === '600' && /Olga/.test(x.body.text)), 'the old no. 1 player is told who took the spot');
  sent.length = 0;
  await app2.league.addPoints('600', andijon12[0], 200, 'g8'); await app2.league.addPoints('556', andijon12[0], 300, null); await settle();
  assert(!sent.some((x) => x.body.chat_id === '600'), 'at most one such message a day');
  ok('fight for 1st: crown for the leader, the team and the player who lose 1st place get one message a day');

  const req = await app2.league.requestSchool('555', { name: 'Yangi maktab', kind: 's', d: 0 });
  sent.length = 0; await app2.bot.notifyOwners(req);
  assert(sent[0].body.chat_id === '999' && sent[0].body.reply_markup.inline_keyboard[0][0].callback_data === 'ap:' + req.id);
  sent.length = 0;
  await app2.bot.handle({ callback_query: { id: 'c1', from: { id: 555 }, data: 'ap:' + req.id, message: { chat: { id: 555 }, message_id: 1 } } });
  assert.strictEqual((await app2.league.pendingRequests()).length, 1, 'non-owner cannot approve');
  await app2.bot.handle({ callback_query: { id: 'c2', from: { id: 999 }, data: 'ap:' + req.id, message: { chat: { id: 999 }, message_id: 2 } } });
  assert.strictEqual((await app2.league.pendingRequests()).length, 0);
  assert(sent.some((s) => s.body.chat_id === '555' && /qo'shildi/.test(s.body.text)));
  ok('owner approves a school from Telegram; player is told');

  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Jasur' }, text: '/remind' } });
  assert(/o'chirildi/.test(sent[0].body.text));
  ok('/remind turns the daily reminder off and on');

  // ---------- streaks, daily duels, reminders, announcements ----------
  let c4 = Date.parse('2026-12-28T06:00:00Z'); // Monday 11:00 Tashkent
  const store4 = memoryStore(null);
  const app4 = createApp({ TELEGRAM_BOT_TOKEN: token, OWNER_ID: '999', ADMIN_KEY: 'k4', PUBLIC_URL: 'https://league.example.com' }, { store: store4, now: () => c4, fetch: fakeFetch });
  const L4 = app4.league; app4.bot.sendGapMs = 0; const wait4 = () => new Promise((r) => setTimeout(r, 40));
  const andijon14 = dir.list.find((x) => x[1].startsWith('14-sonli') && dir.districts[x[2]][1] === 'Andijon shahri');
  const mk = async (id, sch, lang) => { await L4.ensureUser({ id, first_name: 'P' + id, language_code: lang || 'uz' }); if (sch) { await L4.join(String(id), sch); await L4.setGroup(String(id), 'g9'); } };
  await mk(201, andijon12[0]); await mk(202, andijon12[0]); await mk(203, andijon13[0], 'ru'); await mk(204, andijon14[0]); await mk(205, null);
  async function play4(uid, wrongEvery) {
    await L4.start(String(uid), true); const p = await store4.get('p:' + L4.dayOf() + ':' + uid); let r;
    for (let i = 0; i < p.qs.length; i++) { c4 += 3000; r = await L4.answer(String(uid), i, wrongEvery && i % wrongEvery === 0 ? (p.qs[i].answer + 1) % 4 : p.qs[i].answer); }
    return r;
  }
  let r4 = await play4(201); assert(!r4.streakBonus);
  await play4(203, 2);
  let du = await L4.duelOf(andijon12[0]);
  assert.strictEqual(du.rival.id, andijon13[0]); assert.strictEqual((await L4.duelOf(andijon13[0])).rival.id, andijon12[0]);
  assert(du.mine.score > du.theirs.score); assert.strictEqual((await L4.duelOf(andijon14[0])).rival, null, 'a school that has not played yet gets no duel today');
  const wk4 = L4.weekOf(); const sumBefore = Number(await store4.get('sum:' + wk4 + ':' + andijon12[0]));
  c4 += 86400000; // Tuesday
  du = await L4.duelOf(andijon12[0]);
  assert.strictEqual(du.yesterday.result, 'won'); assert.strictEqual((await L4.duelOf(andijon13[0])).yesterday.result, 'lost');
  assert.strictEqual(Number(await store4.get('sum:' + wk4 + ':' + andijon12[0])), sumBefore + 10000);
  await L4.duelOf(andijon12[0]); assert.strictEqual(Number(await store4.get('sum:' + wk4 + ':' + andijon12[0])), sumBefore + 10000, 'the duel bonus is paid once');
  ok('daily duel: each school meets its neighbour in the district ranking; the winner gets +10,000 once');

  r4 = await play4(201); assert(!r4.streakBonus);
  c4 += 86400000; c4 = Date.parse('2026-12-30T06:00:00Z'); // Wednesday
  r4 = await play4(201); assert.deepStrictEqual(r4.streakBonus, { days: 3, points: 2000 });
  const me4 = await L4.getUser('201'); assert.strictEqual(me4.streak, 3);
  const mem4 = await L4.members(andijon12[0], 'week'); assert.strictEqual(mem4[0].streak, 3);
  ok('streak: 3 days in a row gives +2,000 for the team (then +5,000 at 7 days, +20,000 at 30)');

  sent.length = 0;
  assert.strictEqual(await app4.bot.remindIfDue(), null, 'no reminders before 18:00');
  c4 = Date.parse('2026-12-30T13:05:00Z'); // 18:05 Tashkent
  const nSent = await app4.bot.remindIfDue();
  const to = (id) => sent.filter((x) => x.method === 'sendMessage' && x.body.chat_id === id);
  assert(!to('201').length, 'played today: no reminder');
  assert(/Birinchi raundingni/.test(to('202')[0].body.text) && /Andijon shahri/.test(to('202')[0].body.text) && /duel/i.test(to('202')[0].body.text), to('202')[0] && to('202')[0].body.text);
  assert(/Ты не играл 2/.test(to('203')[0].body.text), to('203')[0] && to('203')[0].body.text);
  assert(!to('205').length, 'no school yet: asked only on day 1 and day 3');
  assert.strictEqual(nSent, 3);
  sent.length = 0;
  assert.strictEqual(await app4.bot.remindIfDue(), null); await app4.bot.remindAll(); assert.strictEqual(sent.length, 0, 'at most one message a day');
  // reminders off, and players away a long time
  await app4.bot.handle({ message: { chat: { id: 202, type: 'private' }, from: { id: 202, first_name: 'P202' }, text: '/remind' } });
  const u203 = await L4.getUser('203'); u203.lastDay = '2026-12-20'; await L4.saveUser(u203); // away 10 days: only every 3rd day
  c4 += 86400000; sent.length = 0; await app4.bot.remindAll();
  assert(!to('202').length, 'turned off: nothing'); assert(!to('203').length, 'away 11 days: not today (every 3rd day after a week)');
  assert(/Maktabing yoki universitetingni tanla/.test(to('205')[0].body.text), 'no school yet: asked to pick one on day 3');
  u203.lastDay = '2026-11-20'; await L4.saveUser(u203); c4 += 86400000; sent.length = 0; await app4.bot.remindAll();
  assert(!to('203').length, 'away over 30 days: no more reminders');
  ok('daily reminder at 18:00 with rank, duel and streak news; one a day, respects /remind, fades out for players who left');

  // a rank change shows up in the next day's reminder
  const s14 = await L4.school(andijon14[0]); void s14;
  u203.lastDay = '2027-01-01'; await L4.saveUser(u203);
  await play4(204); // school 14 starts playing
  const snapX = await store4.get('rksnap:' + andijon12[0]); await store4.set('rksnap:' + andijon12[0], Object.assign({}, snapX, { day: '2027-01-01', rank: 3 }));
  c4 += 86400000; sent.length = 0; await app4.bot.remindAll();
  assert(/3-o'rindan 1-o'ringa ko'tarildi/.test((to('201')[0] || { body: {} }).body.text), JSON.stringify(to('201')));

  // announcement: owner only, preview first, then everyone with reminders on, in their language
  sent.length = 0;
  await app4.bot.handle({ message: { chat: { id: 201, type: 'private' }, from: { id: 201, first_name: 'P201' }, text: '/announce hack' } });
  assert(!sent.some((x) => x.body.reply_markup && JSON.stringify(x.body.reply_markup).includes('ann:go')), 'only the owner can announce');
  sent.length = 0;
  await app4.bot.handle({ message: { chat: { id: 999, type: 'private' }, from: { id: 999, first_name: 'Owner' }, text: '/announce Yangi yangilanish!\n---\nНовое обновление!' } });
  assert(sent.some((x) => x.body.reply_markup && JSON.stringify(x.body.reply_markup).includes('ann:go')));
  assert(!sent.some((x) => x.body.chat_id === '201'), 'nothing goes out before the owner presses Send');
  sent.length = 0;
  await app4.bot.handle({ callback_query: { id: 'a1', from: { id: 999 }, data: 'ann:go', message: { chat: { id: 999 }, message_id: 9 } } });
  await wait4(); await wait4();
  assert(to('201').some((x) => x.body.text === 'Yangi yangilanish!')); assert(to('203').some((x) => x.body.text === 'Новое обновление!'));
  assert(!to('202').length, 'players who turned reminders off are skipped');
  assert(sent.some((x) => x.body.chat_id === 999 && /Done: sent to/.test(x.body.text)));
  sent.length = 0;
  await app4.bot.handle({ callback_query: { id: 'a2', from: { id: 999 }, data: 'ann:go', message: { chat: { id: 999 }, message_id: 9 } } });
  await wait4(); assert(!to('201').length, 'pressing Send twice does not send twice');
  const srv4 = http.createServer(app4.handle); await new Promise((r) => srv4.listen(0, r)); const b4 = 'http://127.0.0.1:' + srv4.address().port;
  let ar = await fetch(b4 + '/admin?key=k4'); assert((await ar.text()).includes('Announce an update'));
  sent.length = 0;
  ar = await fetch(b4 + '/admin?key=k4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'announce', uz: 'Test <b>', test: true }) });
  assert.strictEqual((await ar.json()).test, true); assert(sent.length === 1 && sent[0].body.chat_id === '999' && sent[0].body.text === 'Test &lt;b&gt;');
  ar = await fetch(b4 + '/cron?job=remind&key=k4'); assert.strictEqual((await ar.json()).started, true);
  ar = await fetch(b4 + '/cron?job=remind&key=k4'); assert.strictEqual((await ar.json()).started, false, 'the reminder link runs once a day');
  assert.strictEqual((await fetch(b4 + '/cron?job=remind&key=wrong')).status, 403);
  srv4.close();
  ok('update announcement: owner writes it in the bot (/announce) or on /admin, sees a preview, sends once to every player');

  // ---------- Telegram groups ----------
  sent.length = 0;
  const grp = { id: -1001234567, type: 'supergroup', title: '9-B sinf' };
  await app2.bot.handle({ my_chat_member: { chat: grp, from: { id: 600, first_name: 'Dilnoza' }, old_chat_member: { status: 'left', user: { id: 1 } }, new_chat_member: { status: 'member', user: { id: 1, is_bot: true } } } });
  const wel = sent.find((x) => x.body.chat_id === grp.id); assert(wel && /guruhga qo'shildi/.test(wel.body.text));
  const playUrl = wel.body.reply_markup.inline_keyboard[0][0].url; assert(playUrl.endsWith('?start=g' + grp.id), playUrl);
  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 600, type: 'private' }, from: { id: 600, first_name: 'Dilnoza' }, text: '/start g' + grp.id } });
  assert(sent.some((x) => /9-B sinf/.test(x.body.text)), 'joined the group ranking');
  await app2.bot.handle({ message: { chat: { id: 801, type: 'private' }, from: { id: 801, first_name: 'Aziz' }, text: '/start g' + grp.id } });
  assert.strictEqual((await app2.league.getUser('801')).src, 'group'); assert.deepStrictEqual((await app2.league.getUser('801')).chats, [String(grp.id)]);
  await app2.league.addPoints('600', andijon12[0], 1500, 'g8');
  sent.length = 0;
  await app2.bot.handle({ message: { chat: grp, from: { id: 600, first_name: 'Dilnoza' }, text: '/top@TestLeagueBot' } });
  assert(sent.length === 1 && /Dilnoza/.test(sent[0].body.text) && /1 500/.test(sent[0].body.text), sent[0] && sent[0].body.text);
  sent.length = 0;
  await app2.bot.handle({ message: { chat: grp, from: { id: 600, first_name: 'Dilnoza' }, text: '/top@SomeOtherBot' } });
  await app2.bot.handle({ message: { chat: grp, from: { id: 600, first_name: 'Dilnoza' }, text: 'salom hammaga' } });
  assert.strictEqual(sent.length, 0, 'the bot stays quiet in groups unless called');
  await app2.bot.handle({ callback_query: { id: 'g1', from: { id: 802, first_name: 'X' }, data: 'gtop', message: { chat: grp, message_id: 5 } } });
  assert(sent.some((x) => x.body.chat_id === grp.id && /Dilnoza/.test(x.body.text))); assert.strictEqual(await app2.league.getUser('802'), null, 'tapping in a group creates no player');
  ok('Telegram groups: welcome with a Play button, players join the group ranking, /top shows it');

  // faculty lists were corrected: a student's old faculty moves to the same faculty in the new list
  const oldMap = require('./faculties.json')._old; const uniOld = Object.keys(oldMap).find((k) => oldMap[k].length && require('./faculties.json')[k].some((x) => x[0].toLowerCase() === oldMap[k][oldMap[k].length - 1].toLowerCase()));
  if (uniOld) {
    const oi = oldMap[uniOld].length - 1; const ni = require('./faculties.json')[uniOld].findIndex((x) => x[0].toLowerCase() === oldMap[uniOld][oi].toLowerCase());
    await store2.set('u:900', { id: '900', name: 'Old', lang: 'uz', school: uniOld, group: 'f' + oi });
    assert.strictEqual((await app2.league.getUser('900')).group, 'f' + ni);
  }
  const uniGone = Object.keys(oldMap).find((k) => oldMap[k].some((n) => !require('./faculties.json')[k].some((x) => x[0].toLowerCase() === n.toLowerCase())));
  const gi = oldMap[uniGone].findIndex((n) => !require('./faculties.json')[uniGone].some((x) => x[0].toLowerCase() === n.toLowerCase()));
  await store2.set('u:901', { id: '901', name: 'Old2', lang: 'uz', school: uniGone, group: 'f' + gi });
  assert.strictEqual((await app2.league.getUser('901')).group, null, 'a faculty that is not in the new list asks the student to pick again');
  ok('corrected faculty lists: earlier choices move to the same faculty, or the student is asked to pick again');

  // ---------- launch push: founder numbers, invite badge, the owner's 100-player counter ----------
  {
    const st = memoryStore(null); sent.length = 0;
    let pclock = Date.parse('2026-12-21T10:00:00Z'); const pnow = () => pclock; // before the push starts
    const ap = createApp({ TELEGRAM_BOT_TOKEN: token, OWNER_ID: '999', PUBLIC_URL: 'https://league.example.com', PUSH_START: '2026-12-21T14:10:00Z', PUSH_END: '2026-12-23T18:59:59Z', FOUNDERS: '4' }, { store: st, now: pnow, fetch: fakeFetch });
    await ap.bot.setup();
    await ap.league.ensureUser({ id: 7001, first_name: 'Early' }); // an old player, from before the push
    pclock = Date.parse('2026-12-21T15:00:00Z');
    const host = await ap.league.ensureUser({ id: 7002, first_name: 'Host' });
    assert.strictEqual(host.founder, 2, 'second player ever gets founder #2');
    for (const [id, nm] of [[7003, 'Ali'], [7004, 'Vali'], [7005, 'Gani']]) {
      await ap.bot.handle({ message: { chat: { id, type: 'private' }, from: { id, first_name: nm, language_code: 'uz' }, text: '/start s_' + andijon12[0] + '_i7002' } });
    }
    assert.strictEqual((await ap.league.getUser('7004')).founder, 4);
    assert.strictEqual((await ap.league.getUser('7005')).founder, undefined, 'after the first FOUNDERS players nobody else gets the badge');
    assert(sent.some((x) => x.body.chat_id === 7003 && /3-o'yinchisi/.test(x.body.text)), 'welcome says the founder number');
    assert(!sent.some((x) => x.body.chat_id === 7005 && /Asoschi/.test(x.body.text || '')), 'no founder message once the places are gone');
    const old = await ap.league.getUser('7001'); const ps0 = await ap.league.pushState(old);
    assert.strictEqual(ps0.founder, 1, 'the player from before the push keeps founder #1'); assert.strictEqual(ps0.users, 5); assert.strictEqual(ps0.left, 0); assert.strictEqual(ps0.live, true);
    // invited friends count when they play their first round; the third one makes the host an ambassador
    sent.length = 0;
    for (const id of ['7003', '7004', '7005']) { await ap.league.join(id, andijon12[0]); await ap.league.setGroup(id, 'g8'); await ap.league.start(id); }
    await new Promise((r) => setTimeout(r, 30));
    const toHost = sent.filter((x) => x.body.chat_id === '7002' || x.body.chat_id === 7002).map((x) => x.body.text);
    assert.strictEqual(toHost.length, 3, 'host hears about each friend who played');
    assert(/1\/3/.test(toHost[0]) && /Elchi/.test(toHost[2]), 'progress, then the badge');
    const hp = await ap.league.pushState(await ap.league.getUser('7002'));
    assert.strictEqual(hp.friends, 3); assert.strictEqual(hp.ambassador, true); assert.strictEqual(hp.joined, 3);
    // owner's counter: only players who joined after the push started
    const ch = await ap.league.challenge();
    assert.strictEqual(ch.joined, 4); assert.strictEqual(ch.played, 3); assert.strictEqual(ch.src.invite, 3); assert.strictEqual(ch.src.self, 1);
    sent.length = 0;
    await ap.bot.handle({ message: { chat: { id: 999, type: 'private' }, from: { id: 999, first_name: 'Owner' }, text: '/stats' } });
    const so = sent.find((x) => x.body.chat_id === 999 && /Challenge/.test(x.body.text));
    assert(so && /5 \/ 100 new players/.test(so.body.text) && /3 of them played/.test(so.body.text), '/stats starts with the challenge counter');
    // the app sees the push card data; team list marks founders
    const mem = await ap.league.members(andijon12[0], 'week', 30);
    pclock = Date.parse('2026-12-24T08:00:00Z');
    assert.strictEqual((await ap.league.pushState(await ap.league.getUser('7003'))).live, false, 'card ends after Wednesday');
    assert(Array.isArray(mem));
    ok('launch push: founder numbers for the first players, Elchi badge after 3 friends play, /stats shows new players toward 100');
  }

  // ---------- database safety: every command stays inside "sl:" ----------
  const cmds = [];
  const realFetch = global.fetch;
  const kv = {};
  global.fetch = async (url, o) => { const c = JSON.parse(o.body); cmds.push(c); const op = c[0];
    if (op === 'SET') { if (c.includes('NX') && kv[c[1]] !== undefined) return { ok: true, json: async () => ({ result: null }) }; kv[c[1]] = c[2]; }
    const result = op === 'GET' ? (kv[c[1]] === undefined ? null : kv[c[1]]) : op === 'SCAN' ? ['0', []] : op === 'ZRANGE' ? [] : op === 'SET' ? 'OK' : op === 'MGET' ? c.slice(1).map((k) => (kv[k] === undefined ? null : kv[k])) : op === 'INCRBY' || op === 'ZINCRBY' || op === 'ZCARD' ? '1' : null;
    return { ok: true, json: async () => ({ result }) }; };
  const up = makeStore({ UPSTASH_REDIS_REST_URL: 'https://db.example', UPSTASH_REDIS_REST_TOKEN: 't' });
  const app3 = createApp({ DEV_LOGIN: '1' }, { store: up, now });
  await app3.league.ensureUser({ id: 9, first_name: 'X' }); await app3.league.join('9', andijon12[0]); await app3.league.setGroup('9', 'g7'); await app3.league.start('9');
  await app3.league.addPoints('9', andijon12[0], 50, 'g7'); await app3.league.top({ period: 'week', kind: 's', scope: 'all' }); await app3.league.pendingRequests(); await app3.league.stats(); await app3.league.challenge(); await app3.league.pushState(await app3.league.getUser('9'));
  global.fetch = realFetch;
  const bad = cmds.filter((c) => { const op = c[0]; if (/FLUSH|KEYS|RENAME|SELECT|CONFIG/.test(op)) return true;
    if (op === 'SCAN') return !String(c[3]).startsWith('sl:'); if (op === 'MGET') return c.slice(1).some((k) => !k.startsWith('sl:'));
    return !String(c[1]).startsWith('sl:'); });
  assert.strictEqual(bad.length, 0, 'commands outside sl: ' + JSON.stringify(bad));
  assert(cmds.length > 20);
  ok(`database safety: all ${cmds.length} database commands stay inside "sl:", nothing touches SAT or Snow Duel data`);

  console.log(`\nAll ${passed} checks passed.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
