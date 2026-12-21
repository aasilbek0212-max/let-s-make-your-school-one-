/* School League server: the Telegram Mini App, its API, the bot webhook and a small owner page.
   Environment (Render → Environment):
     TELEGRAM_BOT_TOKEN          from @BotFather (required)
     OWNER_ID                    your Telegram user id (several: separate with commas); unlocks /stats and approvals
     UPSTASH_REDIS_REST_URL      \ database (free Upstash). Without them data is lost when Render restarts.
     UPSTASH_REDIS_REST_TOKEN    /
     ADMIN_KEY                   any long password, for /admin and /cron
     APP_NAME_UZ, APP_NAME_RU    optional: change the game's name without editing code
   Render fills in RENDER_EXTERNAL_URL by itself. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { makeStore } = require('./store');
const { makeLeague, loadDirectory, httpErr, pushConfig } = require('./league');
const { makeBot, checkInitData } = require('./bot');
const textsLib = require('./texts');

function createApp(env, opts) {
  opts = opts || {};
  const store = opts.store || makeStore(env);
  const dir = loadDirectory(opts.directoryFile);
  const league = makeLeague({ store, dir, now: opts.now, push: pushConfig(env) });
  const texts = textsLib.make({ uz: env.APP_NAME_UZ || undefined, ru: env.APP_NAME_RU || undefined });
  const publicUrl = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  const token = env.TELEGRAM_BOT_TOKEN || '';
  const owners = String(env.OWNER_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  const bot = makeBot({ token, store, league, texts, publicUrl, ownerIds: owners, fetchImpl: opts.fetch });
  const devAuth = env.DEV_LOGIN === '1' && !token; // local testing only: no bot token, X-Dev-User header

  // ---------- static files (kept in memory, gzipped) ----------
  const files = {};
  function asset(name, type, transform) {
    let body = fs.readFileSync(path.join(__dirname, name));
    if (transform) body = Buffer.from(transform(body.toString('utf8')));
    files['/' + name] = { type, body, gz: zlib.gzipSync(body), etag: '"' + crypto.createHash('sha1').update(body).digest('hex').slice(0, 16) + '"' };
  }
  asset('index.html', 'text/html; charset=utf-8', (s) => s.replace('__APP_NAME_UZ__', escHtml(texts.NAME.uz)).replace('__APP_NAME_RU__', escHtml(texts.NAME.ru)));
  asset('texts.js', 'application/javascript; charset=utf-8', (s) => s.replace(/const NAME = \{[^}]*\};/, () => 'const NAME = ' + JSON.stringify(texts.NAME) + ';'));
  asset('schools.json', 'application/json; charset=utf-8');
  asset('faculties.json', 'application/json; charset=utf-8');
  asset('icon.svg', 'image/svg+xml');
  files['/'] = files['/index.html'];

  // share cards the app makes (kept 30 minutes in memory, so Telegram can download or post them)
  const cards = new Map();
  function putCard(buf, ext) {
    for (const [k, v] of cards) if (v.at < Date.now() - 30 * 60000) cards.delete(k);
    while (cards.size > 200) cards.delete(cards.keys().next().value);
    const id = crypto.randomBytes(9).toString('base64url'); cards.set(id, { buf, ext, at: Date.now() }); return id;
  }

  function send(res, code, body, headers) {
    const isBuf = Buffer.isBuffer(body);
    const data = isBuf ? body : typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(code, Object.assign({ 'Content-Type': isBuf || typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, headers || {}));
    res.end(data);
  }
  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > (limit || 64 * 1024)) { reject(httpErr(413, 'too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  async function json(req, limit) { const b = await readBody(req, limit); if (!b.length) return {}; try { return JSON.parse(b.toString('utf8')); } catch (e) { throw httpErr(400, 'bad json'); } }

  async function player(req) {
    let from = null, startParam = '';
    if (devAuth && req.headers['x-dev-user']) { from = { id: String(req.headers['x-dev-user']).replace(/\D/g, '').slice(0, 15) || '1', first_name: req.headers['x-dev-name'] || 'Tester', language_code: req.headers['x-dev-lang'] || 'uz' }; }
    else { const d = checkInitData(req.headers['x-init-data'], token, 7 * 86400); if (d) { from = d.user; startParam = d.startParam; } }
    if (!from) throw httpErr(401, 'open the game from Telegram');
    const u = await league.ensureUser(from, league.parseRef(startParam, from.id));
    return { u, startParam };
  }

  async function me(u) {
    const s = u.school ? await league.school(u.school) : null;
    const out = { user: { id: u.id, name: u.name, lang: u.lang, streak: u.lastDay && (u.lastDay === league.dayOf() || isYesterday(u.lastDay, league.dayOf())) ? u.streak : 0, changes: u.changes || 0, remind: !!u.remind, group: u.group || null, course: u.course || null }, school: s, day: league.dayOf(), bot: bot && bot.username, appName: texts.NAME };
    if (!s && u.ref) out.suggested = await league.school(u.ref);
    out.request = await league.myRequest(u.id);
    out.push = await league.pushState(u).catch(() => null);
    if (s) {
      out.play = await league.playState(u.id);
      out.week = await league.rankInfo(s.id, 'week');
      out.me = await league.myRankInSchool(u.id, s.id, 'season');
      out.duel = await league.duelOf(s.id).catch(() => null);
      out.genius = await league.geniusState(u.id).catch(() => null);
      out.streakBonus = league.STREAK_BONUS; out.hardX = league.HARD_X;
    }
    return out;
  }

  async function api(req, res, p) {
    if (p === '/api/custom' && req.method === 'GET') return send(res, 200, { list: await league.custom(), fac: await league.customFac() }, { 'Cache-Control': 'public, max-age=60' });
    if (req.method !== 'POST') throw httpErr(405, 'POST only');
    const { u } = await player(req);
    const body = p === '/api/card' ? null : await json(req);
    switch (p) {
      case '/api/me': return send(res, 200, await me(u));
      case '/api/lang': u.lang = body.lang === 'ru' ? 'ru' : 'uz'; await league.saveUser(u); return send(res, 200, { ok: true });
      case '/api/join': await league.join(u.id, String(body.school || '')); return send(res, 200, await me(await league.getUser(u.id)));
      case '/api/request': {
        const r = body.type === 'fac' ? await league.requestFaculty(u.id, body) : await league.requestSchool(u.id, body);
        if (bot) bot.notifyOwners(r).catch(() => {});
        return send(res, 200, { ok: true, request: r });
      }
      case '/api/group': await league.setGroup(u.id, String(body.group || ''), body.course); return send(res, 200, await me(await league.getUser(u.id)));
      case '/api/fieldrank': return send(res, 200, await league.fieldTop(body.period, String(body.field || ''), 50));
      case '/api/play/start': return send(res, 200, await league.start(u.id, !!body.again));
      case '/api/play/answer': return send(res, 200, await league.answer(u.id, body.i, body.c));
      case '/api/genius/start': return send(res, 200, await league.geniusStart(u.id));
      case '/api/genius/answer': return send(res, 200, await league.geniusAnswer(u.id, body.i, body.c));
      case '/api/rank': return send(res, 200, await league.top({ period: body.period, kind: body.kind, scope: body.scope, idx: body.idx, limit: 50 }));
      case '/api/team': {
        if (!u.school) throw httpErr(400, 'no school');
        return send(res, 200, { members: await league.members(u.school, 'week', 30), groups: await league.groupBoard(u.school, 'week'), derby: await league.derby(u.school), week: await league.rankInfo(u.school, 'week'), season: await league.rankInfo(u.school, 'season') });
      }
      case '/api/card': {
        const b = await readBody(req, 1.5 * 1024 * 1024);
        const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(b.toString('utf8'));
        if (!m) throw httpErr(400, 'png or jpeg only');
        const buf = Buffer.from(m[2], 'base64'); const isPng = buf.slice(0, 8).toString('hex') === '89504e470d0a1a0a', isJpg = buf.slice(0, 3).toString('hex') === 'ffd8ff';
        if (!isPng && !isJpg) throw httpErr(400, 'png or jpeg only');
        const kind = new URL(req.url, 'http://x').searchParams.get('k');
        await league.countShare(kind === 'tg' || kind === 'ig' ? kind : 'card').catch(() => {});
        return send(res, 200, { url: publicUrl + '/card/' + putCard(buf, isPng ? 'png' : 'jpg') + (isPng ? '.png' : '.jpg') });
      }
    }
    throw httpErr(404, 'not found');
  }

  async function admin(req, res, url) {
    const key = url.searchParams.get('key') || req.headers['x-admin-key'];
    if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) return send(res, 403, 'Set ADMIN_KEY on Render and open /admin?key=YOUR_KEY');
    if (req.method === 'POST') {
      const b = await json(req);
      if (b.action === 'announce') {
        if (!bot) return send(res, 400, { error: 'bot is off' });
        const msg = { uz: String(b.uz || '').trim().slice(0, 3500), ru: String(b.ru || '').trim().slice(0, 3500) };
        if (!msg.uz) return send(res, 400, { error: 'empty' });
        if (b.test) { for (const id of owners) await bot.send(id, escHtml(msg.uz) + (msg.ru ? '\n\n' + escHtml(msg.ru) : '')).catch(() => {}); return send(res, 200, { ok: true, test: true }); }
        bot.broadcast(msg).then((r) => console.log('[announce]', JSON.stringify(r))).catch((e) => console.warn('[announce]', e.message));
        return send(res, 200, { ok: true, started: true });
      }
      const r = await league.decide(String(b.id), !!b.ok);
      if (r && bot) await bot.tellRequester(r).catch(() => {});
      return send(res, 200, { ok: !!r });
    }
    const [st, pend] = [await league.stats(), await league.pendingRequests()];
    const la = await store.get('ann:last'); const lr = await store.get('remind:last');
    const lastAnn = la ? `${new Date(la.at).toISOString().slice(0, 16).replace('T', ' ')} UTC, sent to ${la.sent}` : 'none yet';
    const lastRem = lr ? `${lr.day}, to ${lr.sent} players` : 'not yet';
    const rows = await Promise.all(pend.map(async (r) => { if (r.type === 'fac') { const un = await league.school(r.uni); return `<tr><td>${escHtml(r.name)}</td><td>Faculty (${escHtml(r.field)})</td><td>${escHtml(un ? un.name : r.uni)}</td><td><button onclick="act('${r.id}',1)">✅</button> <button onclick="act('${r.id}',0)">❌</button></td></tr>`; } const d = dir.districts[r.d] || [0, '']; return `<tr><td>${escHtml(r.name)}</td><td>${r.kind === 'u' ? 'University' : 'School'}</td><td>${escHtml(dir.regions[d[0]])}, ${escHtml(d[1])}</td><td><button onclick="act('${r.id}',1)">✅</button> <button onclick="act('${r.id}',0)">❌</button></td></tr>`; })).then((x) => x.join('')) || '<tr><td colspan="4">No pending requests</td></tr>';
    const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin</title>
<style>body{font:15px system-ui;margin:16px;max-width:980px;color:#111}h2{margin:.2em 0}h3{margin:1.4em 0 .4em}td,th{border-bottom:1px solid #e5e5e5;padding:7px 8px;text-align:left}th{color:#666;font-weight:600}table{border-collapse:collapse;width:100%}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}button{font-size:18px}
.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}.kpi{background:#f4f5fb;border-radius:12px;padding:12px}.kpi b{display:block;font-size:26px}.kpi span{color:#555;font-size:13px}
.bar{background:#e8eaf6;border-radius:6px;height:10px;min-width:2px}.bar i{display:block;height:10px;border-radius:6px;background:#3949ab}.two{display:grid;grid-template-columns:1fr 1fr;gap:18px}@media(max-width:700px){.two{grid-template-columns:1fr}}.muted{color:#666;font-size:13px}</style>
<h2>${escHtml(texts.NAME.uz)} — owner stats</h2><p class="muted">Tashkent time, ${escHtml(league.dayOf())}. Reload the page for fresh numbers.</p>
${challengeHtml(await league.challenge())}
${adminStats(st)}
<h3>Announce an update to all players</h3>
<p class="muted">Goes to ${bot ? await bot.audience() : 0} players (everyone who hasn't turned reminders off), with a Play button. Last one: ${escHtml(lastAnn)}. Reminders last sent: ${escHtml(lastRem)}.</p>
<textarea id="au" rows="4" style="width:100%;font:inherit;padding:10px;border-radius:10px;border:1px solid #ccc" placeholder="Uzbek text (everyone gets this if the Russian box is empty)"></textarea>
<textarea id="ar" rows="3" style="width:100%;font:inherit;padding:10px;border-radius:10px;border:1px solid #ccc;margin-top:6px" placeholder="Russian text (optional)"></textarea>
<p><button onclick="ann(1)" style="font-size:15px;padding:8px 12px">Send a test to me</button> <button onclick="ann(0)" style="font-size:15px;padding:8px 12px;background:#3949ab;color:#fff;border:0;border-radius:8px">📣 Send to all players</button> <span id="as" class="muted"></span></p>
<h3>Requests to add a school, university or faculty</h3><table><tr><th>Name</th><th>Type</th><th>Place</th><th></th></tr>${rows}</table>
<script>async function ann(test){const uz=document.getElementById('au').value.trim(),ru=document.getElementById('ar').value.trim();if(!uz){alert('Write the Uzbek text first');return}
if(!test&&!confirm('Send this to all players now? It cannot be taken back.'))return;
const r=await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'announce',uz,ru,test:!!test})});
document.getElementById('as').textContent=r.ok?(test?'Test sent to you in Telegram.':'Sending started. It takes a few minutes; you\'ll see the count here after a reload.'):'Something went wrong.'}
async function act(id,ok){await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,ok:!!ok})});location.reload()}</script>`;
    return send(res, 200, page, { 'Content-Type': 'text/html; charset=utf-8' });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'); const p = url.pathname;
    try {
      if (p === '/health') return send(res, 200, { ok: true, store: store.kind, bot: !!(bot && bot.ready) });
      if (p.startsWith('/api/')) return await api(req, res, p);
      if (p === '/tg/hook' && req.method === 'POST') {
        if (!bot || req.headers['x-telegram-bot-api-secret-token'] !== bot.hookSecret) return send(res, 403, 'no');
        const upd = await json(req, 256 * 1024);
        send(res, 200, 'ok'); // answer Telegram at once, then work
        bot.handle(upd).catch((e) => console.warn('[bot]', e.message));
        return;
      }
      if (p === '/cron') {
        if (!env.ADMIN_KEY || url.searchParams.get('key') !== env.ADMIN_KEY) return send(res, 403, 'no');
        if (url.searchParams.get('job') === 'remind' && bot) {
          // once a day; the server also does this by itself between 18:00 and 22:00 Tashkent time when it's awake
          const go = url.searchParams.get('force') === '1' ? true : await store.add('remrun:' + league.dayOf(), 1, 2 * 86400);
          if (!go) return send(res, 200, { started: false, reason: 'already sent today' });
          bot.remindAll().then((n) => console.log('[cron] reminders sent:', n)).catch((e) => console.warn('[cron]', e.message));
          return send(res, 200, { started: true });
        }
        return send(res, 200, { ok: true });
      }
      if (p === '/admin') return await admin(req, res, url);
      const cm = /^\/card\/([\w-]+)\.(png|jpg)$/.exec(p);
      if (cm) { const c = cards.get(cm[1]); return c ? send(res, 200, c.buf, { 'Content-Type': c.ext === 'jpg' ? 'image/jpeg' : 'image/png', 'Cache-Control': 'public, max-age=1800' }) : send(res, 404, 'gone'); }
      const f = files[p];
      if (f && req.method === 'GET') {
        if (req.headers['if-none-match'] === f.etag) return send(res, 304, '');
        const gz = /gzip/.test(req.headers['accept-encoding'] || '');
        const cache = p === '/' || p === '/index.html' ? 'no-cache' : 'public, max-age=3600';
        return send(res, 200, gz ? f.gz : f.body, Object.assign({ 'Content-Type': f.type, ETag: f.etag, 'Cache-Control': cache, Vary: 'Accept-Encoding' }, gz ? { 'Content-Encoding': 'gzip' } : {}));
      }
      return send(res, 404, 'Not found');
    } catch (e) {
      const code = e.status || 500; if (code === 500) console.error(e);
      if (!res.headersSent) send(res, code, { error: e.message });
    }
  }

  return { handle, store, league, bot, texts, publicUrl };
}

// ---------- owner stats page ----------
const SRC_LABEL = { invite: "A friend's invite", story: "A friend's story", link: 'A shared team link', group: 'A Telegram group', self: 'Found it themselves', before: 'Joined before tracking started' };
const HEARD_LABEL = { friend: 'A friend told them', insta: 'Instagram', tgchan: 'Telegram channel or group', tiktok: 'TikTok', teacher: 'Teacher or school', other: 'Other' };
const SHARE_LABEL = { inv: 'Invite cards sent', tg: 'Telegram stories', ig: 'Instagram stories', card: 'Result pictures saved' };
function pct(n, total) { return total ? Math.round((n / total) * 100) + '%' : '0%'; }
function bar(n, max) { return `<div class="bar"><i style="width:${max ? Math.max(2, Math.round((n / max) * 100)) : 0}%"></i></div>`; }
// the 100-new-players challenge (Dec 21-23): who joined since it started, and how many really played
function challengeHtml(c) {
  const pctDone = Math.min(100, Math.round((c.joined / c.goal) * 100));
  const tk = (ts) => new Date(ts + 5 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  const src = Object.entries(c.src).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${escHtml(SRC_LABEL[k] || k)}: ${n}`).join(' · ') || 'nobody yet';
  const days = Object.entries(c.byDay).sort().map(([d, n]) => `${d}: ${n}`).join(' · ');
  return `<h3>🎯 100 new players challenge</h3><div class="kpis"><div class="kpi"><b>${c.joined} / ${c.goal}</b><span>new players since ${tk(c.start)} Tashkent</span></div><div class="kpi"><b>${c.played}</b><span>of them played a round</span></div><div class="kpi"><b>${c.withSchool}</b><span>picked a school or university</span></div></div>
<div class="bar" style="margin-top:10px;height:14px"><i style="width:${pctDone}%;height:14px"></i></div><p class="muted">How they came: ${src}${days ? '<br>By day: ' + days : ''}<br>Ends ${tk(c.end)} Tashkent time.</p>`;
}
function adminStats(st) {
  const e = escHtml; const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const tracked = Object.values(st.src).reduce((a, b) => a + b, 0);
  const viaFriends = st.src.invite + st.src.story + st.src.link + st.src.group;
  const kpi = (n, label) => `<div class="kpi"><b>${n}</b><span>${label}</span></div>`;
  const maxSrc = Math.max(1, ...Object.values(st.src));
  const srcRows = Object.keys(SRC_LABEL).map((k) => `<tr><td>${SRC_LABEL[k]}</td><td class="n">${fmt(st.src[k])}</td><td class="n">${pct(st.src[k], tracked)}</td><td class="n">${k === 'before' ? '' : fmt(st.srcWeek[k])}</td><td class="n">${fmt(st.played[k])}</td><td style="width:22%">${bar(st.src[k], maxSrc)}</td></tr>`).join('');
  const heardTotal = Object.values(st.heard).reduce((a, b) => a + b, 0);
  const heardRows = heardTotal ? Object.keys(HEARD_LABEL).map((k) => `<tr><td>${HEARD_LABEL[k]}</td><td class="n">${fmt(st.heard[k])}</td><td class="n">${pct(st.heard[k], heardTotal)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">No answers yet</td></tr>';
  const maxDay = Math.max(1, ...st.days.map((d) => Math.max(d.new, d.plays)));
  const dayRows = st.days.map((d) => `<tr><td>${e(d.day.slice(5))}</td><td class="n">${fmt(d.new)}</td><td style="width:30%">${bar(d.new, maxDay)}</td><td class="n">${fmt(d.plays)}</td><td style="width:30%">${bar(d.plays, maxDay)}</td></tr>`).join('');
  const place = (r) => `<td>${e(r.name)}<div class="muted">${e(r.district)}${r.region ? ', ' + e(r.region) : ''}</div></td>`;
  const popTable = (list) => list.length ? list.map((r, i) => `<tr><td>${i + 1}</td>${place(r)}<td class="n">${fmt(r.players)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">Nobody yet</td></tr>';
  const nameRows = (list) => list.length ? list.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.name)}</td><td class="n">${fmt(r.players)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">Nobody yet</td></tr>';
  const invRows = st.inviters.length ? st.inviters.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.name)}<div class="muted">${e(r.school)}</div></td><td class="n">${fmt(r.invited)}</td><td class="n">${fmt(r.played)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">No invites yet</td></tr>';
  const shareRows = Object.keys(SHARE_LABEL).map((k) => `<tr><td>${SHARE_LABEL[k]}</td><td class="n">${fmt(st.shares[k].today)}</td><td class="n">${fmt(st.shares[k].week)}</td></tr>`).join('');
  const rateRows = (list) => list.length ? list.map((r) => `<tr><td>${r.rank}</td>${place(r)}<td class="n">${r.rating}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">No games this week yet</td></tr>';
  return `<div class="kpis">${kpi(fmt(st.users), 'Users')}${kpi(fmt(st.newToday), 'New today')}${kpi(fmt(st.newWeek), 'New in the last 7 days')}${kpi(fmt(st.playsToday), 'Played today')}${kpi(fmt(st.roundsToday), 'Rounds today')}${kpi(pct(viaFriends, tracked - st.src.before), 'Came through friends (tracked users)')}${kpi(fmt(st.withSchool), 'Picked a school or university')}${kpi(fmt(st.schoolsWithPlayers) + ' / ' + fmt(st.unisWithPlayers), 'Schools / universities with players')}${kpi(fmt(st.remindOn), 'Daily reminder on')}${kpi(fmt(st.lang.uz) + ' / ' + fmt(st.lang.ru), 'Uzbek / Russian')}</div>
<h3>How people found the game</h3><table><tr><th>Came from</th><th class="n">All time</th><th class="n">Share</th><th class="n">Last 7 days</th><th class="n">Played at least once</th><th></th></tr>${srcRows}</table>
<p class="muted">A friend's invite or story link carries the friend's name. A shared team link is an older link, or a team link someone forwarded. "Found it themselves" opened the bot with no link, for example by searching.</p>
<div class="two"><div><h3>"Where did you hear about us?"</h3><p class="muted">Asked once to players who found it themselves.</p><table><tr><th>Answer</th><th class="n">Players</th><th class="n">Share</th></tr>${heardRows}</table></div>
<div><h3>Shares</h3><table><tr><th></th><th class="n">Today</th><th class="n">Last 7 days</th></tr>${shareRows}</table></div></div>
<h3>Last 7 days</h3><table><tr><th>Day</th><th class="n">New users</th><th></th><th class="n">Played</th><th></th></tr>${dayRows}</table>
<h3>Best inviters</h3><table><tr><th>#</th><th>Player</th><th class="n">Brought in</th><th class="n">Of them played</th></tr>${invRows}</table>
<div class="two"><div><h3>Schools with the most players</h3><table><tr><th>#</th><th>School</th><th class="n">Players</th></tr>${popTable(st.topSchools)}</table></div>
<div><h3>Universities with the most players</h3><table><tr><th>#</th><th>University</th><th class="n">Players</th></tr>${popTable(st.topUnis)}</table></div></div>
<div class="two"><div><h3>Regions</h3><table><tr><th>#</th><th>Region</th><th class="n">Players</th></tr>${nameRows(st.regions)}</table></div>
<div><h3>Top districts</h3><table><tr><th>#</th><th>District</th><th class="n">Players</th></tr>${nameRows(st.districts)}</table></div></div>
<div class="two"><div><h3>Top schools this week (rating)</h3><table><tr><th>#</th><th>School</th><th class="n">Rating</th></tr>${rateRows(st.top)}</table></div>
<div><h3>Top universities this week (rating)</h3><table><tr><th>#</th><th>University</th><th class="n">Rating</th></tr>${rateRows(st.topU)}</table></div></div>
<p class="muted">School and university requests: ${fmt(st.requests)} in total, ${fmt(st.pending)} waiting.</p>`;
}

function isYesterday(a, b) { const d = new Date(b + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) === a; }
function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

if (require.main === module) {
  const app = createApp(process.env);
  const port = Number(process.env.PORT) || 3000;
  http.createServer(app.handle).listen(port, () => {
    console.log(`School League on port ${port} (data: ${app.store.kind}${app.publicUrl ? ', address ' + app.publicUrl : ''})`);
    if (!process.env.TELEGRAM_BOT_TOKEN) console.log('TELEGRAM_BOT_TOKEN is not set: the bot is off.');
    app.league.backfillStats().then((n) => { if (n !== false) console.log('[stats] counted earlier players:', n); }).catch((e) => console.warn('[stats] backfill', e.message));
    if (app.bot) {
      const tickRemind = () => app.bot.remindIfDue().then((n) => { if (n != null) console.log('[remind] sent:', n); }).catch((e) => console.warn('[remind]', e.message));
      setTimeout(tickRemind, 60 * 1000); setInterval(tickRemind, 10 * 60 * 1000);
    }
    if (app.bot) app.bot.setup().then((me) => console.log('Bot ready: @' + me.username)).catch((e) => console.error('Bot setup failed:', e.message));
  });
  const stop = () => { try { app.store.flush(); } catch (e) { /* ignore */ } process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

module.exports = { createApp };
