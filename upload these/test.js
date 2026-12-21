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
  assert.strictEqual(pointsFor(1000), 15); assert.strictEqual(pointsFor(20000), 10);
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
  let res = await playRound(101);
  assert.strictEqual(res.done, true); assert.strictEqual(res.correct, 10); assert.strictEqual(res.score, 10 * pointsFor(3000));
  assert.strictEqual(res._st.seconds, 60); assert.strictEqual(res._p.level, 'C');
  assert.strictEqual(res.newBest, true); assert.strictEqual(res.gained, 150);
  ok(`class 9: 60 seconds, class 8-9 level questions; a full correct round scores ${res.score}`);

  const ids1 = res._p.qs.filter((q) => q.id).map((q) => q.id);
  let res2 = await playRound(101, { again: true, wrongEvery: 1 });
  assert.strictEqual(res2._st.round, 2); assert.strictEqual(res2.score, 0); assert.strictEqual(res2.best, 150); assert.strictEqual(res2.gained, 0);
  assert(!res2._p.qs.some((q) => q.id && ids1.includes(q.id)), 'no repeated questions in later rounds');
  let st = (await call('/api/play/start', {}, 101)).body; assert.strictEqual(st.status, 'done'); assert.strictEqual(st.best, 150);
  ok('unlimited rounds: new questions each round, only the best round counts for the team');

  await call('/api/me', {}, 102); await call('/api/join', { school: andijon12[0] }, 102); await call('/api/group', { group: 'g9' }, 102);
  res = await playRound(102, { fast: true });
  assert.strictEqual(res.score, 0, 'answers under 0.8 s do not count');
  ok('suspiciously fast answers score nothing');

  await call('/api/me', {}, 103); await call('/api/join', { school: andijon13[0] }, 103); await call('/api/group', { group: 'g3' }, 103);
  res = await playRound(103, { wrongEvery: 2 }); assert.strictEqual(res.correct, 5);
  assert.strictEqual(res._st.seconds, 108); assert.strictEqual(res._p.level, 'A');
  assert(res._p.qs.some((q) => q.kind === 'bank'));
  ok('class 3: 108 seconds and class 1-4 level questions from every subject');
  // rating = sum / (players + 10)
  let team = (await call('/api/team', {}, 101)).body;
  const r12 = Math.round((10 * pointsFor(3000) / (1 + 10)) * 10) / 10;
  assert.strictEqual(team.week.rating, r12); assert.strictEqual(team.week.players, 1); // player 102 scored 0, not counted
  assert.strictEqual(team.week.district.rank, 1); assert.strictEqual(team.week.district.total, 2);
  assert.strictEqual(team.members[0].name, 'Ali101');
  assert.strictEqual(team.derby.first, true); assert.strictEqual(team.derby.rival.id, andijon13[0]);
  assert.strictEqual(team.groups[0].group, 'g9');
  const team3 = (await call('/api/team', {}, 103)).body; assert.strictEqual(team3.week.district.rank, 2); assert(team3.derby.diff < 0);
  // a better round later adds only the difference
  res = await playRound(103, { again: true }); assert.strictEqual(res.newBest, true); assert.strictEqual(res.gained, 150 - 5 * pointsFor(3000));
  const team3b = (await call('/api/team', {}, 103)).body; assert.strictEqual(team3b.week.sum, 150);
  ok('school rating = points ÷ (players + 10), class contest, derby; a better round adds only the difference');

  // universities: real faculties from faculties.json
  const facs = require('./faculties.json');
  const fields = {}; for (const [uid, list] of Object.entries(facs)) list.forEach(([n, f], i) => { (fields[f] = fields[f] || []).push([uid, i]); });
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
  r = await fetch(base + '/faculties.json'); assert.strictEqual(Object.keys(await r.json()).length, Object.keys(facs).length);
  ok(`universities: real faculties (${Object.keys(facs).length} universities), faculty contest, national ranking by field (${fld})`);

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
  r = await fetch(base + '/api/card', { method: 'POST', headers: { 'X-Dev-User': '101' }, body: jpg }); const jurl = (await r.json()).url; assert(/\.jpg$/.test(jurl));
  r = await fetch(base + new URL(jurl, base).pathname); assert.strictEqual(r.headers.get('content-type'), 'image/jpeg');
  ok('story and share pictures (PNG and JPEG) saved for Telegram and Instagram');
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
  const inv = sent.find((s) => s.body.chat_id === 556);
  assert(inv.body.text.includes('Тебя пригласили')); assert(inv.body.reply_markup.inline_keyboard[0][0].web_app.url.includes('?s=' + andijon12[0]));
  ok('bot /start with an invite link: Russian for Russian Telegram, opens the game on that school');

  const u556 = await app2.league.getUser('556'); assert.strictEqual(u556.ref, andijon12[0]); assert.strictEqual(u556.lang, 'ru');
  await app2.league.join('556', andijon12[0]);
  sent.length = 0;
  await app2.bot.handle({ inline_query: { id: 'iq1', from: { id: 556 }, query: '' } });
  const ans = sent.find((s) => s.method === 'answerInlineQuery');
  assert(ans.body.results[0].reply_markup.inline_keyboard[0][0].url.endsWith('?start=s_' + andijon12[0]));
  ok('inline invite card links classmates straight to the school');

  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Jasur' }, text: '/stats' } });
  assert.strictEqual(sent.length, 1); assert(!/Users:/.test(sent[0].body.text)); // not the owner: gets help instead
  sent.length = 0;
  await app2.bot.handle({ message: { chat: { id: 999, type: 'private' }, from: { id: 999, first_name: 'Owner' }, text: '/stats' } });
  assert(/Users: 3/.test(sent[0].body.text));
  ok('/stats only for the owner');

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
  await app3.league.addPoints('9', andijon12[0], 50, 'g7'); await app3.league.top({ period: 'week', kind: 's', scope: 'all' }); await app3.league.pendingRequests(); await app3.league.stats();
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
