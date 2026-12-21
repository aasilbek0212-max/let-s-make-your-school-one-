/* Game rules: players, schools, the daily challenge, scores and rankings. */
'use strict';
const fs = require('fs');
const path = require('path');
const { makeRound, dailyHard, HARD_X, levelOf, timeLimitSec, pointsFor, QUESTIONS_PER_DAY, TIME_LIMIT_SEC, geniusRound, geniusPoints, GENIUS_SEC, BASE_POINTS } = require('./challenges');

const MIN_ANSWER_MS = 800;      // answers faster than this don't count (bots and copying)
const RATING_K = 10;            // rating = points / (players + 10)
const GROUP_K = 3;              // classes and faculties inside a school: points / (players + 3)
// groups a player can pick: classes for schools, fields of study for universities, teachers for both
const SCHOOL_GROUPS = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11', 'teach'];
// fields of study (for the national board by field); a university student picks one of the university's own faculties
const FIELDS = ['it', 'econ', 'med', 'ped', 'law', 'eng', 'lang', 'soc', 'nat', 'agro', 'art'];
const UNI_GROUPS = FIELDS.concat(['other', 'teach']); // older field-only choices, still shown for players who picked them
const WEEK_TTL = 60 * 86400;    // keep weekly data for 60 days
const STREAK_BONUS = { 3: 2000, 7: 5000, 30: 20000 }; // bonus points for playing that many days in a row
const REPLAY_CAP = 40000;       // most points a player's replays (round 2, 3, ...) can add to the team in one day
const DUEL_BONUS = 10000;       // points for the school that wins its daily duel
const SEEN_KEEP = 5000;         // question ids remembered per player, so questions don't repeat
const SEEN_TTL = 200 * 86400;
const DUEL_K = 3;               // duel score = today's points / (today's players + 3)
const TZ_OFFSET_MIN = 5 * 60;   // Tashkent is UTC+5 all year
const SOURCES = ['invite', 'story', 'link', 'group', 'self'];  // how a player found the game ('before' = joined before this was tracked)
const HEARD = ['friend', 'insta', 'tgchan', 'tiktok', 'teacher', 'other']; // answers to "where did you hear about us?"
const SHARES = ['inv', 'tg', 'ig', 'card'];           // invite cards, Telegram stories, Instagram stories, saved pictures

// ---------- dates (Tashkent time) ----------
function tashkent(ts) { return new Date((ts == null ? Date.now() : ts) + TZ_OFFSET_MIN * 60000); }
function dayOf(ts) { return tashkent(ts).toISOString().slice(0, 10); }
function weekOf(ts) { // week starts on Monday; id is that Monday's date
  const d = tashkent(ts); const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd);
  return 'w' + d.toISOString().slice(0, 10);
}
function daysLeftInWeek(ts) { const wd = (tashkent(ts).getUTCDay() + 6) % 7; return 7 - wd; } // today counts
function seasonOf(ts) { // school year: September to August
  const d = tashkent(ts); const y = d.getUTCFullYear(); const m = d.getUTCMonth();
  const a = m >= 8 ? y : y - 1; return 'y' + a + '-' + String((a + 1) % 100).padStart(2, '0');
}
function yesterday(day) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }

// ---------- the list of schools and universities ----------
function loadDirectory(file) {
  const raw = JSON.parse(fs.readFileSync(file || path.join(__dirname, 'schools.json'), 'utf8'));
  const byId = new Map();
  for (const [id, name, d, k, o] of raw.list) byId.set(id, { id, name, d, kind: k, own: o });
  let fac = {}; try { fac = JSON.parse(fs.readFileSync(path.join(__dirname, 'faculties.json'), 'utf8')); } catch (e) { /* no list */ }
  return { raw, byId, regions: raw.regions, districts: raw.districts, fac };
}

// 48-hour launch push (Dec 21-23, 2026): the first FOUNDERS players get the "Asoschi" badge for good,
// and a player whose invited friends have played their first round (AMBASSADOR of them) gets "Elchi".
// Change the dates and numbers on Render with PUSH_START, PUSH_END and FOUNDERS, without editing code.
const PUSH_DEFAULT = { start: '2026-12-21T14:10:00Z', end: '2026-12-23T18:59:59Z', founders: 150, ambassador: 3 };
function pushConfig(env) {
  env = env || {};
  const ts = (v, d) => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : Date.parse(d); };
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : d; };
  return { start: ts(env.PUSH_START, PUSH_DEFAULT.start), end: ts(env.PUSH_END, PUSH_DEFAULT.end), founders: num(env.FOUNDERS, PUSH_DEFAULT.founders), ambassador: num(env.AMBASSADOR_FRIENDS, PUSH_DEFAULT.ambassador) };
}

