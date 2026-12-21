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
const { makeLeague, loadDirectory, httpErr } = require('./league');
const { makeBot, checkInitData } = require('./bot');
const textsLib = require('./texts');

function createApp(env, opts) {
  opts = opts || {};
  const store = opts.store || makeStore(env);
  const dir = loadDirectory(opts.directoryFile);
  const league = makeLeague({ store, dir, now: opts.now });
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
    const u = await league.ensureUser(from);
    return { u, startParam };
  }

  async function me(u) {
    const s = u.school ? await league.school(u.school) : null;
    const out = { user: { id: u.id, name: u.name, lang: u.lang, streak: u.lastDay && (u.lastDay === league.dayOf() || isYesterday(u.lastDay, league.dayOf())) ? u.streak : 0, changes: u.changes || 0, remind: !!u.remind, group: u.group || null, course: u.course || null }, school: s, day: league.dayOf(), bot: bot && bot.username, appName: texts.NAME };
    if (!s && u.ref) out.suggested = await league.school(u.ref);
    out.request = await league.myRequest(u.id);
    if (s) {
      out.play = await league.playState(u.id);
      out.week = await league.rankInfo(s.id, 'week');
      out.me = await league.myRankInSchool(u.id, s.id, 'season');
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
        return send(res, 200, { url: publicUrl + '/card/' + putCard(buf, isPng ? 'png' : 'jpg') + (isPng ? '.png' : '.jpg') });
      }
    }
    throw httpErr(404, 'not found');
  }

  async function admin(req, res, url) {
    const key = url.searchParams.get('key') || req.headers['x-admin-key'];
    if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) return send(res, 403, 'Set ADMIN_KEY on Render and open /admin?key=YOUR_KEY');
    if (req.method === 'POST') {
      const b = await json(req); const r = await league.decide(String(b.id), !!b.ok);
      if (r && bot) await bot.tellRequester(r).catch(() => {});
      return send(res, 200, { ok: !!r });
    }
    const [st, pend] = [await league.stats(), await league.pendingRequests()];
    const rows = await Promise.all(pend.map(async (r) => { if (r.type === 'fac') { const un = await league.school(r.uni); return `<tr><td>${escHtml(r.name)}</td><td>Faculty (${escHtml(r.field)})</td><td>${escHtml(un ? un.name : r.uni)}</td><td><button onclick="act('${r.id}',1)">✅</button> <button onclick="act('${r.id}',0)">❌</button></td></tr>`; } const d = dir.districts[r.d] || [0, '']; return `<tr><td>${escHtml(r.name)}</td><td>${r.kind === 'u' ? 'Universitet' : 'Maktab'}</td><td>${escHtml(dir.regions[d[0]])}, ${escHtml(d[1])}</td><td><button onclick="act('${r.id}',1)">✅</button> <button onclick="act('${r.id}',0)">❌</button></td></tr>`; })).then((x) => x.join('')) || '<tr><td colspan="4">No pending requests</td></tr>';
    const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin</title>
<style>body{font:15px system-ui;margin:20px;max-width:900px}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left}table{border-collapse:collapse;width:100%}button{font-size:18px}</style>
<h2>${escHtml(texts.NAME.uz)} — admin</h2>
<p>Users: <b>${st.users}</b> · Played today: <b>${st.playsToday}</b> · Schools this week: <b>${st.schoolsThisWeek}</b> · Universities this week: <b>${st.unisThisWeek}</b></p>
<h3>Requests to add a school or university</h3><table><tr><th>Name</th><th>Type</th><th>Place</th><th></th></tr>${rows}</table>
<script>async function act(id,ok){await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,ok:!!ok})});location.reload()}</script>`;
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
        if (url.searchParams.get('job') === 'remind' && bot) { bot.remindAll().then((n) => console.log('[cron] reminders sent:', n)).catch((e) => console.warn('[cron]', e.message)); return send(res, 200, { started: true }); }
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

function isYesterday(a, b) { const d = new Date(b + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) === a; }
function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

if (require.main === module) {
  const app = createApp(process.env);
  const port = Number(process.env.PORT) || 3000;
  http.createServer(app.handle).listen(port, () => {
    console.log(`School League on port ${port} (data: ${app.store.kind}${app.publicUrl ? ', address ' + app.publicUrl : ''})`);
    if (!process.env.TELEGRAM_BOT_TOKEN) console.log('TELEGRAM_BOT_TOKEN is not set: the bot is off.');
    if (app.bot) app.bot.setup().then((me) => console.log('Bot ready: @' + me.username)).catch((e) => console.error('Bot setup failed:', e.message));
  });
  const stop = () => { try { app.store.flush(); } catch (e) { /* ignore */ } process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

module.exports = { createApp };
