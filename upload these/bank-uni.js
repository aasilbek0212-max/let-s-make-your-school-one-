/* Fixed questions for the university track. The first option is the right one; options are shuffled for each player. */
'use strict';

// English: the task line is in Uzbek/Russian, the item itself in English
const E = (uz, ru, item, a, b, c, d) => ({ uz: [uz + '\n' + item, a, b, c, d], ru: [ru + '\n' + item, a, b, c, d] });
const FILL = ["To'g'ri variantni tanlang:", 'Выберите правильный вариант:'];
const SYN = ["Ma'nosi eng yaqin so'zni tanlang:", 'Выберите самое близкое по значению слово:'];
const ANT = ["Qarama-qarshi ma'noli so'zni tanlang:", 'Выберите слово с противоположным значением:'];
const ENGLISH = [
  E(...FILL, 'She ___ to work by bus every day.', 'goes', 'go', 'going', 'gone'),
  E(...FILL, 'If I ___ more time, I would learn Japanese.', 'had', 'have', 'will have', 'am having'),
  E(...FILL, 'I have lived here ___ 2019.', 'since', 'for', 'from', 'during'),
  E(...FILL, 'They ___ dinner when the phone rang.', 'were having', 'had', 'have', 'are having'),
  E(...FILL, 'This is the ___ book I have ever read.', 'best', 'better', 'good', 'most good'),
  E(...FILL, 'He is interested ___ economics.', 'in', 'on', 'at', 'for'),
  E(...FILL, 'By next year, she ___ her degree.', 'will have finished', 'finishes', 'has finished', 'finished'),
  E(...FILL, 'The report ___ by the manager yesterday.', 'was written', 'wrote', 'has written', 'is writing'),
  E(...FILL, 'Neither the teacher nor the students ___ ready.', 'were', 'was', 'is', 'be'),
  E(...FILL, 'I look forward to ___ from you.', 'hearing', 'hear', 'heard', 'be heard'),
  E(...FILL, 'There isn\'t ___ milk left in the fridge.', 'any', 'some', 'many', 'a few'),
  E(...FILL, 'She asked me where ___.', 'I lived', 'did I live', 'do I live', 'I do live'),
  E(...FILL, 'You ___ smoke here. It\'s forbidden.', 'mustn\'t', 'don\'t have to', 'needn\'t', 'shouldn\'t have'),
  E(...FILL, 'He has been working here ___ five years.', 'for', 'since', 'ago', 'by'),
  E(...FILL, 'The more you practise, the ___ you get.', 'better', 'best', 'good', 'well'),
  E(...FILL, 'I wish I ___ harder for the exam.', 'had studied', 'studied', 'have studied', 'would study'),
  E(...FILL, 'Each of the students ___ a laptop.', 'has', 'have', 'are having', 'were having'),
  E(...FILL, 'It\'s time we ___ home.', 'went', 'go', 'gone', 'will go'),
  E(...SYN, 'rapid', 'fast', 'slow', 'heavy', 'quiet'),
  E(...SYN, 'enormous', 'huge', 'tiny', 'narrow', 'ancient'),
  E(...SYN, 'accurate', 'correct', 'careless', 'early', 'loud'),
  E(...SYN, 'purchase', 'buy', 'sell', 'borrow', 'lend'),
  E(...SYN, 'assist', 'help', 'refuse', 'follow', 'ignore'),
  E(...SYN, 'brief', 'short', 'deep', 'bright', 'empty'),
  E(...SYN, 'obtain', 'get', 'lose', 'hide', 'break'),
  E(...SYN, 'significant', 'important', 'minor', 'similar', 'sudden'),
  E(...SYN, 'reluctant', 'unwilling', 'eager', 'tired', 'ready'),
  E(...SYN, 'abundant', 'plentiful', 'rare', 'expensive', 'hidden'),
  E(...ANT, 'increase', 'decrease', 'grow', 'raise', 'expand'),
  E(...ANT, 'ancient', 'modern', 'old', 'historic', 'antique'),
  E(...ANT, 'generous', 'mean', 'kind', 'rich', 'polite'),
  E(...ANT, 'permit', 'forbid', 'allow', 'let', 'accept'),
  E(...ANT, 'expand', 'shrink', 'enlarge', 'extend', 'spread'),
  E(...ANT, 'scarce', 'plentiful', 'rare', 'limited', 'few'),
  E(...ANT, 'reject', 'accept', 'refuse', 'deny', 'decline'),
  E(...ANT, 'temporary', 'permanent', 'short', 'brief', 'passing'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"to give up"', 'to stop doing something', 'to start something new', 'to give a present', 'to stand up'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"to look after"', 'to take care of', 'to search for', 'to look behind', 'to admire'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"to put off"', 'to postpone', 'to wear', 'to switch on', 'to remove a stain'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"to find out"', 'to discover', 'to lose', 'to go outside', 'to invent'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"to run out of"', 'to have none left', 'to escape from', 'to run very fast', 'to come back'),
  E("Ma'nosini tanlang:", 'Выберите значение:', '"deadline"', 'the latest time to finish', 'a dangerous line', 'a long queue', 'an old rule')
];

const FACTS_U = [
  { uz: ['YaIM (GDP) nimani o\'lchaydi?', 'Mamlakatda bir yilda ishlab chiqarilgan tovar va xizmatlar qiymatini', 'Davlat qarzini', 'Aholining sonini', 'Eksport hajmini'], ru: ['Что измеряет ВВП?', 'Стоимость товаров и услуг, произведённых в стране за год', 'Государственный долг', 'Численность населения', 'Объём экспорта'] },
  { uz: ['Inflyatsiya nima?', 'Narxlarning umumiy darajasining oshishi', 'Narxlarning tushishi', 'Ishsizlikning oshishi', 'Soliqlarning kamayishi'], ru: ['Что такое инфляция?', 'Рост общего уровня цен', 'Снижение цен', 'Рост безработицы', 'Снижение налогов'] },
  { uz: ['Talab oshib, taklif o\'zgarmasa, narx odatda nima bo\'ladi?', 'Oshadi', 'Tushadi', 'O\'zgarmaydi', 'Nolga teng bo\'ladi'], ru: ['Если спрос растёт, а предложение не меняется, что обычно происходит с ценой?', 'Растёт', 'Падает', 'Не меняется', 'Становится нулевой'] },
  { uz: ['DNK nima?', 'Irsiy axborotni saqlovchi molekula', 'Oqsil turi', 'Vitamin', 'Hujayra devori'], ru: ['Что такое ДНК?', 'Молекула, хранящая наследственную информацию', 'Вид белка', 'Витамин', 'Клеточная стенка'] },
  { uz: ['Hujayraning "energiya stansiyasi" qaysi organoid?', 'Mitoxondriya', 'Yadro', 'Ribosoma', 'Lizosoma'], ru: ['Какой органоид называют «энергостанцией» клетки?', 'Митохондрия', 'Ядро', 'Рибосома', 'Лизосома'] },
  { uz: ['Nyutonning ikkinchi qonuni qaysi formula bilan ifodalanadi?', 'F = ma', 'E = mc²', 'V = IR', 'PV = nRT'], ru: ['Какой формулой выражается второй закон Ньютона?', 'F = ma', 'E = mc²', 'V = IR', 'PV = nRT'] },
  { uz: ['Om qonuni qaysi?', 'U = IR', 'F = ma', 'P = mv', 'Q = mcΔt'], ru: ['Какая формула выражает закон Ома?', 'U = IR', 'F = ma', 'P = mv', 'Q = mcΔt'] },
  { uz: ['Elektr qarshiligining o\'lchov birligi qaysi?', 'Om', 'Volt', 'Amper', 'Vatt'], ru: ['В чём измеряется электрическое сопротивление?', 'В омах', 'В вольтах', 'В амперах', 'В ваттах'] },
  { uz: ['Kuchning SI birligi qaysi?', 'Nyuton', 'Joul', 'Paskal', 'Vatt'], ru: ['Какая единица силы в СИ?', 'Ньютон', 'Джоуль', 'Паскаль', 'Ватт'] },
  { uz: ['Mendeleyev davriy jadvalida birinchi element qaysi?', 'Vodorod', 'Geliy', 'Kislorod', 'Uglerod'], ru: ['Какой элемент первый в таблице Менделеева?', 'Водород', 'Гелий', 'Кислород', 'Углерод'] },
  { uz: ['pH = 7 bo\'lgan eritma qanday?', 'Neytral', 'Kislotali', 'Ishqoriy', 'Tuzli'], ru: ['Каким является раствор с pH = 7?', 'Нейтральным', 'Кислым', 'Щелочным', 'Солёным'] },
  { uz: ['Penitsillinni kim kashf etgan?', 'Aleksandr Fleming', 'Lui Paster', 'Robert Kox', 'Mariya Kyuri'], ru: ['Кто открыл пенициллин?', 'Александр Флеминг', 'Луи Пастер', 'Роберт Кох', 'Мария Кюри'] },
  { uz: ['Nisbiylik nazariyasini kim yaratgan?', 'Albert Eynshteyn', 'Isaak Nyuton', 'Nils Bor', 'Maks Plank'], ru: ['Кто создал теорию относительности?', 'Альберт Эйнштейн', 'Исаак Ньютон', 'Нильс Бор', 'Макс Планк'] },
  { uz: ['Ikkilik sanoq sistemasida 1010 soni o\'nlikda nechaga teng?', '10', '8', '12', '5'], ru: ['Чему равно двоичное 1010 в десятичной системе?', '10', '8', '12', '5'] },
  { uz: ['HTML nima uchun ishlatiladi?', 'Veb-sahifa tuzilishini yaratish uchun', 'Ma\'lumotlar bazasini boshqarish uchun', 'Rasm chizish uchun', 'Operatsion tizim yozish uchun'], ru: ['Для чего используется HTML?', 'Для создания структуры веб-страниц', 'Для управления базами данных', 'Для рисования изображений', 'Для написания операционных систем'] },
  { uz: ['SQL asosan nima bilan ishlash uchun?', 'Ma\'lumotlar bazalari', 'Grafik dizayn', 'Elektron pochta', 'Video montaj'], ru: ['Для чего в основном нужен SQL?', 'Для работы с базами данных', 'Для графического дизайна', 'Для электронной почты', 'Для видеомонтажа'] },
  { uz: ['1 kilobayt (KB) taxminan necha baytga teng?', '1024', '1 000 000', '100', '8'], ru: ['Сколько байт примерно в 1 килобайте?', '1024', '1 000 000', '100', '8'] },
  { uz: ['Qaysi biri dasturlash tili EMAS?', 'HTTP', 'Python', 'Java', 'C++'], ru: ['Что из этого НЕ язык программирования?', 'HTTP', 'Python', 'Java', 'C++'] },
  { uz: ['Birlashgan Millatlar Tashkiloti qaysi yili tashkil topgan?', '1945', '1919', '1950', '1961'], ru: ['В каком году основана Организация Объединённых Наций?', '1945', '1919', '1950', '1961'] },
  { uz: ['Ikkinchi jahon urushi qaysi yili tugagan?', '1945', '1944', '1946', '1941'], ru: ['В каком году закончилась Вторая мировая война?', '1945', '1944', '1946', '1941'] },
  { uz: ['Temuriylar davlatining asoschisi kim?', 'Amir Temur', 'Shohruh', 'Mirzo Ulug\'bek', 'Bobur'], ru: ['Кто основал государство Тимуридов?', 'Амир Темур', 'Шахрух', 'Мирзо Улугбек', 'Бабур'] },
  { uz: ['Boburiylar imperiyasi qaysi hududda tashkil topgan?', 'Hindiston', 'Eron', 'Misr', 'Xitoy'], ru: ['Где была основана империя Бабуридов (Великих Моголов)?', 'В Индии', 'В Иране', 'В Египте', 'В Китае'] },
  { uz: ['Abu Rayhon Beruniy asosan qaysi soha olimi sifatida mashhur?', 'Ensiklopedist: astronomiya, geografiya, tarix', 'Faqat she\'riyat', 'Faqat tibbiyot', 'Faqat musiqa'], ru: ['Чем прежде всего известен Абу Райхан Беруни?', 'Энциклопедист: астрономия, география, история', 'Только поэзией', 'Только медициной', 'Только музыкой'] },
  { uz: ['Ahmad al-Farg\'oniy qaysi fan bilan mashhur?', 'Astronomiya', 'Tibbiyot', 'Huquq', 'Me\'morchilik'], ru: ['Какой наукой прославился Ахмад аль-Фергани?', 'Астрономией', 'Медициной', 'Правом', 'Архитектурой'] },
  { uz: ['Imom Buxoriyning eng mashhur asari qaysi?', 'Al-Jome\' as-sahih', 'Xamsa', 'Tib qonunlari', 'Boburnoma'], ru: ['Какое самое известное произведение имама аль-Бухари?', 'Аль-Джами ас-Сахих', 'Хамса', 'Канон врачебной науки', 'Бабур-наме'] },
  { uz: ['Yer atmosferasida eng ko\'p qaysi gaz bor?', 'Azot', 'Kislorod', 'Karbonat angidrid', 'Argon'], ru: ['Какого газа больше всего в атмосфере Земли?', 'Азота', 'Кислорода', 'Углекислого газа', 'Аргона'] },
  { uz: ['Fotosintez o\'simlik hujayrasining qaysi qismida boradi?', 'Xloroplastlarda', 'Mitoxondriyada', 'Yadroda', 'Vakuolada'], ru: ['Где в клетке растения идёт фотосинтез?', 'В хлоропластах', 'В митохондриях', 'В ядре', 'В вакуоли'] },
  { uz: ['Insulin qaysi organda ishlab chiqariladi?', 'Oshqozon osti bezida', 'Jigarda', 'Buyrakda', 'Qalqonsimon bezda'], ru: ['Где вырабатывается инсулин?', 'В поджелудочной железе', 'В печени', 'В почках', 'В щитовидной железе'] },
  { uz: ['Qon guruhlari tizimi qanday ataladi?', 'AB0', 'RGB', 'SI', 'DNK'], ru: ['Как называется система групп крови?', 'AB0', 'RGB', 'СИ', 'ДНК'] },
  { uz: ['Fibonachchi ketma-ketligida 8 dan keyingi son qaysi?', '13', '12', '16', '11'], ru: ['Какое число следует за 8 в последовательности Фибоначчи?', '13', '12', '16', '11'] },
  { uz: ['log₁₀(1000) nechaga teng?', '3', '10', '100', '30'], ru: ['Чему равен log₁₀(1000)?', '3', '10', '100', '30'] },
  { uz: ['sin 30° nechaga teng?', '1/2', '√3/2', '1', '0'], ru: ['Чему равен sin 30°?', '1/2', '√3/2', '1', '0'] },
  { uz: ['x² = 49 tenglamaning ildizlari qaysi?', '7 va −7', 'faqat 7', '49 va −49', '0 va 7'], ru: ['Какие корни у уравнения x² = 49?', '7 и −7', 'Только 7', '49 и −49', '0 и 7'] },
  { uz: ['5! (5 faktorial) nechaga teng?', '120', '25', '60', '720'], ru: ['Чему равно 5! (5 факториал)?', '120', '25', '60', '720'] },
  { uz: ['Hosila nimani ko\'rsatadi?', 'Funksiyaning o\'zgarish tezligini', 'Funksiya ostidagi yuzani', 'Funksiyaning eng katta qiymatini', 'Tenglamaning ildizini'], ru: ['Что показывает производная?', 'Скорость изменения функции', 'Площадь под графиком', 'Наибольшее значение функции', 'Корень уравнения'] },
  { uz: ['Markaziy bank odatda inflyatsiyani pasaytirish uchun nima qiladi?', 'Asosiy stavkani oshiradi', 'Ko\'proq pul bosadi', 'Soliqlarni bekor qiladi', 'Importni taqiqlaydi'], ru: ['Что обычно делает центральный банк, чтобы снизить инфляцию?', 'Повышает основную ставку', 'Печатает больше денег', 'Отменяет налоги', 'Запрещает импорт'] },
  { uz: ['Aksiya (share) nimani anglatadi?', 'Kompaniyadagi ulush', 'Bankdagi qarz', 'Davlat soligi', 'Sug\'urta polisi'], ru: ['Что означает акция?', 'Долю в компании', 'Долг в банке', 'Государственный налог', 'Страховой полис'] },
  { uz: ['O\'zbekistonda Oliy Majlis qanday tuzilgan?', 'Ikki palatali: Qonunchilik palatasi va Senat', 'Bir palatali', 'Uch palatali', 'Faqat Senatdan iborat'], ru: ['Как устроен Олий Мажлис Узбекистана?', 'Двухпалатный: Законодательная палата и Сенат', 'Однопалатный', 'Трёхпалатный', 'Только Сенат'] },
  { uz: ['Yevropa Ittifoqining umumiy valyutasi qaysi?', 'Yevro', 'Dollar', 'Funt sterling', 'Frank'], ru: ['Какая общая валюта Европейского союза?', 'Евро', 'Доллар', 'Фунт стерлингов', 'Франк'] },
  { uz: ['Mashhur "Mona Liza" kartinasining muallifi kim?', 'Leonardo da Vinchi', 'Mikelanjelo', 'Rafael', 'Van Gog'], ru: ['Кто автор картины «Мона Лиза»?', 'Леонардо да Винчи', 'Микеланджело', 'Рафаэль', 'Ван Гог'] }
];

// verbal logic: right answer first
const LOGIC = [
  { uz: ['Barcha talabalar kitob o\'qiydi. Ali talaba. Qaysi xulosa to\'g\'ri?', 'Ali kitob o\'qiydi', 'Ali kitob o\'qimaydi', 'Kitob o\'qiydiganlarning hammasi talaba', 'Hech qanday xulosa chiqmaydi'], ru: ['Все студенты читают книги. Али — студент. Какой вывод верен?', 'Али читает книги', 'Али не читает книги', 'Все, кто читает книги, — студенты', 'Вывод сделать нельзя'] },
  { uz: ['Ba\'zi shifokorlar sportchi. Barcha sportchilar erta turadi. Qaysi xulosa albatta to\'g\'ri?', 'Ba\'zi shifokorlar erta turadi', 'Barcha shifokorlar erta turadi', 'Hech bir shifokor erta turmaydi', 'Barcha erta turuvchilar shifokor'], ru: ['Некоторые врачи — спортсмены. Все спортсмены встают рано. Какой вывод обязательно верен?', 'Некоторые врачи встают рано', 'Все врачи встают рано', 'Ни один врач не встаёт рано', 'Все, кто встаёт рано, — врачи'] },
  { uz: ['Agar yomg\'ir yog\'sa, yo\'l ho\'l bo\'ladi. Yo\'l quruq. Demak…', 'Yomg\'ir yog\'magan', 'Yomg\'ir yog\'gan', 'Qor yoqqan', 'Xulosa chiqarib bo\'lmaydi'], ru: ['Если идёт дождь, дорога мокрая. Дорога сухая. Значит…', 'Дождя не было', 'Дождь был', 'Шёл снег', 'Вывод сделать нельзя'] },
  { uz: ['Agar yomg\'ir yog\'sa, yo\'l ho\'l bo\'ladi. Yo\'l ho\'l. Demak…', 'Aniq xulosa chiqarib bo\'lmaydi', 'Yomg\'ir yog\'gan', 'Yomg\'ir yog\'magan', 'Yo\'l doim ho\'l'], ru: ['Если идёт дождь, дорога мокрая. Дорога мокрая. Значит…', 'Точного вывода сделать нельзя', 'Дождь был', 'Дождя не было', 'Дорога всегда мокрая'] },
  { uz: ['Hech bir mushuk it emas. Barcha kuchukchalar it. Qaysi xulosa to\'g\'ri?', 'Hech bir kuchukcha mushuk emas', 'Ba\'zi kuchukchalar mushuk', 'Barcha itlar kuchukcha', 'Ba\'zi mushuklar kuchukcha'], ru: ['Ни одна кошка не собака. Все щенки — собаки. Какой вывод верен?', 'Ни один щенок не кошка', 'Некоторые щенки — кошки', 'Все собаки — щенки', 'Некоторые кошки — щенки'] },
  { uz: ['Qo\'l : qo\'lqop = oyoq : ?', 'Paypoq', 'Shlyapa', 'Barmoq', 'Shim'], ru: ['Рука : перчатка = нога : ?', 'Носок', 'Шляпа', 'Палец', 'Брюки'] },
  { uz: ['Shifokor : kasalxona = o\'qituvchi : ?', 'Maktab', 'Kitob', 'O\'quvchi', 'Dars'], ru: ['Врач : больница = учитель : ?', 'Школа', 'Книга', 'Ученик', 'Урок'] },
  { uz: ['Qaysi so\'z ortiqcha?', 'Stol', 'Olma', 'Nok', 'Uzum'], ru: ['Какое слово лишнее?', 'Стол', 'Яблоко', 'Груша', 'Виноград'] },
  { uz: ['Qaysi so\'z ortiqcha?', 'Kvadrat', 'Kub', 'Shar', 'Piramida'], ru: ['Какое слово лишнее?', 'Квадрат', 'Куб', 'Шар', 'Пирамида'] },
  { uz: ['Indinga (ertadan keyingi kun) shanba. Bugun qaysi kun?', 'Payshanba', 'Juma', 'Chorshanba', 'Yakshanba'], ru: ['Послезавтра будет суббота. Какой сегодня день?', 'Четверг', 'Пятница', 'Среда', 'Воскресенье'] },
  { uz: ['Bitta kartochkaning bir tomonida harf, boshqasida son bor. "Unli harf bo\'lsa, orqasida juft son" qoidasini tekshirish uchun A, K, 4, 7 kartochkalardan qaysilarini ag\'darish kerak?', 'A va 7', 'A va 4', 'Faqat A', 'K va 4'], ru: ['На карточках с одной стороны буква, с другой — число. Чтобы проверить правило «если гласная, то на обороте чётное», какие из A, K, 4, 7 надо перевернуть?', 'A и 7', 'A и 4', 'Только A', 'K и 4'] },
  { uz: ['Agar barcha A lar B bo\'lsa va ba\'zi B lar C bo\'lsa, qaysi biri albatta to\'g\'ri?', 'Hech qaysi xulosa albatta to\'g\'ri emas', 'Ba\'zi A lar C', 'Barcha C lar A', 'Hech bir A C emas'], ru: ['Если все A — это B, а некоторые B — это C, что обязательно верно?', 'Ничего из этого обязательно не следует', 'Некоторые A — это C', 'Все C — это A', 'Ни одно A не C'] }
];

module.exports = { ENGLISH, FACTS_U, LOGIC };