function makeLeague({ store, dir, now, push }) {
  now = now || (() => Date.now());
  const PUSH = push || pushConfig();
  let custom = null; // schools added after a player asked for them
  async function loadCustom() {
    if (!custom) { custom = (await store.get('custom')) || []; for (const s of custom) dir.byId.set(s.id, s); }
    return custom;
  }
  async function school(id) { await loadCustom(); const s = dir.byId.get(id); return s ? describe(s) : null; }
  function describe(s) {
    const d = dir.districts[s.d];
    return { id: s.id, name: s.name, kind: s.kind, own: s.own, d: s.d, r: d ? d[0] : null, district: d ? d[1] : '', region: d ? dir.regions[d[0]] : '' };
  }

  // ---------- players ----------
  async function getUser(uid) { const u = await store.get('u:' + uid); return u ? fixFaculty(u) : u; }
  // faculty lists were corrected (Dec 2026): move a student's old faculty choice to the same faculty in the new list
  async function fixFaculty(u) {
    const m = /^f(\d+)$/.exec(u.group || ''); const old = dir.fac._old || {};
    if (!m || u.facv === 2 || !u.school || !old[u.school]) return u;
    const name = String(old[u.school][+m[1]] || '').toLowerCase(); const list = dir.fac[u.school] || [];
    const idx = name ? list.findIndex((x) => x[0].toLowerCase() === name) : -1;
    u.group = idx >= 0 ? 'f' + idx : null; u.facv = 2; await saveUser(u); return u;
  }
  async function saveUser(u) { await store.set('u:' + u.id, u); }
  // How a player found the game, from the /start link: a friend's invite, a friend's story,
  // a shared team link with no name on it, or nothing at all (they found the bot themselves).
  function parseRef(payload, selfId) {
    const gm = /^g(-?\d{1,20})$/.exec(String(payload || ''));
    if (gm) return { src: 'group', chat: gm[1] }; // opened from the game's button in a Telegram group
    const m = /^(?:s_([a-z]\d+b?)|app)(?:_([it])(\d{1,15}))?$/i.exec(String(payload || ''));
    if (!m) return { src: 'self' };
    const by = m[3] && m[3] !== String(selfId) ? m[3] : null;
    const src = by ? (m[2].toLowerCase() === 't' ? 'story' : 'invite') : 'link';
    return { src, school: m[1] || null, by };
  }
  async function ensureUser(from, ref) {
    let u = await getUser(from.id);
    if (!u) {
      u = { id: String(from.id), name: cleanName(from.first_name), lang: /^ru|^be|^uk|^kk/i.test(from.language_code || '') ? 'ru' : 'uz', school: null, changes: 0, created: now(), remind: true, streak: 0, lastDay: null };
      const r = ref && typeof ref === 'object' ? ref : parseRef(ref, u.id);
      u.src = SOURCES.includes(r.src) ? r.src : 'self';
      if (r.by && r.by !== u.id) u.by = r.by;
      if (r.school) u.ref = r.school;
      const isNew = await store.add('seen:' + u.id, 1);
      await saveUser(u);
      if (isNew) await countNewUser(u);
      await store.zadd('remind', 1, u.id);
      Object.defineProperty(u, 'fresh', { value: !!isNew }); // not saved: tells the bot this is the first visit
    } else if (from.first_name && cleanName(from.first_name) !== u.name) { u.name = cleanName(from.first_name); await saveUser(u); }
    return u;
  }
  async function countNewUser(u) {
    const day = dayOf(u.created || now()); const per = weekOf(u.created || now());
    const nth = await store.incr('cnt:users');
    if (nth <= PUSH.founders && !u.founder) { u.founder = nth; await saveUser(u); } // one of the first players: "Asoschi" badge
    await store.incr('cnt:src:' + u.src);
    await store.incr('cnt:new:' + day); await store.expire('cnt:new:' + day, WEEK_TTL);
    await store.incr('cnt:new:' + day + ':' + u.src); await store.expire('cnt:new:' + day + ':' + u.src, WEEK_TTL);
    await store.incr('cnt:lang:' + u.lang);
    if (u.by) { await store.zincr('inv:all', 1, u.by); await store.zincr('inv:' + per, 1, u.by); await store.expire('inv:' + per, WEEK_TTL); }
  }
  // one tap after a plain /start: where did you hear about us?
  async function setHeard(uid, what) {
    const u = await getUser(uid); if (!u || u.heard || !HEARD.includes(what)) return false;
    u.heard = what; await saveUser(u); await store.incr('cnt:heard:' + what); return true;
  }
  // how many players each school or university has (kept up to date on join and change)
  async function moveMember(oldId, newId) {
    if (oldId) { const o = await school(oldId); if (o) await store.zincr('pop:' + (o.kind === 'u' ? 'u' : 's'), -1, oldId); }
    if (newId) { const n = await school(newId); if (n) await store.zincr('pop:' + (n.kind === 'u' ? 'u' : 's'), 1, newId); }
  }
  async function countShare(kind) {
    if (!SHARES.includes(kind)) return;
    const k = 'cnt:shares:' + dayOf(now()) + ':' + kind; await store.incr(k); await store.expire(k, WEEK_TTL);
  }

  async function join(uid, schoolId) {
    const u = await getUser(uid); if (!u) throw httpErr(404, 'no user');
    const s = await school(schoolId); if (!s) throw httpErr(400, 'unknown school');
    if (u.school === schoolId) return u;
    if (u.school && u.changes >= 1) throw httpErr(409, 'change used');
    if (u.school) u.changes = (u.changes || 0) + 1;
    if (u.school !== schoolId) { u.group = null; u.course = null; }
    const old = u.school;
    u.school = schoolId; u.ref = null;
    await saveUser(u);
    await store.incr('cnt:joined:' + schoolId);
    await moveMember(old, schoolId);
    return u;
  }

  // ---------- daily challenge ----------
  const strip = (q) => ({ q: q.q, choices: q.choices, kind: q.kind, hard: !!q.hard });
  // Players can play as many rounds a day as they like; only their best round of the day counts for the team.
  async function playState(uid) {
    const day = dayOf(now());
    const p = await store.get('p:' + day + ':' + uid);
    if (!p) return { status: 'new' };
    if (!p.done && now() > p.deadline) await finish(uid, p);
    const best = Number(await store.get('best:' + day + ':' + uid)) || 0;
    const [tday, rep] = await store.getMany(['tday:' + day + ':' + uid, 'rep:' + day + ':' + uid]);
    const base = { round: p.r || 1, level: p.level || '', best, teamToday: Number(tday) || 0, replayLeft: Math.max(0, REPLAY_CAP - (Number(rep) || 0)), replayCap: REPLAY_CAP, total: p.qs.length, seconds: p.limit || TIME_LIMIT_SEC, now: now() };
    if (p.done) return Object.assign(base, { status: 'done', score: p.score, correct: p.correct });
    return Object.assign(base, { status: 'playing', i: p.i, question: strip(p.qs[p.i]), deadline: p.deadline, score: p.score });
  }
  async function start(uid, again) {
    const u = await getUser(uid); if (!u || !u.school) throw httpErr(400, 'pick a school first');
    const sch = await school(u.school);
    if (!u.group) throw httpErr(428, sch.kind === 'u' ? 'pick your faculty first' : 'pick your class first');
    const day = dayOf(now()); const key = 'p:' + day + ':' + uid;
    let p = await store.get(key);
    if (p && !p.done && now() > p.deadline) { await finish(uid, p); p = await store.get(key); }
    if (!p || (p.done && again)) {
      // a round finished before this version had no 'best' saved: its score is already counted
      if (p && p.done && !p.r && (await store.get('best:' + day + ':' + uid)) == null) await store.set('best:' + day + ':' + uid, p.score, 2 * 86400);
      const t = now(); const r = p ? (p.r || 1) + 1 : 1;
      const seenKey = 'seenq:' + uid; const seen = (await store.get(seenKey)) || []; // every question this player has had, for months
      const level = levelOf(sch.kind, u.group); const limit = timeLimitSec(sch.kind, u.group);
      const field = sch.kind === 'u' && u.group !== 'found' ? await fieldOf(sch.id, u.group) : null;
      const recentKey = 'tplrec:' + uid; const recent = (await store.get(recentKey)) || []; // number templates the player had lately
      const qs = makeRound(day, uid + ':' + r, level, seen, field, recent);
      await store.set(recentKey, recent.concat(qs.filter((q) => q.tpl).map((q) => q.kind)).slice(-12), 30 * 86400);
      if (r === 1) { const h = dailyHard(day, level, field); if (!qs.some((q) => q.id === h.id)) qs[qs.length - 1] = h; } // the day's hard question closes the first round
      const np = { day, r, level, limit, school: u.school, group: u.group || null, qs, i: 0, shownAt: t, startedAt: t, deadline: t + limit * 1000, score: 0, correct: 0, log: [], done: false };
      if (r === 1) {
        if (!(await store.add(key, np, 2 * 86400))) return playState(uid);
        await store.incr('cnt:plays:' + day);
        if (!u.played) { // first round ever: count who came through a friend and actually played
          u.played = day; await saveUser(u);
          await store.incr('cnt:played:' + (u.src || 'before'));
          if (u.by) { const n = await store.zincr('invplay', 1, u.by); emit({ type: 'friendPlayed', by: String(u.by), uid: String(uid), n: Math.round(n) }); }
        }
      }
      else { if (!(await store.add('lock:' + day + ':' + uid + ':' + r, 1, 3600))) return playState(uid); await store.set(key, np, 2 * 86400); }
      await store.incr('cnt:rounds:' + day);
      await store.set(seenKey, seen.concat(qs.filter((q) => q.id && !q.hard).map((q) => q.id)).slice(-SEEN_KEEP), SEEN_TTL);
    }
    return playState(uid);
  }
  async function answer(uid, i, choice) {
    const day = dayOf(now()); const key = 'p:' + day + ':' + uid;
    const p = await store.get(key); if (!p) throw httpErr(400, 'not started');
    if (p.done) return { done: true, score: p.score, correct: p.correct, total: p.qs.length, best: Number(await store.get('best:' + day + ':' + uid)) || 0 };
    const t = now();
    if (t > p.deadline) { const fin = await finish(uid, p); return Object.assign({ done: true, timeUp: true, score: p.score, correct: p.correct, total: p.qs.length }, fin); }
    if (Number(i) !== p.i) throw httpErr(409, 'wrong question');
    const q = p.qs[p.i]; const ms = t - p.shownAt; const right = Number(choice) === q.answer;
    const tooFast = right && ms < MIN_ANSWER_MS;
    const pts = right && !tooFast ? pointsFor(ms, p.level) * (q.hard ? HARD_X : 1) : 0;
    p.score += pts; if (right && !tooFast) p.correct++;
    p.log.push([p.i, Number(choice), ms, pts]);
    p.i++; p.shownAt = t;
    const res = { right, tooFast, hard: !!q.hard, points: pts, speed: pts ? (q.hard ? pts / HARD_X : pts) - BASE_POINTS : 0, answer: q.answer, score: p.score };
    if (p.i >= p.qs.length) { const fin = await finish(uid, p); return Object.assign(res, { done: true, correct: p.correct, total: p.qs.length }, fin); }
    await store.set(key, p, 2 * 86400);
    return Object.assign(res, { next: { i: p.i, question: strip(p.qs[p.i]) }, deadline: p.deadline });
  }
  async function finish(uid, p) {
    if (p.done) return {};
    p.done = true; p.finishedAt = now();
    const key = 'p:' + p.day + ':' + uid;
    await store.set(key, p, 2 * 86400);
    const bestKey = 'best:' + p.day + ':' + uid;
    const best = Number(await store.get(bestKey)) || 0;
    const u = await getUser(uid);
    let streakBonus = null;
    if (u && u.lastDay !== p.day) {
      u.streak = u.lastDay === yesterday(p.day) ? (u.streak || 0) + 1 : 1; u.lastDay = p.day;
      if (STREAK_BONUS[u.streak]) streakBonus = { days: u.streak, points: STREAK_BONUS[u.streak] };
    }
    if (u) { u.lastScore = Math.max(best, p.score); await saveUser(u); }
    // What the team gets from this round:
    //   the first round of the day counts in full;
    //   a replay counts half, or in full when every answer is right;
    //   replays add at most REPLAY_CAP points a day, so spamming rounds can't buy the ranking.
    const r = p.r || 1; const perfect = p.correct === p.qs.length && p.score > 0;
    let counted = r === 1 || perfect ? p.score : Math.round(p.score / 2); let capped = false;
    const repKey = 'rep:' + p.day + ':' + uid;
    if (r > 1 && counted > 0) {
      const used = Number(await store.get(repKey)) || 0; const left = Math.max(0, REPLAY_CAP - used);
      if (counted > left) { counted = left; capped = true; }
      if (counted > 0) { await store.incr(repKey, counted); await store.expire(repKey, 2 * 86400); }
    }
    if (p.score > best) await store.set(bestKey, p.score, 2 * 86400);
    let out = { best: Math.max(best, p.score), newBest: p.score > best, gained: counted, counted: r === 1 ? 'full' : perfect ? 'perfect' : 'half', capped, took: [] };
    if (counted > 0) {
      const { took } = await addPoints(uid, p.school, counted, p.group);
      out.took = took;
      const tk = 'tday:' + p.day + ':' + uid; await store.incr(tk, counted); await store.expire(tk, 2 * 86400);
    }
    out.replayLeft = Math.max(0, REPLAY_CAP - (Number(await store.get(repKey)) || 0));
    out.teamToday = Number(await store.get('tday:' + p.day + ':' + uid)) || 0;
    if (streakBonus) { // the streak bonus goes to the team too (it doesn't change today's best round)
      const r2 = await addPoints(uid, p.school, streakBonus.points, p.group);
      out.streakBonus = streakBonus; out.took = [...new Set(out.took.concat(r2.took))];
    }
    return out;
  }

  // ---------- "Daho 5": five very hard questions once a day, opens after the first round ----------
  async function geniusState(uid) {
    const day = dayOf(now()); let g = await store.get('gq:' + day + ':' + uid);
    if (!g) { const p = await store.get('p:' + day + ':' + uid); return { status: p && (p.done || (p.r || 1) > 1) ? 'ready' : 'locked', total: 5, seconds: GENIUS_SEC }; }
    if (!g.done && now() > g.deadline) { await geniusFinish(uid, g); g = await store.get('gq:' + day + ':' + uid); }
    if (g.done) return { status: 'done', score: g.score, correct: g.correct, total: g.qs.length };
    return { status: 'playing', i: g.i, question: strip(g.qs[g.i]), deadline: g.deadline, now: now(), score: g.score, total: g.qs.length, seconds: GENIUS_SEC, level: g.level };
  }
  async function geniusStart(uid) {
    const u = await getUser(uid); if (!u || !u.school || !u.group) throw httpErr(400, 'pick a school first');
    const st = await geniusState(uid); if (st.status === 'locked') throw httpErr(423, 'play the first round first');
    if (st.status !== 'ready') return st;
    const sch = await school(u.school); const day = dayOf(now()); const t = now();
    const level = levelOf(sch.kind, u.group);
    const g = { day, level, school: u.school, group: u.group, qs: geniusRound(day, level), i: 0, shownAt: t, deadline: t + GENIUS_SEC * 1000, score: 0, correct: 0, done: false };
    if (await store.add('gq:' + day + ':' + uid, g, 2 * 86400)) await store.incr('cnt:genius:' + day);
    return geniusState(uid);
  }
  async function geniusAnswer(uid, i, choice) {
    const day = dayOf(now()); const key = 'gq:' + day + ':' + uid;
    const g = await store.get(key); if (!g) throw httpErr(400, 'not started');
    if (g.done) return { done: true, score: g.score, correct: g.correct, total: g.qs.length };
    const t = now();
    if (t > g.deadline) { const fin = await geniusFinish(uid, g); return Object.assign({ done: true, timeUp: true, score: g.score, correct: g.correct, total: g.qs.length }, fin); }
    if (Number(i) !== g.i) throw httpErr(409, 'wrong question');
    const q = g.qs[g.i]; const ms = t - g.shownAt; const right = Number(choice) === q.answer; const tooFast = right && ms < MIN_ANSWER_MS;
    const pts = right && !tooFast ? geniusPoints(ms) : 0;
    g.score += pts; if (pts) g.correct++; g.i++; g.shownAt = t;
    const res = { right, tooFast, points: pts, speed: pts ? pts - 5000 : 0, answer: q.answer, score: g.score };
    if (g.i >= g.qs.length) { const fin = await geniusFinish(uid, g); return Object.assign(res, { done: true, correct: g.correct, total: g.qs.length }, fin); }
    await store.set(key, g, 2 * 86400);
    return Object.assign(res, { next: { i: g.i, question: strip(g.qs[g.i]) }, deadline: g.deadline });
  }
  async function geniusFinish(uid, g) {
    if (g.done) return {};
    g.done = true; await store.set('gq:' + g.day + ':' + uid, g, 2 * 86400);
    if (!g.score) return { gained: 0, took: [] };
    const { took } = await addPoints(uid, g.school, g.score, g.group); // counts in full, outside the replay limit
    const tk = 'tday:' + g.day + ':' + uid; await store.incr(tk, g.score); await store.expire(tk, 2 * 86400);
    return { gained: g.score, took };
  }

  // ---------- scores and rankings ----------
  const periods = () => [weekOf(now()), seasonOf(now())];
  // Fight for 1st place: when a school takes 1st in its district (this week), or a player takes 1st inside
  // their school, the one who lost it hears about it (the bot sends the message, at most once a day each).
  const listeners = [];
  function onEvent(fn) { listeners.push(fn); }
  function emit(ev) { for (const fn of listeners) Promise.resolve().then(() => fn(ev)).catch((e) => console.warn('[event]', e.message)); }
  const leaderOf = async (key) => { const r = await store.zrange(key, 0, 0); return r[0] ? r[0][0] : null; };
  async function addPoints(uid, schoolId, pts, group) {
    const s = await school(schoolId); if (!s) return { took: [] };
    const took = [];
    { // the player's Telegram groups (weekly group ranking)
      const u = await store.get('u:' + uid); const per = weekOf(now());
      for (const c of (u && u.chats) || []) { await store.zincr('cp:' + per + ':' + c, pts, String(uid)); await store.expire('cp:' + per + ':' + c, WEEK_TTL); }
    }
    { // today's duel score
      const day = dayOf(now());
      await store.incr('dsum:' + day + ':' + schoolId, pts); await store.expire('dsum:' + day + ':' + schoolId, 3 * 86400);
      if (await store.add('dpl:' + day + ':' + schoolId + ':' + uid, 1, 3 * 86400)) { await store.incr('dn:' + day + ':' + schoolId); await store.expire('dn:' + day + ':' + schoolId, 3 * 86400); }
    }
    for (const per of periods()) {
      const isWeek = per[0] === 'w';
      if (group) await addGroupPoints(per, s, uid, group, pts, isWeek);
      const mKey = 'm:' + per + ':' + schoolId;
      const topBefore = isWeek ? await leaderOf(mKey) : null;
      await store.zincr(mKey, pts, String(uid));           // player inside the school
      if (isWeek && topBefore && topBefore !== String(uid) && (await leaderOf(mKey)) === String(uid)) {
        took.push('school'); emit({ type: 'playerTop', uid: String(uid), lost: topBefore, school: schoolId });
      }
      const sum = await store.incr('sum:' + per + ':' + schoolId, pts);
      let n;
      if (await store.add('pl:' + per + ':' + schoolId + ':' + uid, 1, isWeek ? WEEK_TTL : 400 * 86400)) n = await store.incr('n:' + per + ':' + schoolId);
      else n = Number(await store.get('n:' + per + ':' + schoolId)) || 1;
      const rating = Math.round((sum / (n + RATING_K)) * 10) / 10;
      for (const lb of boards(per, s)) {
        const before = isWeek ? await leaderOf(lb) : null;
        await store.zadd(lb, rating, schoolId);
        if (isWeek && n === 1) await store.expire(lb, WEEK_TTL).catch(() => {});
        if (isWeek && before !== schoolId && (await leaderOf(lb)) === schoolId) {
          const scope = /:d\d+$/.test(lb) ? 'district' : /:r\d+$/.test(lb) ? 'region' : 'country';
          took.push(scope);
          if (before && scope === 'district') emit({ type: 'schoolTop', school: schoolId, lost: before, by: String(uid) });
        }
      }
      if (isWeek && n === 1) for (const k of ['m:', 'sum:', 'n:']) await store.expire(k + per + ':' + schoolId, WEEK_TTL).catch(() => {});
    }
    return { took };
  }
  // bonus points for a whole school (daily duel win): raises its total without adding a player
  async function schoolBonus(schoolId, pts) {
    const s = await school(schoolId); if (!s) return;
    for (const per of periods()) {
      const n = Number(await store.get('n:' + per + ':' + schoolId)) || 0; if (!n) continue; // nobody played this period yet
      const sum = await store.incr('sum:' + per + ':' + schoolId, pts);
      const rating = Math.round((sum / (n + RATING_K)) * 10) / 10;
      for (const lb of boards(per, s)) await store.zadd(lb, rating, schoolId);
    }
  }

  // ---------- daily duel: each school meets the school next to it in its district's weekly ranking ----------
  async function duelScore(day, id) {
    const [sum, n] = await store.getMany(['dsum:' + day + ':' + id, 'dn:' + day + ':' + id]);
    const players = Number(n) || 0; return { players, score: Math.round(((Number(sum) || 0) / (players + DUEL_K)) * 10) / 10 };
  }
  async function buildDuels(day, s) {
    const k = s.kind === 'u' ? 'u' : 's';
    if (!(await store.add('duelb:' + day + ':' + k + ':d' + s.d, 1, 3 * 86400))) return;
    let rows = await store.zrange('lb:' + weekOf(now()) + ':' + k + ':d' + s.d, 0, 999);
    if (rows.length < 2) rows = await store.zrange('lb:' + seasonOf(now()) + ':' + k + ':d' + s.d, 0, 999); // early Monday: last ranking of the season
    const ids = rows.map((r) => r[0]);
    for (let i = 0; i + 1 < ids.length; i += 2) {
      await store.add('duel:' + day + ':' + ids[i], ids[i + 1], 3 * 86400); await store.add('duel:' + day + ':' + ids[i + 1], ids[i], 3 * 86400);
    }
    if (ids.length % 2 === 1 && ids.length >= 3) await store.add('duel:' + day + ':' + ids[ids.length - 1], ids[ids.length - 2], 3 * 86400); // the odd one out meets the school above
  }
  async function settleDuel(day, id) {
    const rival = await store.get('duel:' + day + ':' + id); if (!rival) return null;
    const pair = [id, rival].sort().join('|');
    if (await store.add('dset:' + day + ':' + pair, 1, 3 * 86400)) {
      const [a, b] = [await duelScore(day, id), await duelScore(day, rival)];
      const winner = a.score > b.score ? id : b.score > a.score ? rival : null;
      if (winner) await schoolBonus(winner, DUEL_BONUS);
      await store.set('dres:' + day + ':' + id, { rival, mine: a.score, theirs: b.score, result: winner === id ? 'won' : winner ? 'lost' : 'tie' }, 3 * 86400);
      if ((await store.get('duel:' + day + ':' + rival)) === id) await store.set('dres:' + day + ':' + rival, { rival: id, mine: b.score, theirs: a.score, result: winner === rival ? 'won' : winner ? 'lost' : 'tie' }, 3 * 86400);
    }
    return store.get('dres:' + day + ':' + id);
  }
  async function duelOf(schoolId) {
    const s = await school(schoolId); if (!s) return null;
    const day = dayOf(now()); const yday = yesterday(day);
    const last = await settleDuel(yday, schoolId);
    let rivalId = await store.get('duel:' + day + ':' + schoolId);
    if (!rivalId) { await buildDuels(day, s); rivalId = await store.get('duel:' + day + ':' + schoolId); }
    const out = { bonus: DUEL_BONUS, yesterday: null, rival: null };
    if (last) { const r = await school(last.rival); out.yesterday = Object.assign({}, last, { rivalName: r ? r.name : '' }); }
    if (rivalId) {
      const r = await school(rivalId); const [a, b] = [await duelScore(day, schoolId), await duelScore(day, rivalId)];
      out.rival = { id: rivalId, name: r ? r.name : '', district: r ? r.district : '' }; out.mine = a; out.theirs = b;
    }
    return out;
  }

  // ---------- Telegram groups: a class or course group plays together and sees its own weekly ranking ----------
  async function saveChat(chat) { if (chat && chat.id) await store.set('chat:' + chat.id, { id: String(chat.id), title: String(chat.title || '').slice(0, 80), at: now() }, 400 * 86400); }
  async function chatInfo(chatId) { return store.get('chat:' + chatId); }
  async function joinChat(uid, chatId) {
    const u = await getUser(uid); if (!u) return null; chatId = String(chatId);
    const chats = (u.chats || []).filter((c) => c !== chatId); chats.unshift(chatId); u.chats = chats.slice(0, 5);
    await saveUser(u); await store.zadd('cm:' + chatId, now(), String(uid));
    return chatInfo(chatId);
  }
  async function chatTop(chatId, limit) {
    const rows = (await store.zrange('cp:' + weekOf(now()) + ':' + chatId, 0, 49)).filter((r) => r[1] > 0);
    const users = await store.getMany(rows.map((r) => 'u:' + r[0]));
    const schools = {}; const players = [];
    for (let i = 0; i < rows.length; i++) {
      const u = users[i] || {}; const s = u.school ? await school(u.school) : null;
      if (i < (limit || 10)) players.push({ rank: i + 1, name: u.name || '—', school: s ? s.name : '', points: rows[i][1] });
      if (s) { schools[s.id] = schools[s.id] || { name: s.name, points: 0, players: 0 }; schools[s.id].points += rows[i][1]; schools[s.id].players++; }
    }
    return { players, schools: Object.values(schools).sort((a, b) => b.points - a.points).slice(0, 5), members: await store.zcard('cm:' + chatId) };
  }

  // players of a school who played this week (for "your school lost 1st place" messages)
  async function weekPlayers(schoolId, limit) { return (await store.zrange('m:' + weekOf(now()) + ':' + schoolId, 0, (limit || 300) - 1)).map((r) => r[0]); }
  // classes inside a school, faculties inside a university; for universities also a national board per field of study
  async function addGroupPoints(per, s, uid, group, pts, isWeek) {
    const base = per + ':' + s.id + ':' + group;
    const sum = await store.incr('gsum:' + base, pts);
    let n;
    if (await store.add('gpl:' + base + ':' + uid, 1, isWeek ? WEEK_TTL : 400 * 86400)) n = await store.incr('gn:' + base);
    else n = Number(await store.get('gn:' + base)) || 1;
    const rating = Math.round((sum / (n + GROUP_K)) * 10) / 10;
    await store.zadd('gb:' + per + ':' + s.id, rating, group);
    const field = s.kind === 'u' ? await fieldOf(s.id, group) : null;
    if (field) {
      // a university's score in a field = its best faculty rating in that field
      const fkey = 'fb:' + per + ':' + field; const cur = (await store.zscore(fkey, s.id)) || 0;
      if (rating > cur) await store.zadd(fkey, rating, s.id);
      await store.set('fg:' + per + ':' + field + ':' + s.id, group, isWeek ? WEEK_TTL : 400 * 86400);
    }
    if (isWeek && n === 1) for (const k of ['gsum:' + base, 'gn:' + base, 'gb:' + per + ':' + s.id].concat(field ? ['fb:' + per + ':' + field] : [])) await store.expire(k, WEEK_TTL).catch(() => {});
  }
  async function groupBoard(schoolId, periodName) {
    const per = periodKey(periodName); const rows = await store.zrange('gb:' + per + ':' + schoolId, 0, 30);
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const base = per + ':' + schoolId + ':' + rows[i][0];
      const [sum, n] = await store.getMany(['gsum:' + base, 'gn:' + base]);
      out.push({ rank: i + 1, group: rows[i][0], rating: rows[i][1], players: Number(n) || 0, sum: Number(sum) || 0 });
    }
    return out;
  }
  // faculties: f<n> = n-th faculty in faculties.json, c<n> = one added by a student and approved, plus teach/other
  let cfac = null;
  async function customFac() { if (!cfac) cfac = (await store.get('cfac')) || {}; return cfac; }
  async function facultiesOf(uniId) { const c = await customFac(); return { list: dir.fac[uniId] || [], custom: c[uniId] || [] }; }
  async function fieldOf(uniId, group) {
    if (FIELDS.includes(group)) return group; // older choice
    const { list, custom } = await facultiesOf(uniId);
    let m = /^f(\d+)$/.exec(group || ''); if (m && list[+m[1]]) return list[+m[1]][1];
    m = /^c(\d+)$/.exec(group || ''); if (m && custom[+m[1]]) return custom[+m[1]][1];
    return null;
  }
  async function fieldTop(periodName, field, limit) {
    if (!FIELDS.includes(field)) return { total: 0, rows: [] };
    const per = periodKey(periodName); const key = 'fb:' + per + ':' + field;
    const rows = await store.zrange(key, 0, (limit || 50) - 1); await loadCustom();
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const s = dir.byId.get(rows[i][0]); if (!s) continue; const d = describe(s);
      const g = (await store.get('fg:' + per + ':' + field + ':' + s.id)) || field;
      const n = await store.get('gn:' + per + ':' + s.id + ':' + g);
      out.push({ rank: i + 1, id: s.id, name: s.name, district: d.district, region: d.region, rating: rows[i][1], players: Number(n) || 0 });
    }
    return { total: await store.zcard(key), rows: out };
  }
  async function setGroup(uid, group, course) {
    const u = await getUser(uid); if (!u || !u.school) throw httpErr(400, 'pick a school first');
    const s = await school(u.school);
    let ok;
    if (s.kind === 'u') {
      const { list, custom } = await facultiesOf(s.id);
      const m = /^([fc])(\d+)$/.exec(group);
      ok = group === 'teach' || group === 'other' || group === 'found' || (m && (m[1] === 'f' ? list : custom)[+m[2]] != null);
    } else ok = SCHOOL_GROUPS.includes(group);
    if (!ok) throw httpErr(400, 'bad group');
    u.group = group; if (s.kind === 'u') u.facv = 2;
    u.course = s.kind === 'u' && group !== 'teach' && group !== 'found' && Number(course) >= 1 && Number(course) <= 6 ? Number(course) : null;
    await saveUser(u);
    return u;
  }

  function boards(per, s) {
    const k = s.kind === 'u' ? 'u' : 's';
    const out = ['lb:' + per + ':' + k + ':all'];
    if (s.r != null) out.push('lb:' + per + ':' + k + ':r' + s.r);
    if (s.d != null) out.push('lb:' + per + ':' + k + ':d' + s.d);
    return out;
  }
  function periodKey(name) { return name === 'season' ? seasonOf(now()) : weekOf(now()); }
  async function schoolStats(per, id) {
    const [sum, n] = await store.getMany(['sum:' + per + ':' + id, 'n:' + per + ':' + id]);
    return { sum: Number(sum) || 0, players: Number(n) || 0 };
  }
  async function rankInfo(schoolId, periodName) {
    const s = await school(schoolId); if (!s) return null;
    const per = periodKey(periodName); const out = { school: s, period: periodName };
    const [lbAll, lbR, lbD] = boards(per, s);
    for (const [name, lb] of [['district', lbD], ['region', lbR], ['country', lbAll]]) {
      if (!lb) continue;
      const r = await store.zrank(lb, schoolId);
      out[name] = { rank: r == null ? null : r + 1, total: await store.zcard(lb) };
    }
    const st = await schoolStats(per, schoolId); out.sum = st.sum; out.players = st.players;
    out.rating = (await store.zscore(lbAll, schoolId)) || 0;
    return out;
  }
  async function top({ period, kind, scope, idx, limit }) {
    const per = periodKey(period); const k = kind === 'u' ? 'u' : 's';
    const lb = 'lb:' + per + ':' + k + ':' + (scope === 'r' ? 'r' + Number(idx) : scope === 'd' ? 'd' + Number(idx) : 'all');
    const rows = await store.zrange(lb, 0, Math.min(100, limit || 50) - 1);
    await loadCustom();
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const s = dir.byId.get(rows[i][0]); if (!s) continue;
      const d = describe(s); const st = await schoolStats(per, s.id);
      out.push({ rank: i + 1, id: s.id, name: s.name, district: d.district, region: d.region, rating: rows[i][1], players: st.players, sum: st.sum });
    }
    return { total: await store.zcard(lb), rows: out };
  }
  async function members(schoolId, periodName, limit) {
    const per = periodKey(periodName);
    const rows = await store.zrange('m:' + per + ':' + schoolId, 0, (limit || 30) - 1);
    const users = await store.getMany(rows.map((r) => 'u:' + r[0]));
    const today = dayOf(now()); const yd = yesterday(today);
    return rows.map((r, i) => { const u = users[i] || {}; return { rank: i + 1, id: r[0], name: u.name || '—', group: u.group || null, course: u.course || null, points: r[1], streak: u.lastDay === today || u.lastDay === yd ? u.streak || 0 : 0, founder: !!u.founder || (!!u.created && u.created < PUSH.start) }; });
  }
  async function myRankInSchool(uid, schoolId, periodName) {
    const per = periodKey(periodName); const key = 'm:' + per + ':' + schoolId;
    const r = await store.zrank(key, String(uid));
    return { rank: r == null ? null : r + 1, total: await store.zcard(key), points: (await store.zscore(key, String(uid))) || 0 };
  }
  // weekly derby: you against the school right above you in your district (or right below, if you're first)
  async function derby(schoolId) {
    const s = await school(schoolId); if (!s || s.d == null) return null;
    const per = weekOf(now()); const lb = boards(per, s)[2];
    const r = await store.zrank(lb, schoolId); const daysLeft = daysLeftInWeek(now());
    const mine = (await store.zscore(lb, schoolId)) || 0;
    let rivalRow;
    if (r == null) { const last = await store.zrange(lb, 0, 0); rivalRow = last[0]; } // not ranked yet: chase the leader
    else if (r === 0) rivalRow = (await store.zrange(lb, 1, 1))[0];
    else rivalRow = (await store.zrange(lb, r - 1, r - 1))[0];
    if (!rivalRow) return { daysLeft, rival: null, first: r === 0 };
    const rv = dir.byId.get(rivalRow[0]);
    return { daysLeft, first: r === 0, rival: rv ? { id: rv.id, name: rv.name, rating: rivalRow[1] } : null, mine, diff: Math.round((mine - rivalRow[1]) * 10) / 10 };
  }

  // ---------- "I can't find my school" ----------
  async function requestSchool(uid, { name, kind, d }) {
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (name.length < 4) throw httpErr(400, 'name too short');
    d = Number(d); if (!dir.districts[d]) throw httpErr(400, 'bad district');
    kind = kind === 'u' ? 'u' : 's';
    const open = await store.get('reqby:' + uid);
    if (open) { const old = await store.get('req:' + open); if (old && old.status === 'pending') throw httpErr(429, 'request pending'); }
    const id = String(await store.incr('cnt:req'));
    const req = { id, uid: String(uid), name, kind, d, status: 'pending', at: now() };
    await store.set('req:' + id, req); await store.set('reqby:' + uid, id);
    return req;
  }
  // a university student whose faculty isn't listed asks for it to be added
  async function requestFaculty(uid, { name, field }) {
    const u = await getUser(uid); if (!u || !u.school) throw httpErr(400, 'no university');
    const s = await school(u.school); if (s.kind !== 'u') throw httpErr(400, 'not a university');
    name = String(name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name.length < 3) throw httpErr(400, 'name too short');
    field = FIELDS.includes(field) ? field : 'soc';
    const open = await store.get('reqby:' + uid);
    if (open) { const old = await store.get('req:' + open); if (old && old.status === 'pending') throw httpErr(429, 'request pending'); }
    const id = String(await store.incr('cnt:req'));
    const req = { id, type: 'fac', uid: String(uid), uni: s.id, name, field, status: 'pending', at: now() };
    await store.set('req:' + id, req); await store.set('reqby:' + uid, id);
    if (!u.group) { u.group = 'other'; await saveUser(u); }
    return req;
  }
  async function pendingRequests() {
    const ks = await store.keys('req:'); const all = await store.getMany(ks);
    return all.filter((r) => r && r.status === 'pending').sort((a, b) => a.at - b.at);
  }
  async function decide(reqId, ok) {
    const req = await store.get('req:' + reqId); if (!req || req.status !== 'pending') return null;
    req.status = ok ? 'approved' : 'rejected'; req.decidedAt = now();
    if (ok && req.type === 'fac') {
      const c = await customFac(); c[req.uni] = c[req.uni] || [];
      let idx = c[req.uni].findIndex((x) => x[0].toLowerCase() === req.name.toLowerCase());
      if (idx < 0) { c[req.uni].push([req.name, req.field]); idx = c[req.uni].length - 1; await store.set('cfac', c); }
      req.group = 'c' + idx;
      const u = await getUser(req.uid);
      if (u && u.school === req.uni) { u.group = req.group; await saveUser(u); }
    } else if (ok) {
      await loadCustom();
      const s = { id: 'x' + req.id, name: req.name, d: req.d, kind: req.kind, own: 'n' };
      custom.push(s); dir.byId.set(s.id, s);
      await store.set('custom', custom);
      req.schoolId = s.id;
      const u = await getUser(req.uid);
      if (u && !u.school) { u.school = s.id; await saveUser(u); await moveMember(null, s.id); }
    }
    await store.set('req:' + reqId, req);
    return req;
  }
  async function myRequest(uid) { const id = await store.get('reqby:' + uid); return id ? store.get('req:' + id) : null; }

  // ---------- launch push: founders counter, invite badge ----------
  async function pushState(u) {
    if (u.founder == null && (u.created || 0) < PUSH.start) { u.founder = true; await saveUser(u); } // played before the push started
    const users = Number(await store.get('cnt:users')) || 0;
    const friends = Math.round((await store.zscore('invplay', String(u.id))) || 0);
    const joined = Math.round((await store.zscore('inv:all', String(u.id))) || 0);
    return { users, founders: PUSH.founders, left: Math.max(0, PUSH.founders - users), founder: u.founder || null, friends, joined, need: PUSH.ambassador, ambassador: friends >= PUSH.ambassador, end: PUSH.end, live: now() < PUSH.end };
  }
  // owner's view of the 100-player challenge: real players who joined since the push started
  async function challenge() {
    const ids = (await store.keys('u:')).filter((k) => /^u:\d+$/.test(k));
    const users = (await store.getMany(ids)).filter(Boolean).filter((u) => (u.created || 0) >= PUSH.start);
    const out = { start: PUSH.start, end: PUSH.end, goal: 100, joined: users.length, played: 0, withSchool: 0, src: {}, byDay: {} };
    for (const u of users) {
      if (u.played || u.lastDay) out.played++;
      if (u.school) out.withSchool++;
      out.src[u.src || 'self'] = (out.src[u.src || 'self'] || 0) + 1;
      const d = dayOf(u.created); out.byDay[d] = (out.byDay[d] || 0) + 1;
    }
    return out;
  }

  // ---------- owner stats ----------
  // Players from before this was tracked are counted once from their saved records (runs one time).
  async function backfillStats(force) {
    if (!force && !(await store.add('mig:stats1', now()))) return false;
    const ids = (await store.keys('u:')).filter((k) => /^u:\d+$/.test(k));
    const users = (await store.getMany(ids)).filter(Boolean);
    const c = { src: {}, lang: {}, day: {}, daySrc: {}, pop: { s: {}, u: {} }, inv: {}, played: {}, invplay: {} };
    const add = (o, k, n) => { o[k] = (o[k] || 0) + (n || 1); };
    const recent = new Set(); for (let i = 0; i < 8; i++) recent.add(dayOf(now() - i * 86400000));
    await loadCustom();
    for (const u of users) {
      const src = u.src || 'before'; add(c.src, src); add(c.lang, u.lang || 'uz');
      const d = dayOf(u.created || now()); if (recent.has(d)) { add(c.day, d); add(c.daySrc, d + ':' + src); }
      if (u.school) { const sc = dir.byId.get(u.school); if (sc) add(c.pop[sc.kind === 'u' ? 'u' : 's'], u.school); }
      if (u.by) add(c.inv, u.by);
      if (u.played || u.lastDay) { add(c.played, src); if (u.by) add(c.invplay, u.by); }
    }
    for (const k of SOURCES.concat('before')) { await store.set('cnt:src:' + k, c.src[k] || 0); await store.set('cnt:played:' + k, c.played[k] || 0); }
    for (const k of ['uz', 'ru']) await store.set('cnt:lang:' + k, c.lang[k] || 0);
    for (const [d, n] of Object.entries(c.day)) await store.set('cnt:new:' + d, n, WEEK_TTL);
    for (const [k, n] of Object.entries(c.daySrc)) await store.set('cnt:new:' + k, n, WEEK_TTL);
    for (const kind of ['s', 'u']) for (const [id, n] of Object.entries(c.pop[kind])) await store.zadd('pop:' + kind, n, id);
    for (const [id, n] of Object.entries(c.inv)) await store.zadd('inv:all', n, id);
    for (const [id, n] of Object.entries(c.invplay)) await store.zadd('invplay', n, id);
    if (users.length > Number(await store.get('cnt:users') || 0)) await store.set('cnt:users', users.length);
    return users.length;
  }

  async function stats() {
    await backfillStats().catch((e) => console.warn('[stats] backfill', e.message));
    await loadCustom();
    const t = now(); const day = dayOf(t); const per = weekOf(t);
    const days = []; for (let i = 6; i >= 0; i--) days.push(dayOf(t - i * 86400000));
    const keys = ['cnt:users', 'cnt:req', 'cnt:rounds:' + day, 'cnt:lang:uz', 'cnt:lang:ru']
      .concat(days.map((d) => 'cnt:new:' + d), days.map((d) => 'cnt:plays:' + d))
      .concat(SOURCES.concat('before').map((k) => 'cnt:src:' + k), SOURCES.concat('before').map((k) => 'cnt:played:' + k))
      .concat(...SOURCES.map((k) => days.map((d) => 'cnt:new:' + d + ':' + k)))
      .concat(HEARD.map((k) => 'cnt:heard:' + k))
      .concat(...SHARES.map((k) => days.map((d) => 'cnt:shares:' + d + ':' + k)));
    const v = (await store.getMany(keys)).map((x) => Number(x) || 0); let i = 0;
    const take = (n) => v.slice(i, (i += n));
    const [users, reqs, roundsToday, uz, ru] = take(5);
    const newByDay = take(7); const playsByDay = take(7);
    const srcAll = {}; for (const k of SOURCES.concat('before')) srcAll[k] = v[i++];
    const played = {}; for (const k of SOURCES.concat('before')) played[k] = v[i++];
    const srcWeek = {}; for (const k of SOURCES) srcWeek[k] = take(7).reduce((a, b) => a + b, 0);
    const heard = {}; for (const k of HEARD) heard[k] = v[i++];
    const shares = {}; for (const k of SHARES) { const w = take(7); shares[k] = { today: w[6], week: w.reduce((a, b) => a + b, 0) }; }

    const popRows = async (kind, limit) => (await store.zrange('pop:' + kind, 0, limit - 1)).filter((r) => r[1] > 0);
    const placeOf = (id) => { const sc = dir.byId.get(id); return sc ? describe(sc) : null; };
    const named = (rows) => rows.map(([id, n]) => { const d = placeOf(id); return { id, name: d ? d.name : id, district: d ? d.district : '', region: d ? d.region : '', players: Math.round(n) }; });
    const allS = await popRows('s', 100000); const allU = await popRows('u', 100000);
    const regions = {}; const districts = {};
    for (const [id, n] of allS.concat(allU)) { const d = placeOf(id); if (!d) continue; regions[d.region] = (regions[d.region] || 0) + n; const dk = d.district + ', ' + d.region; districts[dk] = (districts[dk] || 0) + n; }
    const sortObj = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, players]) => ({ name, players: Math.round(players) }));
    const inviters = await Promise.all((await store.zrange('inv:all', 0, 9)).filter((r) => r[1] > 0).map(async ([id, n]) => {
      const u = await getUser(id); const sc = u && u.school ? placeOf(u.school) : null;
      return { id, name: u ? u.name : 'Player', school: sc ? sc.name : '', invited: Math.round(n), played: Math.round((await store.zscore('invplay', id)) || 0) };
    }));
    const inWeek = await store.zrange('inv:' + per, 0, 0);
    const withSchool = allS.reduce((a, r) => a + r[1], 0) + allU.reduce((a, r) => a + r[1], 0);
    return {
      users, newToday: newByDay[6], newWeek: newByDay.reduce((a, b) => a + b, 0),
      days: days.map((d, k) => ({ day: d, new: newByDay[k], plays: playsByDay[k] })),
      playsToday: playsByDay[6], roundsToday, requests: reqs, pending: (await pendingRequests()).length,
      lang: { uz, ru }, withSchool: Math.round(withSchool), remindOn: await store.zcard('remind'),
      src: srcAll, srcWeek, played, heard, shares, inviters, topInviterWeek: inWeek[0] && inWeek[0][1] > 0 ? Math.round(inWeek[0][1]) : 0,
      schoolsWithPlayers: allS.length, unisWithPlayers: allU.length,
      topSchools: named(allS.slice(0, 10)), topUnis: named(allU.slice(0, 10)),
      regions: sortObj(regions, 14), districts: sortObj(districts, 10),
      schoolsThisWeek: await store.zcard('lb:' + per + ':s:all'), unisThisWeek: await store.zcard('lb:' + per + ':u:all'),
      top: (await top({ period: 'week', kind: 's', scope: 'all', limit: 5 })).rows,
      topU: (await top({ period: 'week', kind: 'u', scope: 'all', limit: 5 })).rows
    };
  }

  return {
    dir, school, describe, loadCustom, getUser, saveUser, ensureUser, join, playState, start, answer, finish, addPoints,
    pushState, challenge, PUSH,
    rankInfo, top, members, groupBoard, fieldTop, setGroup, facultiesOf, customFac, requestFaculty, myRankInSchool, derby, requestSchool, pendingRequests, decide, myRequest, stats, backfillStats, onEvent, weekPlayers, duelOf, settleDuel, schoolBonus, geniusState, geniusStart, geniusAnswer, saveChat, chatInfo, joinChat, chatTop, parseRef, setHeard, countShare,
    STREAK_BONUS, HARD_X, DUEL_BONUS,
    dayOfTs: (ts) => dayOf(ts), hourNow: () => tashkent(now()).getUTCHours(),
    dayOf: () => dayOf(now()), weekOf: () => weekOf(now()), seasonOf: () => seasonOf(now()),
    custom: async () => (await loadCustom()).map((s) => [s.id, s.name, s.d, s.kind, s.own])
  };
}

function cleanName(n) { return String(n || 'Player').replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Player'; }
function httpErr(code, msg) { const e = new Error(msg); e.status = code; return e; }

module.exports = { pushConfig, PUSH_DEFAULT, REPLAY_CAP, STREAK_BONUS, DUEL_BONUS, SOURCES, HEARD, SHARES, SCHOOL_GROUPS, UNI_GROUPS, FIELDS, makeLeague, loadDirectory, dayOf, weekOf, seasonOf, daysLeftInWeek, MIN_ANSWER_MS, RATING_K, QUESTIONS_PER_DAY, TIME_LIMIT_SEC, httpErr, cleanName };
