/* Telegram bot: /start with the Play button, language, daily reminder, invite cards (inline mode),
   owner-only /stats and approval of schools that players asked to add. */
'use strict';
const crypto = require('crypto');

function makeBot({ token, store, league, texts, publicUrl, ownerIds, fetchImpl }) {
  if (!token) return null;
  const f = fetchImpl || fetch;
  const owners = new Set((ownerIds || []).map(String).filter(Boolean));
  const isOwner = (id) => owners.has(String(id));
  const hookSecret = crypto.createHmac('sha256', token).update('sl-webhook').digest('hex').slice(0, 48);
  const bot = { username: null, hookSecret, ready: false };
  const t = (lang, k, v) => texts.t(lang, k, v);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  async function api(method, body) {
    const r = await f(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(method + ': ' + (j.description || r.status));
    return j.result;
  }
  bot.api = api;
  const appUrl = (school) => publicUrl + '/' + (school ? '?s=' + encodeURIComponent(school) : '');
  const playButton = (lang, school) => ({ inline_keyboard: [[{ text: t(lang, 'openApp'), web_app: { url: appUrl(school) } }]] });
  const send = (chat, text, extra) => api('sendMessage', Object.assign({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {}));

  bot.setup = async function () {
    const me = await api('getMe'); bot.username = me.username;
    if (publicUrl) {
      await api('setWebhook', { url: publicUrl + '/tg/hook', secret_token: hookSecret, allowed_updates: ['message', 'callback_query', 'inline_query'] });
      await api('setChatMenuButton', { menu_button: { type: 'web_app', text: '🏆', web_app: { url: appUrl() } } }).catch(() => {});
    }
    for (const lang of ['uz', 'ru']) {
      const c = lang === 'ru'
        ? [{ command: 'start', description: 'Открыть игру' }, { command: 'lang', description: 'Сменить язык' }, { command: 'remind', description: 'Напоминание вкл/выкл' }, { command: 'help', description: 'Как играть' }]
        : [{ command: 'start', description: "O'yinni ochish" }, { command: 'lang', description: "Tilni o'zgartirish" }, { command: 'remind', description: 'Eslatma yoqish/o\'chirish' }, { command: 'help', description: "Qanday o'ynash" }];
      await api('setMyCommands', lang === 'uz' ? { commands: c } : { commands: c, language_code: lang }).catch(() => {});
    }
    await api('setMyDescription', { description: texts.NAME.uz + '\n\n' + t('uz', 'tagline') }).catch(() => {});
    await api('setMyDescription', { description: texts.NAME.ru + '\n\n' + t('ru', 'tagline'), language_code: 'ru' }).catch(() => {});
    bot.ready = true;
    return me;
  };

  bot.handle = async function (upd) {
    if (upd.message) return onMessage(upd.message);
    if (upd.callback_query) return onCallback(upd.callback_query);
    if (upd.inline_query) return onInline(upd.inline_query);
  };

  async function onMessage(m) {
    if (!m.from || m.from.is_bot || !m.chat || m.chat.type !== 'private') return;
    const text = (m.text || '').trim();
    const payload = text.startsWith('/start') ? (text.split(/\s+/)[1] || '') : '';
    const ref = league.parseRef(payload, m.from.id);
    const u = await league.ensureUser(m.from, ref);
    const lang = u.lang;
    if (text.startsWith('/start')) {
      if (ref.school) {
        const s = await league.school(ref.school);
        if (s && !u.school) { u.ref = s.id; await league.saveUser(u); return send(m.chat.id, t(lang, 'startWithSchool', { school: esc(s.name) }), { reply_markup: playButton(lang, s.id) }); }
      }
      await send(m.chat.id, t(lang, 'start', { name: esc(u.name) }), { reply_markup: playButton(lang) });
      // a new player who came with no link: ask once where they heard about the game
      if (u.fresh && u.src === 'self') await send(m.chat.id, t(lang, 'heardAsk'), { reply_markup: heardButtons(lang) });
      return;
    }
    if (text.startsWith('/lang')) return send(m.chat.id, t(lang, 'chooseLang'), { reply_markup: { inline_keyboard: [[{ text: "O'zbekcha", callback_data: 'lang:uz' }, { text: 'Русский', callback_data: 'lang:ru' }]] } });
    if (text.startsWith('/remind')) {
      u.remind = !u.remind; await league.saveUser(u);
      if (u.remind) await store.zadd('remind', 1, u.id); else await store.zrem('remind', u.id);
      return send(m.chat.id, t(lang, u.remind ? 'remindOn' : 'remindOff'));
    }
    if (text.startsWith('/stats') && isOwner(m.from.id)) return send(m.chat.id, statsText(await league.stats()));
    if (text.startsWith('/pending') && isOwner(m.from.id)) {
      const list = await league.pendingRequests();
      if (!list.length) return send(m.chat.id, 'No pending requests.');
      for (const r of list.slice(0, 10)) await notifyOwners(r, m.chat.id);
      return;
    }
    return send(m.chat.id, t(lang, 'help'), { reply_markup: playButton(lang) });
  }

  async function onCallback(cb) {
    const data = cb.data || ''; const chat = cb.message && cb.message.chat && cb.message.chat.id;
    const u = await league.ensureUser(cb.from);
    if (data.startsWith('lang:')) {
      u.lang = data.slice(5) === 'ru' ? 'ru' : 'uz'; await league.saveUser(u);
      await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      if (chat) await send(chat, t(u.lang, 'langSet'), { reply_markup: playButton(u.lang) });
      return;
    }
    if (data.startsWith('heard:')) {
      const ok = await league.setHeard(u.id, data.slice(6));
      await api('answerCallbackQuery', { callback_query_id: cb.id, text: ok ? t(u.lang, 'heardThanks') : undefined }).catch(() => {});
      if (cb.message) await api('editMessageText', { chat_id: chat, message_id: cb.message.message_id, text: t(u.lang, 'heardThanks') }).catch(() => {});
      return;
    }
    const m = /^(ap|rj):(\d+)$/.exec(data);
    if (m) {
      if (!isOwner(cb.from.id)) return api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      const req = await league.decide(m[2], m[1] === 'ap');
      await api('answerCallbackQuery', { callback_query_id: cb.id, text: req ? (m[1] === 'ap' ? 'Approved' : 'Rejected') : 'Already handled' }).catch(() => {});
      if (req && cb.message) await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [[{ text: m[1] === 'ap' ? '✅ Approved' : '❌ Rejected', callback_data: 'noop' }]] } }).catch(() => {});
      if (req) await tellRequester(req);
      return;
    }
    return api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  }

  function heardButtons(lang) {
    const b = (k) => ({ text: t(lang, 'heard_' + k), callback_data: 'heard:' + k });
    return { inline_keyboard: [[b('friend'), b('insta')], [b('tgchan'), b('tiktok')], [b('teacher'), b('other')]] };
  }
  function statsText(s) {
    const n = (x) => Number(x || 0).toLocaleString('en-US');
    const tracked = s.src.invite + s.src.story + s.src.link + s.src.self;
    const p = (x) => (tracked ? Math.round((x / tracked) * 100) : 0) + '%';
    const L = [`📊 <b>Owner stats</b> (${s.days[6].day})`, '',
      `👥 Users: <b>${n(s.users)}</b> (+${n(s.newToday)} today, +${n(s.newWeek)} in 7 days)`,
      `🎮 Played today: ${n(s.playsToday)} · rounds: ${n(s.roundsToday)}`,
      `🏫 Picked a school/university: ${n(s.withSchool)} (${n(s.schoolsWithPlayers)} schools, ${n(s.unisWithPlayers)} universities)`,
      `🌐 Uzbek ${n(s.lang.uz)} · Russian ${n(s.lang.ru)} · reminders on ${n(s.remindOn)}`, '',
      '<b>How they came</b> (7 days in brackets)',
      `🤝 Friend's invite: ${n(s.src.invite)} ${p(s.src.invite)} (${n(s.srcWeek.invite)})`,
      `📸 Friend's story: ${n(s.src.story)} ${p(s.src.story)} (${n(s.srcWeek.story)})`,
      `🔗 Shared team link: ${n(s.src.link)} ${p(s.src.link)} (${n(s.srcWeek.link)})`,
      `🔎 Found it themselves: ${n(s.src.self)} ${p(s.src.self)} (${n(s.srcWeek.self)})`];
    if (s.src.before) L.push(`⏳ Joined before tracking: ${n(s.src.before)}`);
    const heard = Object.entries(s.heard).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    if (heard.length) L.push('', '<b>Found it themselves, heard from</b>', heard.map(([k, v]) => `${t('uz', 'heard_' + k).replace(/^\S+\s/, '')} ${n(v)}`).join(' · '));
    L.push('', `<b>Shares in 7 days</b>: invites ${n(s.shares.inv.week)} · TG stories ${n(s.shares.tg.week)} · IG stories ${n(s.shares.ig.week)} · pictures ${n(s.shares.card.week)}`);
    if (s.inviters.length) L.push('', '<b>Best inviters</b>', ...s.inviters.slice(0, 5).map((r, i) => `${i + 1}. ${esc(r.name)} (${esc(r.school || '—')}): ${n(r.invited)} joined, ${n(r.played)} played`));
    if (s.topSchools.length) L.push('', '<b>Schools with most players</b>', ...s.topSchools.slice(0, 5).map((r, i) => `${i + 1}. ${esc(r.name)} (${esc(r.district)}): ${n(r.players)}`));
    if (s.topUnis.length) L.push('', '<b>Universities with most players</b>', ...s.topUnis.slice(0, 5).map((r, i) => `${i + 1}. ${esc(r.name)}: ${n(r.players)}`));
    if (s.regions.length) L.push('', '<b>Regions</b>', s.regions.slice(0, 6).map((r) => `${esc(r.name)} ${n(r.players)}`).join(' · '));
    const d = s.days.map((x) => `${x.day.slice(8)}: +${x.new}/${x.plays}`).join('  ');
    L.push('', `<b>Last 7 days</b> (new/played)`, d, '', `📝 Requests: ${n(s.requests)} (waiting ${n(s.pending)})`, 'Full page: /admin?key=… on your Render address');
    return L.join('\n');
  }

  async function onInline(iq) {
    const u = await league.getUser(iq.from.id);
    const results = [];
    if (u && u.school) {
      const s = await league.school(u.school);
      const info = await league.rankInfo(u.school, 'week');
      const lang = u.lang;
      const best = info && info.district && info.district.rank ? { rank: info.district.rank, area: s.district } : null;
      const place = best ? t(lang, 'inlinePlace', { rank: best.rank, area: esc(best.area) }) : t(lang, 'inlineNoRank');
      const link = `https://t.me/${bot.username}?start=s_${s.id}_i${u.id}`;
      results.push({
        type: 'article', id: 'inv-' + s.id, title: t(lang, 'inlineTitle', { school: s.name }), description: t(lang, 'inlineDesc'),
        input_message_content: { message_text: t(lang, 'inlineText', { school: esc(s.name), place }), parse_mode: 'HTML', disable_web_page_preview: true },
        reply_markup: { inline_keyboard: [[{ text: t(lang, 'inlineJoin'), url: link }]] }
      });
    } else {
      const lang = (u && u.lang) || 'uz';
      results.push({
        type: 'article', id: 'inv-app', title: texts.NAME[lang], description: t(lang, 'tagline'),
        input_message_content: { message_text: '🏆 <b>' + esc(texts.NAME[lang]) + '</b>\n\n' + esc(t(lang, 'tagline')), parse_mode: 'HTML' },
        reply_markup: { inline_keyboard: [[{ text: t(lang, 'openApp'), url: `https://t.me/${bot.username}?start=app` + (u ? '_i' + u.id : '') }]] }
      });
    }
    if (u) await league.countShare('inv').catch(() => {});
    await api('answerInlineQuery', { inline_query_id: iq.id, results, cache_time: 60, is_personal: true }).catch((e) => console.warn(e.message));
  }

  async function notifyOwners(req, onlyChat) {
    const d = league.dir.districts[req.d] || [0, ''];
    const u = await league.getUser(req.uid);
    const uni = req.type === 'fac' ? await league.school(req.uni) : null;
    const text = req.type === 'fac'
      ? `🆕 Faculty request\n\n<b>${esc(req.name)}</b>\nUniversity: ${esc(uni ? uni.name : req.uni)}\nField: ${esc(req.field)}\nFrom: ${esc((u && u.name) || '')} (id ${req.uid})`
      : t('uz', 'newSchoolOwner', { name: esc(req.name), kind: req.kind === 'u' ? 'Universitet' : 'Maktab', region: esc(league.dir.regions[d[0]]), district: esc(d[1]), who: esc((u && u.name) || '') + ' (id ' + req.uid + ')' });
    const markup = { inline_keyboard: [[{ text: t('uz', 'approve'), callback_data: 'ap:' + req.id }, { text: t('uz', 'reject'), callback_data: 'rj:' + req.id }]] };
    const targets = onlyChat ? [onlyChat] : [...owners];
    for (const id of targets) await send(id, text, { reply_markup: markup }).catch((e) => console.warn('owner notify:', e.message));
  }
  bot.notifyOwners = notifyOwners;

  async function tellRequester(req) {
    const u = await league.getUser(req.uid); if (!u) return;
    await send(u.id, t(u.lang, req.status === 'approved' ? (req.type === 'fac' ? 'facApproved' : 'approved') : (req.type === 'fac' ? 'facRejected' : 'rejected'), { name: esc(req.name) }), req.status === 'approved' ? { reply_markup: playButton(u.lang) } : {}).catch(() => {});
  }
  bot.tellRequester = tellRequester;

  // daily reminder for players who haven't played today (called by /cron)
  bot.remindAll = async function () {
    const ids = (await store.zrange('remind', 0, 100000)).map((r) => r[0]);
    const today = league.dayOf(); let sent = 0;
    for (let i = 0; i < ids.length; i += 50) {
      const users = await store.getMany(ids.slice(i, i + 50).map((id) => 'u:' + id));
      for (const u of users) {
        if (!u || !u.remind || !u.school || u.lastDay === today) continue;
        const s = await league.school(u.school);
        try { await send(u.id, t(u.lang, 'remindText', { school: esc(s ? s.name : '') }), { reply_markup: playButton(u.lang) }); sent++; }
        catch (e) { if (/blocked|deactivated|not found/i.test(e.message)) { u.remind = false; await league.saveUser(u); await store.zrem('remind', u.id); } }
        await new Promise((r) => setTimeout(r, 40)); // stay under Telegram's limit (~25 messages a second)
      }
    }
    return sent;
  };

  return bot;
}

// checks the data Telegram gives a Mini App (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
function checkInitData(initData, token, maxAgeSec) {
  if (!initData || !token) return null;
  const params = new URLSearchParams(initData); const hash = params.get('hash'); if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => k + '=' + v).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const auth = Number(params.get('auth_date')) || 0;
  if (maxAgeSec && Date.now() / 1000 - auth > maxAgeSec) return null;
  let user = null; try { user = JSON.parse(params.get('user') || 'null'); } catch (e) { return null; }
  if (!user || !user.id) return null;
  return { user, startParam: params.get('start_param') || '' };
}

module.exports = { makeBot, checkInitData };
