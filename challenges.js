/* Daily challenge: 10 quick questions in 2 minutes.
   Each player gets their own numbers and order (seeded by day + player), so answers can't be copied from a friend,
   but every day's set has the same mix and difficulty for everyone. Every question has an Uzbek and a Russian version. */
'use strict';
const crypto = require('crypto');
const UNI = require('./bank-uni');

const QUESTIONS_PER_DAY = 10;
const TIME_LIMIT_SEC = 120;

function rngFrom(seed) {
  let h = crypto.createHash('sha256').update(String(seed)).digest().readUInt32LE(0);
  return () => { h |= 0; h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const int = (r, a, b) => a + Math.floor(r() * (b - a + 1));
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
// four different numeric options around the right answer
function numChoices(r, ans, spread, step) {
  const set = new Set([ans]); let guard = 0; step = step || 1;
  const s = Math.max(1, spread || Math.ceil(Math.abs(ans) * 0.15) || 2);
  while (set.size < 4 && guard++ < 200) { const d = int(r, 1, s) * step * (r() < 0.5 ? -1 : 1); const v = ans + d; if (v >= 0 || ans < 0) set.add(v); }
  let k = 1; while (set.size < 4) set.add(ans + (s + k++) * step);
  const opts = shuffle(r, [...set]);
  return { choices: opts.map((v) => ({ uz: fmt(v), ru: fmt(v) })), answer: opts.indexOf(ans) };
}
const same = (s) => ({ uz: s, ru: s });

// ---------- question makers ----------
const makers = {
  // mental arithmetic
  arith(r) {
    const k = int(r, 0, 3); let a, b, ans, sym;
    if (k === 0) { a = int(r, 120, 980); b = int(r, 110, 890); ans = a + b; sym = '+'; }
    else if (k === 1) { a = int(r, 400, 999); b = int(r, 101, a - 50); ans = a - b; sym = '−'; }
    else if (k === 2) { a = int(r, 12, 29); b = int(r, 3, 9); ans = a * b; sym = '×'; }
    else { b = int(r, 3, 9); ans = int(r, 12, 40); a = ans * b; sym = '÷'; }
    // wrong options keep the same last digit (add/subtract) or differ by the multiplier, so guessing by the last digit doesn't work
    return { q: same(`${a} ${sym} ${b} = ?`), ...(k < 2 ? numChoices(r, ans, 3, pick(r, [10, 100])) : k === 2 ? numChoices(r, ans, 3, b) : numChoices(r, ans, 4)) };
  },
  // missing number in an equation
  missing(r) {
    const a = int(r, 6, 19), x = int(r, 4, 15), b = int(r, 5, 60), c = a * x + b;
    return { q: { uz: `${a} × ? + ${b} = ${c}`, ru: `${a} × ? + ${b} = ${c}` }, ...numChoices(r, x, 3) };
  },
  // number sequences
  sequence(r) {
    const k = int(r, 0, 4); let seq, next;
    if (k === 0) { const s = int(r, 2, 30), d = int(r, 3, 13); seq = [0, 1, 2, 3, 4].map((i) => s + i * d); next = s + 5 * d; }
    else if (k === 1) { const s = int(r, 1, 4), q = int(r, 2, 3); seq = [0, 1, 2, 3, 4].map((i) => s * q ** i); next = s * q ** 5; }
    else if (k === 2) { const s = int(r, 1, 6); seq = [0, 1, 2, 3, 4].map((i) => (s + i) ** 2); next = (s + 5) ** 2; }
    else if (k === 3) { let a = int(r, 1, 4), b = int(r, 2, 6); seq = [a, b]; while (seq.length < 5) seq.push(seq[seq.length - 1] + seq[seq.length - 2]); next = seq[3] + seq[4]; }
    else { const s = int(r, 2, 9), d1 = int(r, 2, 5), d2 = int(r, 6, 11); seq = [s]; for (let i = 1; i < 5; i++) seq.push(seq[i - 1] + (i % 2 ? d1 : d2)); next = seq[4] + d1; }
    return { q: { uz: `Keyingi son qaysi? ${seq.join(', ')}, ?`, ru: `Какое число следующее? ${seq.join(', ')}, ?` }, ...numChoices(r, next, Math.max(3, Math.round(next * 0.12))) };
  },
  // percent
  percent(r) {
    const p = pick(r, [10, 15, 20, 25, 30, 40, 50, 75]), base = int(r, 4, 40) * 20, ans = (base * p) / 100;
    return { q: { uz: `${fmt(base)} ning ${p}% i nechaga teng?`, ru: `Сколько будет ${p}% от ${fmt(base)}?` }, ...numChoices(r, ans, 4, ans % 5 === 0 && ans >= 20 ? 5 : 1) };
  },
  // shopping word problem
  shop(r) {
    const n = int(r, 2, 5), price = int(r, 3, 12) * 500, m = int(r, 6, 11), ans = price * m;
    const items = pick(r, [['ruchka', 'ручек'], ['daftar', 'тетрадей'], ['non', 'лепёшек'], ['olma', 'яблок']]);
    return {
      q: { uz: `${n} ta ${items[0]} ${fmt(price * n)} so'm turadi. ${m} ta ${items[0]} necha so'm?`, ru: `${n} ${items[1]} стоят ${fmt(price * n)} сум. Сколько стоят ${m} ${items[1]}?` },
      ...numChoices(r, ans, 3, price)
    };
  },
  // clock
  clock(r) {
    const h = int(r, 7, 20), m = int(r, 0, 11) * 5, add = int(r, 4, 19) * 5;
    const total = h * 60 + m + add, ans = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    const opts = new Set([ans]); let g = 0;
    while (opts.size < 4 && g++ < 50) { const t = total + pick(r, [-15, -10, -5, 5, 10, 15, 60, -60]); opts.add(`${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`); }
    const arr = shuffle(r, [...opts]);
    const cur = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return { q: { uz: `Soat ${cur}. ${add} daqiqadan keyin soat necha bo'ladi?`, ru: `Сейчас ${cur}. Сколько будет через ${add} минут?` }, choices: arr.map(same), answer: arr.indexOf(ans) };
  },
  // which is the biggest
  compare(r) {
    const fr = shuffle(r, [[1, 2], [2, 3], [3, 4], [3, 5], [4, 5], [5, 8], [2, 5], [7, 10], [5, 6], [3, 8]]).slice(0, 4);
    let best = 0; fr.forEach((f, i) => { if (f[0] / f[1] > fr[best][0] / fr[best][1]) best = i; });
    return { q: { uz: 'Qaysi kasr eng katta?', ru: 'Какая дробь самая большая?' }, choices: fr.map((f) => same(`${f[0]}/${f[1]}`)), answer: best };
  },
  // odd one out
  odd(r) {
    const k = int(r, 0, 2); let group, odd, qz, qr;
    if (k === 0) { const primes = shuffle(r, [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37]).slice(0, 3); odd = pick(r, [9, 15, 21, 25, 27, 33, 35]); group = primes; qz = 'Qaysi son ortiqcha (tub son emas)?'; qr = 'Какое число лишнее (не простое)?'; }
    else if (k === 1) { const base = int(r, 3, 9); group = shuffle(r, [2, 3, 4, 5, 6, 7, 8]).slice(0, 3).map((x) => x * base); do { odd = int(r, 10, 70); } while (odd % base === 0); qz = `Qaysi son ${base} ga bo'linmaydi?`; qr = `Какое число не делится на ${base}?`; }
    else { group = shuffle(r, [4, 9, 16, 25, 36, 49, 64, 81]).slice(0, 3); odd = pick(r, [12, 18, 20, 24, 30, 45, 50]); qz = 'Qaysi son to\'liq kvadrat emas?'; qr = 'Какое число не является точным квадратом?'; }
    const arr = shuffle(r, group.concat([odd]));
    return { q: { uz: qz, ru: qr }, choices: arr.map((v) => same(String(v))), answer: arr.indexOf(odd) };
  },
  // general knowledge (fixed bank)
  fact(r, used) {
    let i, g = 0; do { i = int(r, 0, FACTS.length - 1); } while (used.has('f' + i) && g++ < 50);
    used.add('f' + i);
    const f = FACTS[i]; const order = shuffle(r, [0, 1, 2, 3]);
    return { q: { uz: f.uz[0], ru: f.ru[0] }, choices: order.map((j) => ({ uz: f.uz[1 + j], ru: f.ru[1 + j] })), answer: order.indexOf(0) };
  },

  // ----- classes 1-4 -----
  arithA(r) {
    const k = int(r, 0, 2); let a, b, ans, sym;
    if (k === 0) { a = int(r, 5, 60); b = int(r, 3, 39); ans = a + b; sym = '+'; }
    else if (k === 1) { a = int(r, 20, 99); b = int(r, 3, a - 5); ans = a - b; sym = '−'; }
    else { a = int(r, 2, 5); b = int(r, 2, 10); ans = a * b; sym = '×'; }
    return { q: same(`${a} ${sym} ${b} = ?`), ...numChoices(r, ans, 3) };
  },
  seqA(r) {
    const st = int(r, 1, 10), d = pick(r, [2, 3, 5, 10]); const seq = [0, 1, 2, 3].map((i) => st + i * d);
    return { q: { uz: `Keyingi son qaysi? ${seq.join(', ')}, ?`, ru: `Какое число следующее? ${seq.join(', ')}, ?` }, ...numChoices(r, st + 4 * d, 3) };
  },
  clockA(r) {
    const h = int(r, 1, 8), add = int(r, 1, 4), ans = h + add;
    const opts = shuffle(r, [ans, ans + 1, ans - 1, ans + 2].map((x) => x + ':00'));
    return { q: { uz: `Soat ${h}:00. ${add} soatdan keyin soat necha bo'ladi?`, ru: `Сейчас ${h}:00. Сколько будет через ${add} ч?` }, choices: opts.map(same), answer: opts.indexOf(ans + ':00') };
  },
  compareA(r) {
    const set = new Set(); while (set.size < 4) set.add(int(r, 10, 99));
    const arr = shuffle(r, [...set]); const big = r() < 0.5; const ans = big ? Math.max(...arr) : Math.min(...arr);
    return { q: { uz: big ? 'Qaysi son eng katta?' : 'Qaysi son eng kichik?', ru: big ? 'Какое число самое большое?' : 'Какое число самое маленькое?' }, choices: arr.map((v) => same(String(v))), answer: arr.indexOf(ans) };
  },

  // ----- university track -----
  english(r, used) { return fromBank(r, used, UNI.ENGLISH, 'e'); },
  factU(r, used) { return fromBank(r, used, UNI.FACTS_U, 'u'); },
  logicBank(r, used) { return fromBank(r, used, UNI.LOGIC, 'l'); },
  // percent change, averages, ratios, mixtures, work, discounts, probability
  quant(r) {
    const k = int(r, 0, 6);
    if (k === 0) {
      const old = int(r, 4, 20) * 10000, p = pick(r, [5, 10, 15, 20, 25, 30, 40]), up = r() < 0.6, nw = up ? old * (100 + p) / 100 : old * (100 - p) / 100;
      return { q: { uz: `Narx ${fmt(old)} so'mdan ${fmt(nw)} so'mga ${up ? 'oshdi' : 'tushdi'}. Necha foizga?`, ru: `Цена ${up ? 'выросла' : 'снизилась'} с ${fmt(old)} до ${fmt(nw)} сум. На сколько процентов?` }, ...numChoices(r, p, 3, 5) };
    }
    if (k === 1) {
      const n = 4, avg = int(r, 70, 85), add = avg + int(r, 2, 6) * 5;
      const ans = (avg * n + add) / (n + 1);
      if (!Number.isInteger(ans)) return makers.quant(r);
      return { q: { uz: `${n} ta testning o'rtacha bali ${avg}. Beshinchi testdan ${add} ball olindi. Yangi o'rtacha ball?`, ru: `Средний балл за ${n} теста — ${avg}. За пятый получено ${add}. Каким стал средний балл?` }, ...numChoices(r, ans, 3) };
    }
    if (k === 2) {
      const a = int(r, 2, 5), b = int(r, a + 1, 9), m = int(r, 3, 9), total = (a + b) * m;
      return { q: { uz: `Guruhda yigitlar va qizlar nisbati ${a}:${b}. Jami ${total} talaba. Qizlar nechta?`, ru: `Соотношение юношей и девушек в группе ${a}:${b}. Всего ${total} студентов. Сколько девушек?` }, ...numChoices(r, b * m, 3, m) };
    }
    if (k === 3) {
      const pairs = [[6, 3, 2], [4, 12, 3], [10, 15, 6], [12, 6, 4], [20, 30, 12], [8, 24, 6], [9, 18, 6]];
      const [x, y, ans] = pick(r, pairs);
      return { q: { uz: `Birinchi usta ishni ${x} soatda, ikkinchisi ${y} soatda bajaradi. Birga necha soatda bajaradi?`, ru: `Первый мастер делает работу за ${x} ч, второй — за ${y} ч. За сколько часов они сделают её вместе?` }, ...numChoices(r, ans, 3) };
    }
    if (k === 4) {
      const p1 = pick(r, [10, 20, 25, 30, 50]), p2 = pick(r, [10, 20, 50]); const total = 100 - (100 - p1) * (100 - p2) / 100;
      if (!Number.isInteger(total)) return makers.quant(r);
      const opts = shuffle(r, [...new Set([total, p1 + p2, Math.max(p1, p2), total + 5])].slice(0, 4));
      while (opts.length < 4) opts.push(total + 5 * opts.length);
      return { q: { uz: `Mahsulotga avval ${p1}%, keyin yana ${p2}% chegirma berildi. Umumiy chegirma necha foiz?`, ru: `На товар дали скидку ${p1}%, затем ещё ${p2}%. Какова общая скидка?` }, choices: opts.map((v) => same(v + '%')), answer: opts.indexOf(total) };
    }
    if (k === 5) {
      const red = int(r, 2, 7), blue = int(r, 2, 8), tot = red + blue;
      const g = (a, b) => (b ? g(b, a % b) : a); const d = g(red, tot); const ans = `${red / d}/${tot / d}`;
      const wrong = [`${blue / g(blue, tot)}/${tot / g(blue, tot)}`, `${red}/${blue}`, `1/${tot}`, `${red + 1}/${tot}`].filter((x) => x !== ans);
      const opts = shuffle(r, [ans].concat([...new Set(wrong)].slice(0, 3)));
      return { q: { uz: `Xaltada ${red} ta qizil va ${blue} ta ko'k shar bor. Tavakkaliga olingan shar qizil bo'lish ehtimoli?`, ru: `В мешке ${red} красных и ${blue} синих шаров. Какова вероятность наугад вытащить красный?` }, choices: opts.map(same), answer: opts.indexOf(ans) };
    }
    const v = int(r, 6, 12) * 10, h = int(r, 2, 5), d = v * h;
    return { q: { uz: `Avtomobil ${fmt(d)} km yo'lni ${h} soatda bosib o'tdi. O'rtacha tezligi necha km/soat?`, ru: `Машина проехала ${fmt(d)} км за ${h} ч. Какова средняя скорость (км/ч)?` }, ...numChoices(r, v, 3, 5) };
  },
  // generated logic: order, ages, calendar
  logic(r, used) {
    const k = int(r, 0, 3);
    if (k === 3) return makers.logicBank(r, used);
    if (k === 0) {
      const names = shuffle(r, ['Ali', 'Malika', 'Sardor', 'Nodira', 'Jasur', 'Laylo']).slice(0, 4); // order[0] is the tallest
      const facts = [[0, 1], [1, 2], [2, 3]];
      const ask = r() < 0.5 ? 'max' : 'min';
      const sh = shuffle(r, facts);
      const qz = sh.map(([a, b]) => `${names[a]} ${names[b]}dan baland.`).join(' ') + (ask === 'max' ? ' Kim eng baland?' : ' Kim eng past?');
      const qr = sh.map(([a, b]) => `${names[a]} выше, чем ${names[b]}.`).join(' ') + (ask === 'max' ? ' Кто самый высокий?' : ' Кто самый низкий?');
      const ans = ask === 'max' ? names[0] : names[3]; const opts = shuffle(r, names);
      return { q: { uz: qz, ru: qr }, choices: opts.map(same), answer: opts.indexOf(ans) };
    }
    if (k === 1) {
      const b = int(r, 12, 30), diff = int(r, 2, 9), yrs = int(r, 3, 10), sum = (b + diff + yrs) + (b + yrs);
      return { q: { uz: `Aziz Bekzoddan ${diff} yosh katta. ${yrs} yildan keyin ularning yoshlari yig'indisi ${sum} bo'ladi. Aziz hozir necha yoshda?`, ru: `Азиз старше Бекзода на ${diff} лет. Через ${yrs} лет сумма их возрастов будет ${sum}. Сколько лет Азизу сейчас?` }, ...numChoices(r, b + diff, 3) };
    }
    const days = { uz: ['dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba', 'yakshanba'], ru: ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'] };
    const start = int(r, 0, 6), n = int(r, 20, 200), ans = (start + n) % 7;
    const opts = shuffle(r, [ans, (ans + 1) % 7, (ans + 6) % 7, (ans + 3) % 7]);
    return { q: { uz: `Bugun ${days.uz[start]}. ${n} kundan keyin qaysi kun bo'ladi?`, ru: `Сегодня ${days.ru[start]}. Какой день недели будет через ${n} дней?` }, choices: opts.map((i) => ({ uz: days.uz[i], ru: days.ru[i] })), answer: opts.indexOf(ans) };
  }
};
function fromBank(r, used, bank, tag) {
  let i, g = 0; do { i = int(r, 0, bank.length - 1); } while (used.has(tag + i) && g++ < 60);
  used.add(tag + i);
  const f = bank[i]; const order = shuffle(r, [0, 1, 2, 3]);
  return { q: { uz: f.uz[0], ru: f.ru[0] }, choices: order.map((j) => ({ uz: f.uz[1 + j], ru: f.ru[1 + j] })), answer: order.indexOf(0) };
}

// first option is the right one; they are shuffled for each player
const FACTS = [
  { uz: ['O\'zbekiston poytaxti qaysi shahar?', 'Toshkent', 'Samarqand', 'Buxoro', 'Namangan'], ru: ['Какой город — столица Узбекистана?', 'Ташкент', 'Самарканд', 'Бухара', 'Наманган'] },
  { uz: ['O\'zbekiston mustaqilligi qaysi sanada nishonlanadi?', '1-sentabr', '8-dekabr', '21-mart', '9-may'], ru: ['Когда празднуется День независимости Узбекистана?', '1 сентября', '8 декабря', '21 марта', '9 мая'] },
  { uz: ['O\'zbekiston Konstitutsiyasi kuni qachon?', '8-dekabr', '1-sentabr', '1-oktabr', '14-yanvar'], ru: ['Когда отмечается День Конституции Узбекистана?', '8 декабря', '1 сентября', '1 октября', '14 января'] },
  { uz: ['Navro\'z bayrami qaysi kuni nishonlanadi?', '21-mart', '1-may', '1-yanvar', '8-mart'], ru: ['Когда празднуют Навруз?', '21 марта', '1 мая', '1 января', '8 марта'] },
  { uz: ['O\'zbekiston pul birligi qanday ataladi?', 'So\'m', 'Tenge', 'Somoni', 'Manat'], ru: ['Как называется валюта Узбекистана?', 'Сум', 'Тенге', 'Сомони', 'Манат'] },
  { uz: ['"Xamsa" asarini kim yozgan?', 'Alisher Navoiy', 'Zahiriddin Muhammad Bobur', 'Abdulla Qodiriy', 'Cho\'lpon'], ru: ['Кто написал «Хамсу»?', 'Алишер Навои', 'Захириддин Мухаммад Бабур', 'Абдулла Кадыри', 'Чулпан'] },
  { uz: ['"Boburnoma" muallifi kim?', 'Zahiriddin Muhammad Bobur', 'Alisher Navoiy', 'Mirzo Ulug\'bek', 'Abu Rayhon Beruniy'], ru: ['Кто автор «Бабур-наме»?', 'Захириддин Мухаммад Бабур', 'Алишер Навои', 'Мирзо Улугбек', 'Абу Райхан Беруни'] },
  { uz: ['"O\'tgan kunlar" romanining muallifi kim?', 'Abdulla Qodiriy', 'Abdulla Qahhor', 'G\'afur G\'ulom', 'Oybek'], ru: ['Кто автор романа «Минувшие дни»?', 'Абдулла Кадыри', 'Абдулла Каххар', 'Гафур Гулям', 'Айбек'] },
  { uz: ['Mirzo Ulug\'bek rasadxonasi qaysi shaharda?', 'Samarqand', 'Buxoro', 'Xiva', 'Toshkent'], ru: ['В каком городе обсерватория Улугбека?', 'Самарканд', 'Бухара', 'Хива', 'Ташкент'] },
  { uz: ['Registon maydoni qaysi shaharda joylashgan?', 'Samarqand', 'Toshkent', 'Qo\'qon', 'Termiz'], ru: ['В каком городе находится площадь Регистан?', 'Самарканд', 'Ташкент', 'Коканд', 'Термез'] },
  { uz: ['Ichan qal\'a qaysi shaharda?', 'Xiva', 'Samarqand', 'Andijon', 'Navoiy'], ru: ['В каком городе находится Ичан-Кала?', 'Хива', 'Самарканд', 'Андижан', 'Навои'] },
  { uz: ['"Algebra" so\'zi qaysi olim nomi va asari bilan bog\'liq?', 'Muhammad al-Xorazmiy', 'Ibn Sino', 'Beruniy', 'Ulug\'bek'], ru: ['С каким учёным связано слово «алгебра»?', 'Мухаммад аль-Хорезми', 'Ибн Сина', 'Беруни', 'Улугбек'] },
  { uz: ['"Tib qonunlari" asarini kim yozgan?', 'Ibn Sino', 'Al-Xorazmiy', 'Al-Farg\'oniy', 'Imom Buxoriy'], ru: ['Кто написал «Канон врачебной науки»?', 'Ибн Сина', 'Аль-Хорезми', 'Аль-Фергани', 'Имам Бухари'] },
  { uz: ['O\'zbekiston nechta davlat bilan chegaradosh?', '5', '4', '6', '3'], ru: ['Со сколькими странами граничит Узбекистан?', '5', '4', '6', '3'] },
  { uz: ['Qaysi davlat O\'zbekiston bilan chegaradosh EMAS?', 'Rossiya', 'Qozog\'iston', 'Tojikiston', 'Afg\'oniston'], ru: ['Какая страна НЕ граничит с Узбекистаном?', 'Россия', 'Казахстан', 'Таджикистан', 'Афганистан'] },
  { uz: ['Qizilqum nima?', 'Cho\'l', 'Tog\'', 'Ko\'l', 'Daryo'], ru: ['Что такое Кызылкум?', 'Пустыня', 'Гора', 'Озеро', 'Река'] },
  { uz: ['Quyosh tizimidagi eng katta sayyora qaysi?', 'Yupiter', 'Saturn', 'Yer', 'Mars'], ru: ['Какая планета самая большая в Солнечной системе?', 'Юпитер', 'Сатурн', 'Земля', 'Марс'] },
  { uz: ['Quyosh tizimida nechta sayyora bor?', '8', '9', '7', '10'], ru: ['Сколько планет в Солнечной системе?', '8', '9', '7', '10'] },
  { uz: ['Quyoshga eng yaqin sayyora qaysi?', 'Merkuriy', 'Venera', 'Mars', 'Yer'], ru: ['Какая планета ближе всего к Солнцу?', 'Меркурий', 'Венера', 'Марс', 'Земля'] },
  { uz: ['"Qizil sayyora" deb qaysi sayyorani aytishadi?', 'Mars', 'Venera', 'Yupiter', 'Merkuriy'], ru: ['Какую планету называют «красной»?', 'Марс', 'Венера', 'Юпитер', 'Меркурий'] },
  { uz: ['Suvning kimyoviy formulasi qanday?', 'H₂O', 'CO₂', 'O₂', 'NaCl'], ru: ['Какова химическая формула воды?', 'H₂O', 'CO₂', 'O₂', 'NaCl'] },
  { uz: ['Oltinning kimyoviy belgisi qaysi?', 'Au', 'Ag', 'Fe', 'Cu'], ru: ['Какой химический символ у золота?', 'Au', 'Ag', 'Fe', 'Cu'] },
  { uz: ['Temirning kimyoviy belgisi qaysi?', 'Fe', 'Te', 'Ir', 'Pb'], ru: ['Какой химический символ у железа?', 'Fe', 'Te', 'Ir', 'Pb'] },
  { uz: ['Osh tuzining kimyoviy formulasi qanday?', 'NaCl', 'KCl', 'H₂O', 'CaCO₃'], ru: ['Какова химическая формула поваренной соли?', 'NaCl', 'KCl', 'H₂O', 'CaCO₃'] },
  { uz: ['O\'simliklar fotosintezda qaysi gazni yutadi?', 'Karbonat angidrid (CO₂)', 'Kislorod', 'Azot', 'Vodorod'], ru: ['Какой газ растения поглощают при фотосинтезе?', 'Углекислый газ (CO₂)', 'Кислород', 'Азот', 'Водород'] },
  { uz: ['Toza suv dengiz sathida necha gradusda qaynaydi?', '100 °C', '90 °C', '80 °C', '120 °C'], ru: ['При какой температуре кипит чистая вода на уровне моря?', '100 °C', '90 °C', '80 °C', '120 °C'] },
  { uz: ['Uchburchak ichki burchaklari yig\'indisi necha gradus?', '180°', '360°', '90°', '270°'], ru: ['Чему равна сумма углов треугольника?', '180°', '360°', '90°', '270°'] },
  { uz: ['Kvadratning nechta simmetriya o\'qi bor?', '4', '2', '1', '8'], ru: ['Сколько осей симметрии у квадрата?', '4', '2', '1', '8'] },
  { uz: ['1 kilometrda necha metr bor?', '1000', '100', '10 000', '500'], ru: ['Сколько метров в 1 километре?', '1000', '100', '10 000', '500'] },
  { uz: ['Bir kecha-kunduzda necha soat bor?', '24', '12', '36', '48'], ru: ['Сколько часов в сутках?', '24', '12', '36', '48'] },
  { uz: ['Kabisa yilida necha kun bor?', '366', '365', '364', '360'], ru: ['Сколько дней в високосном году?', '366', '365', '364', '360'] },
  { uz: ['Inson yuragi nechta kameradan iborat?', '4', '2', '3', '5'], ru: ['Сколько камер в сердце человека?', '4', '2', '3', '5'] },
  { uz: ['Yer yuzidagi eng katta okean qaysi?', 'Tinch okeani', 'Atlantika okeani', 'Hind okeani', 'Shimoliy Muz okeani'], ru: ['Какой океан самый большой?', 'Тихий океан', 'Атлантический океан', 'Индийский океан', 'Северный Ледовитый океан'] },
  { uz: ['Dunyodagi eng baland tog\' cho\'qqisi qaysi?', 'Everest (Jomolungma)', 'K2', 'Elbrus', 'Kilimanjaro'], ru: ['Какая гора самая высокая в мире?', 'Эверест (Джомолунгма)', 'K2', 'Эльбрус', 'Килиманджаро'] },
  { uz: ['Eng katta materik qaysi?', 'Yevrosiyo', 'Afrika', 'Shimoliy Amerika', 'Avstraliya'], ru: ['Какой материк самый большой?', 'Евразия', 'Африка', 'Северная Америка', 'Австралия'] },
  { uz: ['Dunyodagi eng uzun daryolardan biri, Misr orqali oqadigan daryo qaysi?', 'Nil', 'Amazonka', 'Volga', 'Dunay'], ru: ['Какая длинная река течёт через Египет?', 'Нил', 'Амазонка', 'Волга', 'Дунай'] },
  { uz: ['Yaponiya poytaxti qaysi?', 'Tokio', 'Kioto', 'Osaka', 'Seul'], ru: ['Какой город — столица Японии?', 'Токио', 'Киото', 'Осака', 'Сеул'] },
  { uz: ['Qozog\'iston poytaxti qaysi?', 'Astana', 'Olmaota', 'Shimkent', 'Bishkek'], ru: ['Какой город — столица Казахстана?', 'Астана', 'Алматы', 'Шымкент', 'Бишкек'] },
  { uz: ['Turkiya poytaxti qaysi?', 'Anqara', 'Istanbul', 'Izmir', 'Antaliya'], ru: ['Какой город — столица Турции?', 'Анкара', 'Стамбул', 'Измир', 'Анталья'] },
  { uz: ['Kompyuterning "miyasi" deb qaysi qismini aytishadi?', 'Protsessor', 'Monitor', 'Sichqoncha', 'Klaviatura'], ru: ['Какую часть компьютера называют его «мозгом»?', 'Процессор', 'Монитор', 'Мышь', 'Клавиатура'] },
  { uz: ['Ikkilik sanoq sistemasida qaysi raqamlar ishlatiladi?', '0 va 1', '1 va 2', '0–9', '0–7'], ru: ['Какие цифры используются в двоичной системе?', '0 и 1', '1 и 2', '0–9', '0–7'] },
  { uz: ['1 bayt necha bitga teng?', '8', '10', '16', '4'], ru: ['Сколько бит в 1 байте?', '8', '10', '16', '4'] },
  { uz: ['Yorug\'lik tezligi taxminan qancha?', '300 000 km/s', '300 km/s', '30 000 km/s', '3 000 000 km/s'], ru: ['Какова примерно скорость света?', '300 000 км/с', '300 км/с', '30 000 км/с', '3 000 000 км/с'] },
  { uz: ['Futbol jamoasida maydonda nechta o\'yinchi bo\'ladi?', '11', '10', '9', '12'], ru: ['Сколько игроков одной команды на футбольном поле?', '11', '10', '9', '12'] },
  { uz: ['Olimpiya halqalari nechta?', '5', '4', '6', '7'], ru: ['Сколько колец на олимпийском флаге?', '5', '4', '6', '7'] },
  { uz: ['Shaxmat taxtasida nechta katak bor?', '64', '81', '100', '49'], ru: ['Сколько клеток на шахматной доске?', '64', '81', '100', '49'] },
  { uz: ['Eng kichik tub son qaysi?', '2', '1', '3', '0'], ru: ['Какое самое маленькое простое число?', '2', '1', '3', '0'] },
  { uz: ['Doiraning yuzi qaysi formula bilan topiladi?', 'πr²', '2πr', 'πd', 'r²'], ru: ['По какой формуле находят площадь круга?', 'πr²', '2πr', 'πd', 'r²'] },
  { uz: ['Ingliz alifbosida nechta harf bor?', '26', '24', '28', '33'], ru: ['Сколько букв в английском алфавите?', '26', '24', '28', '33'] },
  { uz: ['Kamalakda nechta rang bor?', '7', '6', '5', '8'], ru: ['Сколько цветов в радуге?', '7', '6', '5', '8'] },
  { uz: ['Orol dengizi qaysi ikki davlat hududida joylashgan?', 'O\'zbekiston va Qozog\'iston', 'O\'zbekiston va Turkmaniston', 'Qozog\'iston va Rossiya', 'Tojikiston va Qirg\'iziston'], ru: ['На территории каких двух стран находится Аральское море?', 'Узбекистан и Казахстан', 'Узбекистан и Туркменистан', 'Казахстан и Россия', 'Таджикистан и Кыргызстан'] },
  { uz: ['Amir Temur maqbarasi qanday ataladi?', 'Go\'ri Amir', 'Shohi Zinda', 'Bibixonim', 'Ark'], ru: ['Как называется мавзолей Амира Темура?', 'Гур-Эмир', 'Шахи-Зинда', 'Биби-Ханым', 'Арк'] },
  { uz: ['Paxta qanday o\'simlik?', 'Tola beruvchi o\'simlik', 'Mevali daraxt', 'Poliz ekini', 'Gul'], ru: ['Хлопчатник — это какое растение?', 'Волокнистая культура', 'Фруктовое дерево', 'Бахчевая культура', 'Цветок'] },
  { uz: ['Odam tanasidagi eng katta organ qaysi?', 'Teri', 'Jigar', 'Yurak', 'O\'pka'], ru: ['Какой самый большой орган тела человека?', 'Кожа', 'Печень', 'Сердце', 'Лёгкие'] },
  { uz: ['Yer Quyosh atrofini taxminan qancha vaqtda aylanib chiqadi?', '1 yil', '1 oy', '1 kun', '1 hafta'], ru: ['За сколько времени Земля делает оборот вокруг Солнца?', 'За 1 год', 'За 1 месяц', 'За 1 сутки', 'За 1 неделю'] },
  { uz: ['Oy Yerning nima?', 'Tabiiy yo\'ldoshi', 'Sayyorasi', 'Yulduzi', 'Kometasi'], ru: ['Кем является Луна для Земли?', 'Естественным спутником', 'Планетой', 'Звездой', 'Кометой'] },
  { uz: ['Muz qanday holatdagi suv?', 'Qattiq', 'Suyuq', 'Gaz', 'Plazma'], ru: ['В каком состоянии находится вода во льду?', 'Твёрдом', 'Жидком', 'Газообразном', 'Плазме'] },
  { uz: ['Qaysi hayvon sutemizuvchi?', 'Delfin', 'Akula', 'Toshbaqa', 'Timsoh'], ru: ['Какое животное — млекопитающее?', 'Дельфин', 'Акула', 'Черепаха', 'Крокодил'] },
  { uz: ['Rim raqamida X nechani bildiradi?', '10', '5', '50', '100'], ru: ['Какое число обозначает римская X?', '10', '5', '50', '100'] }
];

// the mix for each day of the week (0 = Sunday)
const PLANS = [
  ['fact', 'arith', 'sequence', 'fact', 'clock', 'odd', 'fact', 'percent', 'compare', 'fact'],
  ['arith', 'arith', 'missing', 'sequence', 'percent', 'fact', 'shop', 'odd', 'arith', 'fact'],
  ['sequence', 'odd', 'compare', 'fact', 'sequence', 'clock', 'missing', 'fact', 'odd', 'arith'],
  ['fact', 'fact', 'arith', 'fact', 'sequence', 'fact', 'shop', 'fact', 'compare', 'fact'],
  ['percent', 'shop', 'clock', 'arith', 'fact', 'missing', 'sequence', 'percent', 'odd', 'fact'],
  ['arith', 'sequence', 'fact', 'odd', 'compare', 'missing', 'fact', 'clock', 'shop', 'fact'],
  ['fact', 'sequence', 'arith', 'fact', 'percent', 'odd', 'fact', 'missing', 'clock', 'fact']
];

// university track: quantitative reasoning, logic, English and harder general knowledge
const PLANS_U = [
  ['quant', 'logic', 'english', 'factU', 'quant', 'logic', 'english', 'factU', 'quant', 'sequence'],
  ['quant', 'quant', 'logic', 'english', 'factU', 'quant', 'logic', 'english', 'percent', 'factU'],
  ['logic', 'logic', 'quant', 'english', 'english', 'factU', 'quant', 'logic', 'sequence', 'factU'],
  ['english', 'english', 'english', 'quant', 'logic', 'factU', 'quant', 'logic', 'factU', 'quant'],
  ['factU', 'factU', 'quant', 'logic', 'english', 'factU', 'quant', 'logic', 'english', 'quant'],
  ['quant', 'logic', 'english', 'factU', 'missing', 'logic', 'english', 'quant', 'factU', 'logic'],
  ['factU', 'quant', 'logic', 'english', 'quant', 'logic', 'factU', 'english', 'quant', 'factU']
];

// day = 'YYYY-MM-DD' (Tashkent date); track 's' = school, 'u' = university
function makeSet(day, playerId, track) {
  const r = rngFrom(day + '|' + playerId + (track === 'u' ? '|u' : ''));
  const wd = new Date(day + 'T12:00:00Z').getUTCDay();
  const used = new Set();
  return shuffle(r, (track === 'u' ? PLANS_U : PLANS)[wd]).slice(0, QUESTIONS_PER_DAY).map((kind) => ({ kind, ...makers[kind](r, used) }));
}

// points for one right answer: 10, plus up to 5 for speed
// Points for a right answer: 1,000, plus a speed bonus of up to 1,000 more (in steps of 100).
// Answer within 2 seconds for the full bonus; it falls to 0 at 12 seconds (20 seconds for classes 1-4).
const BASE_POINTS = 1000;
const SPEED_MAX = 1000;
function pointsFor(ms, level) {
  if (ms < 0) return 0;
  const sec = ms / 1000; const slow = level === 'A' ? 20 : 12;
  const steps = sec <= 2 ? 10 : Math.max(0, Math.round(10 * (slow - sec) / (slow - 2)));
  return BASE_POINTS + steps * (SPEED_MAX / 10);
}

// ---------- rounds by class level (all subjects) ----------
// levels: A = classes 1-4, B = 5-7, C = 8-9, D = 10-11 (and school teachers), U = university
const BANK = require('./bank.json'); // { subject: [[level, uz[5], ru[5]]] }, right answer first
const POOL = { A: {}, B: {}, C: {}, D: {}, U: {} };
function addPool(lv, subj, id, uz, ru) { (POOL[lv][subj] = POOL[lv][subj] || []).push({ id, uz, ru }); }
for (const subj of Object.keys(BANK)) BANK[subj].forEach(([lv, uz, ru], i) => addPool(lv, subj, subj + ':' + i, uz, ru));
FACTS.forEach((f, i) => { addPool('A', 'gen', 'gen:' + i, f.uz, f.ru); addPool('B', 'gen', 'gen:' + i, f.uz, f.ru); });
UNI.ENGLISH.forEach((f, i) => addPool('U', 'eng', 'ue:' + i, f.uz, f.ru));
UNI.FACTS_U.forEach((f, i) => addPool('U', 'gen', 'uf:' + i, f.uz, f.ru));
UNI.LOGIC.forEach((f, i) => addPool('U', 'logic', 'ul:' + i, f.uz, f.ru));
const MATH = {
  A: ['arithA', 'arithA', 'seqA', 'clockA', 'compareA'],
  B: ['arith', 'missing', 'sequence', 'clock', 'odd', 'shop', 'compare'],
  C: ['percent', 'missing', 'sequence', 'compare', 'odd', 'shop', 'quant'],
  D: ['quant', 'logic', 'sequence', 'percent', 'missing'],
  U: ['quant', 'logic', 'quant', 'logic', 'sequence']
};
const MATH_PER_ROUND = 3;
function levelOf(kind, group) {
  if (kind === 'u') return group === 'found' ? 'F' : 'U'; // F = Foundation year
  const m = /^g(\d+)$/.exec(group || ''); if (!m) return group === 'teach' ? 'D' : 'B';
  const g = Number(m[1]); return g <= 4 ? 'A' : g <= 7 ? 'B' : g <= 9 ? 'C' : 'D';
}
// classes 1-5 get 108 seconds, everyone else 60
function timeLimitSec(kind, group) { const m = /^g(\d+)$/.exec(group || ''); return kind !== 'u' && m && Number(m[1]) <= 5 ? 108 : 60; }
// one round: 3 maths questions made fresh + 7 from the subject banks, skipping questions in `exclude` (already seen today)
function makeRound(day, seed, level, exclude) {
  level = POOL[level] ? level : 'B'; exclude = new Set(exclude || []);
  const r = rngFrom(day + '|' + seed + '|' + level); const used = new Set(); const out = [];
  for (const kind of shuffle(r, MATH[level]).slice(0, MATH_PER_ROUND)) out.push({ kind, ...makers[kind](r, used) });
  const pool = POOL[level]; let subjects = shuffle(r, Object.keys(pool));
  if (level === 'U') subjects = shuffle(r, subjects.concat(['eng', 'gen', 'logic'])); // more of the university banks
  let si = 0, guard = 0;
  while (out.length < QUESTIONS_PER_DAY && guard++ < 200) {
    const subj = subjects[si++ % subjects.length];
    const left = (pool[subj] || []).filter((q) => !exclude.has(q.id));
    const list = left.length ? left : pool[subj] || []; if (!list.length) continue;
    const q = list[Math.floor(r() * list.length)]; if (out.some((o) => o.id === q.id)) continue;
    const order = shuffle(r, [0, 1, 2, 3]);
    out.push({ kind: 'bank', subj, id: q.id, q: { uz: q.uz[0], ru: q.ru[0] }, choices: order.map((j) => ({ uz: q.uz[1 + j], ru: q.ru[1 + j] })), answer: order.indexOf(0) });
  }
  return shuffle(r, out);
}

// ---------- university students: questions from their own field of study only ----------
// bank-fields.json: { it, eng, econ, law, med, nat, ped, lang, soc, art, agro, found: [[uz[5], ru[5]]] }
const FIELD_BANK = require('./bank-fields.json');
const FIELD_POOL = {};
for (const [f, list] of Object.entries(FIELD_BANK)) FIELD_POOL[f] = list.map(([uz, ru], i) => ({ id: 'fd:' + f + ':' + i, uz, ru }));
// fields where maths is part of the subject get a couple of freshly made maths questions too
const FIELD_MATH = { it: ['quant', 'logic'], eng: ['quant', 'quant'], econ: ['percent', 'quant'], nat: ['quant', 'logic'], found: ['quant', 'percent', 'sequence'] };
const dayNo = (day) => Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000);
const asQ = (q, r, extra) => { const order = shuffle(r, [0, 1, 2, 3]); return Object.assign({ kind: 'bank', id: q.id, q: { uz: q.uz[0], ru: q.ru[0] }, choices: order.map((j) => ({ uz: q.uz[1 + j], ru: q.ru[1 + j] })), answer: order.indexOf(0) }, extra || {}); };
const mathId = (q) => 'm:' + crypto.createHash('sha1').update(String(q.q && q.q.uz)).digest('hex').slice(0, 10);
// a freshly made maths question, re-made if the player has already seen the very same one
function freshMath(r, kind, used, exclude) {
  let q; for (let t = 0; t < 8; t++) { q = { kind, ...makers[kind](r, used) }; q.id = q.id || mathId(q); if (!exclude.has(q.id)) break; }
  return q;
}
// pick from a pool, never a question this player has seen (until the whole pool is used up)
function pickFrom(r, pool, exclude, taken) {
  const left = pool.filter((q) => !exclude.has(q.id) && !taken.has(q.id));
  const list = left.length ? left : pool.filter((q) => !taken.has(q.id)); if (!list.length) return null;
  return list[Math.floor(r() * list.length)];
}

// one round of 10. `exclude` = ids this player has already seen (kept for months, so questions don't repeat);
// `field` = the student's field of study (university) or 'found' (Foundation year)
function makeRound(day, seed, level, exclude, field) {
  exclude = new Set(exclude || []);
  const r = rngFrom(day + '|' + seed + '|' + level + '|' + (field || '')); const used = new Set(); const out = []; const taken = new Set();
  const fpool = level === 'F' ? FIELD_POOL.found : level === 'U' && field ? FIELD_POOL[field] : null;
  if (fpool) {
    for (const kind of FIELD_MATH[level === 'F' ? 'found' : field] || []) out.push(freshMath(r, kind, used, exclude));
    while (out.length < QUESTIONS_PER_DAY) { const q = pickFrom(r, fpool, exclude, taken); if (!q) break; taken.add(q.id); out.push(asQ(q, r, { subj: level === 'F' ? 'found' : field })); }
    return shuffle(r, out);
  }
  level = POOL[level] ? level : 'B';
  for (const kind of shuffle(r, MATH[level]).slice(0, MATH_PER_ROUND)) out.push(freshMath(r, kind, used, exclude));
  const pool = POOL[level]; let subjects = shuffle(r, Object.keys(pool));
  if (level === 'U') subjects = shuffle(r, subjects.concat(['eng', 'gen', 'logic'])); // more of the university banks
  // subjects that still have unseen questions come first
  const fresh = (sj) => (pool[sj] || []).some((q) => !exclude.has(q.id) && !taken.has(q.id));
  let si = 0, guard = 0;
  while (out.length < QUESTIONS_PER_DAY && guard++ < 400) {
    let subj = subjects[si++ % subjects.length];
    if (!fresh(subj)) { const alt = subjects.find(fresh); if (alt) subj = alt; }
    const q = pickFrom(r, pool[subj] || [], exclude, taken); if (!q) continue;
    taken.add(q.id); out.push(asQ(q, r, { subj }));
  }
  return shuffle(r, out);
}

// one extra-hard question a day: the same for everyone at a level (or field), worth triple points.
// Days walk through a fixed shuffled order, so it doesn't repeat until the whole list has been used.
const HARD_FROM = { A: 'B', B: 'C', C: 'D', D: 'U', U: 'U' };
const HARD_X = 3;
function dailyHard(day, level, field) {
  let all;
  if (level === 'F') all = FIELD_POOL.found.map((q) => ['found', q]);
  else if (level === 'U' && field && FIELD_POOL[field]) all = FIELD_POOL[field].map((q) => [field, q]);
  else {
    const from = HARD_FROM[level] || 'C'; const pool = POOL[from];
    const subjects = from === 'U' ? ['logic', 'eng'] : Object.keys(pool).filter((k) => k !== 'gen');
    all = []; for (const sj of subjects) for (const q of pool[sj] || []) all.push([sj, q]);
  }
  const order = shuffle(rngFrom('hard-order|' + level + '|' + (field || '')), all);
  const [subj, q] = order[((dayNo(day) % order.length) + order.length) % order.length];
  return asQ(q, rngFrom(day + '|hard|' + level), { subj, hard: true, id: 'hard:' + q.id });
}

// ---------- "Daho 5": five very hard questions a day, the same for everyone in a tier ----------
const GENIUS = require('./bank-genius.json'); // { J: classes 1-7, S: classes 8-11, Foundation, university }
const GENIUS_POOL = { J: GENIUS.J.map(([uz, ru], i) => ({ id: 'gj:' + i, uz, ru })), S: GENIUS.S.map(([uz, ru], i) => ({ id: 'gs:' + i, uz, ru })) };
const GENIUS_N = 5;
const GENIUS_SEC = 100;
const geniusTier = (level) => (level === 'A' || level === 'B' ? 'J' : 'S');
function geniusRound(day, level) {
  const tier = geniusTier(level); const pool = GENIUS_POOL[tier];
  const order = shuffle(rngFrom('genius-order|' + tier), pool);
  const start = ((dayNo(day) * GENIUS_N) % order.length + order.length) % order.length;
  const r = rngFrom(day + '|genius|' + tier);
  const out = []; for (let k = 0; k < GENIUS_N; k++) out.push(asQ(order[(start + k) % order.length], r, { subj: 'genius', genius: true }));
  return out;
}
// a right answer is worth 5,000, plus up to 5,000 more for speed (full within 5 seconds, nothing after 25)
function geniusPoints(ms) {
  if (ms < 0) return 0; const sec = ms / 1000;
  const steps = sec <= 5 ? 10 : Math.max(0, Math.round(10 * (25 - sec) / 20));
  return 5000 + steps * 500;
}

module.exports = { BASE_POINTS, FIELD_POOL, GENIUS_POOL, GENIUS_N, GENIUS_SEC, geniusRound, geniusPoints, geniusTier, HARD_X, dailyHard, SPEED_MAX, makeRound, levelOf, timeLimitSec, POOL, makeSet, pointsFor, QUESTIONS_PER_DAY, TIME_LIMIT_SEC, FACTS, makers, rngFrom };
