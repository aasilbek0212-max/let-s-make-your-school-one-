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
    const me = await api('getMe'); bot.username = me.username; bot.id = me.id;
    if (publicUrl) {
      await api('setWebhook', { url: publicUrl + '/tg/hook', secret_token: hookSecret, allowed_updates: ['message', 'callback_query', 'inline_query', 'my_chat_member'] });
      await api('setChatMenuButton', { menu_button: { type: 'web_app', text: '🏆', web_app: { url: appUrl() } } }).catch(() => {});
    }
    for (const lang of ['uz', 'ru']) {
      const c = lang === 'ru'
        ? [{ command: 'start', description: 'Открыть игру' }, { command: 'lang', description: 'Сменить язык' }, { command: 'remind', description: 'Напоминание вкл/выкл' }, { command: 'help', description: 'Как играть' }]
        : [{ command: 'start', description: "O'yinni ochish" }, { command: 'lang', description: "Tilni o'zgartirish" }, { command: 'remind', description: 'Eslatma yoqish/o\'chirish' }, { command: 'help', description: "Qanday o'ynash" }];
      await api('setMyCommands', lang === 'uz' ? { commands: c } : { commands: c, language_code: lang }).catch(() => {});
      // in groups: play and the group's ranking
      const g = lang === 'ru' ? [{ command: 'play', description: 'Играть' }, { command: 'top', description: 'Рейтинг группы за неделю' }] : [{ command: 'play', description: "O'ynash" }, { command: 'top', description: 'Guruh reytingi (hafta)' }];
      await api('setMyCommands', Object.assign({ commands: g, scope: { type: 'all_group_chats' } }, lang === 'uz' ? {} : { language_code: lang })).catch(() => {});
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
    if (upd.my_chat_member) return onChatMember(upd.my_chat_member);
  };

  // ---------- Telegram groups ----------
  const isGroup = (chat) => chat && (chat.type === 'group' || chat.type === 'supergroup');
  const groupButtons = (lang, chatId) => ({ inline_keyboard: [[{ text: t(lang, 'grpPlay'), url: `https://t.me/${bot.username}?start=g${chatId}` }], [{ text: t(lang, 'grpTop'), callback_data: 'gtop' }]] });
  async function onChatMember(cm) {
    const st = cm.new_chat_member && cm.new_chat_member.status; const me = cm.new_chat_member && cm.new_chat_member.user;
    if (!isGroup(cm.chat) || !me || (bot.id && me.id !== bot.id) || !['member', 'administrator'].includes(st)) return;
    const old = cm.old_chat_member && cm.old_chat_member.status; if (['member', 'administrator'].includes(old)) return; // was already there
    await league.saveChat(cm.chat);
    const u = cm.from ? await league.getUser(cm.from.id) : null; const lang = (u && u.lang) || 'uz';
    await send(cm.chat.id, t(lang, 'grpWelcome', { app: esc(texts.NAME[lang]) }), { reply_markup: groupButtons(lang, cm.chat.id) }).catch(() => {});
  }
  async function groupTopText(lang, chat) {
    const info = (await league.chatInfo(chat.id)) || { title: chat.title || '' };
    const top = await league.chatTop(chat.id, 10); const n = (x) => String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const L = [t(lang, 'grpTopTitle', { title: esc(info.title || chat.title || '') }), ''];
    if (!top.players.length) L.push(t(lang, 'grpTopEmpty'));
    else {
      const medal = ['🥇', '🥈', '🥉'];
      top.players.forEach((p) => L.push(`${medal[p.rank - 1] || p.rank + '.'} ${esc(p.name)}${p.school ? ' · ' + esc(p.school) : ''} — <b>${n(p.points)}</b>`));
      if (top.schools.length > 1) { L.push('', t(lang, 'grpSchools')); top.schools.forEach((s, i) => L.push(`${i + 1}. ${esc(s.name)} — ${n(s.points)}`)); }
    }
    return L.join('\n');
  }
  async function onGroupMessage(m) {
    const text = (m.text || '').trim(); const cmd = (/^\/(\w+)(@(\w+))?/.exec(text) || []);
    if (!cmd[1] || (cmd[3] && bot.username && cmd[3].toLowerCase() !== bot.username.toLowerCase())) return;
    const u = await league.getUser(m.from.id); const lang = (u && u.lang) || (/^ru/i.test(m.from.language_code || '') ? 'ru' : 'uz');
    await league.saveChat(m.chat);
    if (['start', 'play', 'oyin', 'help'].includes(cmd[1])) return send(m.chat.id, t(lang, 'grpWelcome', { app: esc(texts.NAME[lang]) }), { reply_markup: groupButtons(lang, m.chat.id) });
    if (['top', 'reyting', 'rating'].includes(cmd[1])) return send(m.chat.id, await groupTopText(lang, m.chat), { reply_markup: { inline_keyboard: groupButtons(lang, m.chat.id).inline_keyboard.slice(0, 1) } });
  }
  bot.groupTopText = groupTopText;

  async function onMessage(m) {
    if (!m.from || m.from.is_bot || !m.chat) return;
    if (isGroup(m.chat)) return onGroupMessage(m);
    if (m.chat.type !== 'private') return;
    const text = (m.text || '').trim();
    const payload = text.startsWith('/start') ? (text.split(/\s+/)[1] || '') : '';
    const ref = league.parseRef(payload, m.from.id);
    const u = await league.ensureUser(m.from, ref);
    const lang = u.lang;
    if (text.startsWith('/start')) {
      // one of the first players: tell them their number (sent first, so the Play button stays the last message)
      if (u.fresh && typeof u.founder === 'number') await send(m.chat.id, t(lang, 'founderWelcome', { n: u.founder, max: (league.PUSH && league.PUSH.founders) || 150 })).catch(() => {});
      if (ref.chat) { // came from a group's Play button: join that group's ranking
        const info = await league.joinChat(u.id, ref.chat);
        if (info) await send(m.chat.id, t(lang, 'grpJoined', { title: esc(info.title || '') }));
      }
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
    if (text.startsWith('/stats') && isOwner(m.from.id)) return send(m.chat.id, challengeText(await league.challenge()) + '\n\n' + statsText(await league.stats()));
    if (text.startsWith('/announce') && isOwner(m.from.id)) {
      const body = text.replace(/^\/announce(@\w+)?\s*/, '');
      if (!body) return send(m.chat.id, 'Write the announcement after /announce, for example:\n\n/announce Yangi yangilanish! Endi tezroq javob bersang ko\'proq ball olasan ⚡\n---\nНовое обновление! Отвечай быстрее и получай больше очков ⚡\n\nThe part after --- goes to Russian-speaking players. Without it, everyone gets the first part.');
      const [uz, ru] = body.split(/\n-{3,}\n/); const msg = { uz: uz.trim(), ru: (ru || '').trim() };
      await store.set('ann:pending', msg, 3600);
      const n = await bot.audience();
      await send(m.chat.id, '<b>Preview (Uzbek):</b>\n' + esc(msg.uz) + (msg.ru ? '\n\n<b>Preview (Russian):</b>\n' + esc(msg.ru) : ''));
      return send(m.chat.id, `This goes to ${n} players (everyone who hasn't turned reminders off). Send it?`, { reply_markup: { inline_keyboard: [[{ text: `📣 Send to ${n} players`, callback_data: 'ann:go' }, { text: 'Cancel', callback_data: 'ann:no' }]] } });
    }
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
    if (data === 'gtop' && cb.message && isGroup(cb.message.chat)) {
      await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      const u = await league.getUser(cb.from.id); const lang = (u && u.lang) || 'uz';
      return send(cb.message.chat.id, await groupTopText(lang, cb.message.chat), { reply_markup: { inline_keyboard: groupButtons(lang, cb.message.chat.id).inline_keyboard.slice(0, 1) } });
    }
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
    if (data === 'ann:go' || data === 'ann:no') {
      if (!isOwner(cb.from.id)) return api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      const msg = await store.get('ann:pending'); await store.del('ann:pending');
      await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      if (cb.message) await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      if (data === 'ann:no' || !msg) return send(chat, msg ? 'Cancelled. Nothing was sent.' : 'That preview has expired. Send /announce again.');
      await send(chat, 'Sending… I\'ll tell you when it\'s done.');
      bot.broadcast(msg).then((r) => send(chat, r.busy ? 'Another announcement is still being sent. Try again later.' : `Done: sent to ${r.sent} players${r.failed ? `, ${r.failed} couldn't be reached` : ''}.`)).catch((e) => send(chat, 'Sending stopped: ' + esc(e.message)));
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
  // the 100-new-players challenge, at the top of /stats
  function challengeText(c) {
    const filled = Math.min(10, Math.floor((c.joined / c.goal) * 10));
    const label = { invite: "friend's invite", story: "friend's story", link: 'shared link', group: 'Telegram group', self: 'found it themselves' };
    const src = Object.entries(c.src).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${label[k] || k} ${n}`).join(' · ');
    return [`🎯 <b>Challenge: ${c.joined} / ${c.goal} new players</b>`, '▰'.repeat(filled) + '▱'.repeat(10 - filled),
      `🎮 ${c.played} of them played a round · 🏫 ${c.withSchool} picked a school or university`, src ? 'How they came: ' + esc(src) : 'Nobody new yet.'].join('\n');
  }
  function statsText(s) {
    const n = (x) => Number(x || 0).toLocaleString('en-US');
    const tracked = s.src.invite + s.src.story + s.src.link + s.src.group + s.src.self;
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
      `👥 Telegram group: ${n(s.src.group)} ${p(s.src.group)} (${n(s.srcWeek.group)})`,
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
  bot.send = send;

  async function tellRequester(req) {
    const u = await league.getUser(req.uid); if (!u) return;
    await send(u.id, t(u.lang, req.status === 'approved' ? (req.type === 'fac' ? 'facApproved' : 'approved') : (req.type === 'fac' ? 'facRejected' : 'rejected'), { name: esc(req.name) }), req.status === 'approved' ? { reply_markup: playButton(u.lang) } : {}).catch(() => {});
  }
  bot.tellRequester = tellRequester;

  // fight for 1st place: tell whoever just lost it (once a day each), so they come back to take it back
  async function onLeagueEvent(ev) {
    const day = league.dayOf();
    if (ev.type === 'playerTop') {
      if (!(await store.add('pdethr:' + day + ':' + ev.lost, 1, 2 * 86400))) return 0;
      const [lost, winner] = [await league.getUser(ev.lost), await league.getUser(ev.uid)];
      if (!lost || lost.remind === false || lost.school !== ev.school) return 0;
      await send(lost.id, t(lost.lang, 'lostTopPlayer', { name: esc(winner ? winner.name : '?') }), { reply_markup: playButton(lost.lang) }).catch(() => {});
      await store.set('msgd:' + day + ':' + lost.id, 1, 2 * 86400);
      return 1;
    }
    if (ev.type === 'schoolTop') {
      if (!(await store.add('dethr:' + day + ':' + ev.lost, 1, 2 * 86400))) return 0;
      const [lostS, winS] = [await league.school(ev.lost), await league.school(ev.school)];
      if (!lostS || !winS) return 0;
      const ids = await league.weekPlayers(ev.lost, 300); let n = 0;
      for (let i = 0; i < ids.length; i += 50) {
        for (const u of await store.getMany(ids.slice(i, i + 50).map((id) => 'u:' + id))) {
          if (!u || u.remind === false || u.school !== ev.lost) continue;
          try { await send(u.id, t(u.lang, 'lostTopSchool', { winner: esc(winS.name), school: esc(lostS.name), area: esc(lostS.district) }), { reply_markup: playButton(u.lang) }); n++; await store.set('msgd:' + day + ':' + u.id, 1, 2 * 86400); } catch (e) { /* blocked */ }
          await new Promise((r) => setTimeout(r, bot.sendGapMs));
        }
      }
      return n;
    }
    if (ev.type === 'friendPlayed') { // a friend you invited played their first round
      const [inv, friend] = [await league.getUser(ev.by), await league.getUser(ev.uid)];
      if (!inv || inv.remind === false) return 0;
      const need = (league.PUSH && league.PUSH.ambassador) || 3;
      const key = ev.n === need ? 'friendAmb' : ev.n < need ? 'friendPlayed' : 'friendMore';
      await send(inv.id, t(inv.lang, key, { name: esc(friend ? friend.name : '?'), n: ev.n, need, left: need - ev.n }), { reply_markup: playButton(inv.lang) }).catch(() => {});
      return 1;
    }
    return 0;
  }
  bot.sendGapMs = 40;
  bot.onLeagueEvent = onLeagueEvent;
  league.onEvent(onLeagueEvent);

  // ---------- daily reminder (about 18:00 Tashkent time) ----------
  // At most one a day per player, and never to players who turned reminders off (/remind).
  // Players who already played today get nothing. Players away a long time hear from us less often:
  // daily for the first week, then every 3rd day, and not at all after 30 days.
  const DAY = 86400000;
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);
  bot.remindAll = async function () {
    const ids = (await store.zrange('remind', 0, 1000000)).map((r) => r[0]);
    const today = league.dayOf(); const week = league.weekOf(); let sent = 0;
    const schoolInfo = new Map();
    async function infoOf(sid) {
      if (schoolInfo.has(sid)) return schoolInfo.get(sid);
      const s = await league.school(sid); if (!s) { schoolInfo.set(sid, null); return null; }
      const ri = await league.rankInfo(sid, 'week').catch(() => null);
      const rank = ri && ri.district && ri.district.rank ? ri.district.rank : null;
      // compare with the rank we saw at the last reminder, then remember today's
      let snap = await store.get('rksnap:' + sid); let prev = null; let newWeek = false;
      if (snap && snap.day === today) { prev = snap.prev; newWeek = snap.newWeek; }
      else { prev = snap ? snap.rank : null; newWeek = !!snap && snap.week !== week; await store.set('rksnap:' + sid, { day: today, week, rank, prev, newWeek }, 40 * 86400); }
      const duel = await league.duelOf(sid).catch(() => null);
      const info = { s, rank, prev, newWeek, duel }; schoolInfo.set(sid, info); return info;
    }
    for (let i = 0; i < ids.length; i += 50) {
      const users = await store.getMany(ids.slice(i, i + 50).map((id) => 'u:' + id));
      for (const u of users) {
        if (!u || !u.remind || u.lastDay === today) continue;
        if (await store.get('msgd:' + today + ':' + u.id)) continue; // already got a message from us today
        const L = u.lang; const lines = [];
        if (!u.school) {
          const d = daysBetween(league.dayOfTs(u.created || Date.now()), today);
          if (d !== 1 && d !== 3) continue;
          lines.push(t(L, 'remindPick'));
        } else {
          const away = u.lastDay ? daysBetween(u.lastDay, today) : daysBetween(league.dayOfTs(u.created || Date.now()), today);
          if (away > 30 || (away > 7 && away % 3 !== 0)) continue;
          const info = await infoOf(u.school); if (!info) continue;
          const sn = esc(info.s.name); const area = esc(info.s.district);
          if (!u.lastDay) lines.push(t(L, 'remindFirst'));
          else if (away === 1 && (u.streak || 0) >= 2) lines.push(t(L, 'remindStreak', { n: u.streak }));
          else if (away >= 2) lines.push(t(L, 'remindBack', { d: away }));
          else lines.push(t(L, 'remindText', { school: sn }));
          if (!info.rank) lines.push(t(L, 'rankNone', { school: sn }));
          else if (info.newWeek) lines.push(t(L, 'rankWeek', { school: sn, area, to: info.rank }));
          else if (info.prev && info.prev > info.rank) lines.push(t(L, 'rankUp', { school: sn, area, from: info.prev, to: info.rank }));
          else if (info.prev && info.prev < info.rank) lines.push(t(L, 'rankDown', { school: sn, area, from: info.prev, to: info.rank }));
          else lines.push(t(L, 'rankSame', { school: sn, area, to: info.rank }));
          if (info.duel && info.duel.rival) lines.push(t(L, 'remindDuel', { b: esc(info.duel.rival.name), p: String(info.duel.bonus).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') }));
          lines.push(t(L, 'remindHard'));
        }
        try {
          await send(u.id, lines.join('\n\n'), { reply_markup: playButton(L) }); sent++;
          await store.set('msgd:' + today + ':' + u.id, 1, 2 * 86400);
        } catch (e) { if (/blocked|deactivated|not found/i.test(e.message)) { u.remind = false; await league.saveUser(u); await store.zrem('remind', u.id); } }
        await new Promise((r) => setTimeout(r, bot.sendGapMs)); // stay under Telegram's limit (~25 messages a second)
      }
    }
    await store.set('remind:last', { day: today, sent }, 40 * 86400);
    return sent;
  };
  // runs the reminder once a day, between 18:00 and 21:59 Tashkent time (the server checks every few minutes)
  bot.remindIfDue = async function () {
    const h = league.hourNow(); if (h < 18 || h > 21) return null;
    if (!(await store.add('remrun:' + league.dayOf(), 1, 2 * 86400))) return null;
    return bot.remindAll();
  };

  // ---------- announcement to all players (owner only) ----------
  // From the bot: /announce text  (optional Russian text after a line with ---). The bot shows a preview first.
  bot.broadcast = async function (msg) {
    if (!(await store.add('ann:running', 1, 3600))) return { busy: true };
    const ids = (await store.zrange('remind', 0, 1000000)).map((r) => r[0]); let sent = 0, failed = 0;
    try {
      for (let i = 0; i < ids.length; i += 50) {
        for (const u of await store.getMany(ids.slice(i, i + 50).map((id) => 'u:' + id))) {
          if (!u || !u.remind) continue;
          const text = (u.lang === 'ru' && msg.ru) ? msg.ru : msg.uz;
          try { await send(u.id, esc(text), { reply_markup: playButton(u.lang) }); sent++; }
          catch (e) { failed++; if (/blocked|deactivated|not found/i.test(e.message)) { u.remind = false; await league.saveUser(u); await store.zrem('remind', u.id); } }
          await new Promise((r) => setTimeout(r, bot.sendGapMs));
        }
      }
    } finally { await store.del('ann:running'); }
    await store.set('ann:last', { at: Date.now(), sent, failed, text: msg.uz.slice(0, 200) }, 400 * 86400);
    return { sent, failed };
  };
  bot.audience = async () => store.zcard('remind');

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
