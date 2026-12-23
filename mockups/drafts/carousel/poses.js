/* poses.js - кадры остановок кольца и полёт между ними.
   Единственный владелец: позы остановок кольца, чтение кадров владельца, кривые скорости
   и интерполяция позы по доле времени.

   Чего в модуле нет и не будет:
   - `fetch`. Файл `state/flight.json` читает сборщик (`pult.js`) и отдаёт сюда разобранным
     или текстом: `parseFlight(raw)`. Здесь только разбор и проверка, сети модуль не касается;
   - DOM, таймеров, `requestAnimationFrame`. Планировщик - в пилоте, кривые - тут;
   - отображения параметра кольца `p` в позу. Это `flight.js`, раздел 2.3 контракта:
     второй источник той же формулы разъехался бы с первым.

   Все числа и имена - из CONTRACT-carousel.md (разделы 2.1, 2.2, 2.3, 3, 6.3) и
   worklog-motion.md (разделы 1.5, 2.1, 2.3, 7). Термин кода - `stop`: в прошивке слово
   «зона» занято RF-адресом MiBoxer. В подписях владельца оно остаётся его словом, и
   интерфейсу запрещено его переписывать. */

/* Комната. Константа вывода, а не факт: настоящая геометрия приходит из `state/panels.json`
   через `pult.js`, и все функции, которым важны размеры, принимают `room` аргументом. */
export const ROOM_DEFAULT = { W: 320, L: 575, H: 250 };

/* Пять остановок кольца; порядок световых остановок принят ADR 0009 и не переигрывается:
   Зона прослушивания -> Телевизоры -> Бассловушки у входа -> Кондиционер -> Низ и правая.
   `groups` - номера по колонке `n` (1..7), как их видит владелец. `src_index` сюда не
   попадает никогда: у `WL` `n = 5`, а `src_index = 6`, и это разные числа.
   `spot` - только имя переменной цвета; цветов в этом модуле нет.
   `chip` - перекрёстная ссылка остановки: группа живёт в другой остановке, дублировать её
   строку запрещено (worklog-design-system, раздел 9).

   ОСТАНОВКИ-ПРИБОРЫ (19.09, просьба владельца «где подлёт к теликам и кондёру»). Кольцо
   выросло: за четырьмя световыми шли три приборные; с 21.09 приборных две, и они стоят
   между световыми. У приборной остановки `groups` пуст -
   прибор не группа света, и рисовать ему строки яркости нечем; вместо этого стоит `device`,
   имя прибора по колонке `n` из `state/panels.json`. Прилёт на такую остановку открывает
   карточку ПРИБОРА, а не карточку света (сборка, `refreshCard`).
   Порядок световых остановок не переигран: он принят ADR 0009. */
/* 🔴 КОЛЬЦО - ЭТО ПЯТЬ ЗОН ВЛАДЕЛЬЦА, А НЕ СЕМЬ ОСТАНОВОК КАНОНА (21.09).
   Он отснял в редакторе пять кадров и сказал: «это все нужные зоны которые я отснял».
   До этого в кольце стояло семь остановок, и три из них (Тосиба, Филипс, WLED) снимались
   ОДНИМ кадром «телевизоры», а Кондиционер совпал с Бассловушками у входа. Владелец 21.09:
   «wled и wled как будто дублируется и летят через начальную точку рядом с кондёром» - и
   на вопрос «как свести» выбрал «слить повторы в одну остановку».
   Цена названа ему и принята: у Тошибы с Филипсом и у WLED своей остановки больше нет.
   Пульт второго телевизора и лента вызываются тапом по ним в комнате (devices.js).

   ПОРЯДОК - ПО КОМНАТЕ, А НЕ ПО КАДРАМ. Владелец 21.09: «бассловушки должны быть между
   ТВ и кондиционером». Кадры в его файле лежат в порядке съёмки, и кольцо его не
   повторяет: у кольца свой порядок, и он про то, как комната обходится. */
export const STOPS = [
  /* 🔴 ЛЕНТА WLED ЖИВЁТ ЗДЕСЬ, И ЭТО НЕ ОГОВОРКА. Своей остановки у неё больше нет -
     владелец свёл кольцо к своим пяти зонам, - а настройка у ленты своя (вкл/выкл и
     яркость). Клик по ленте в комнате обязан открыть ИМЕННО её, а не чужой пульт:
     владелец 21.09: «сюда когда жмёшь, выезжает пульт ТВ, а должен настройка WLED».
     Полотно ленты стоит на той же левой стене, что и полотна зоны прослушивания, и
     живёт на её остановке - так строка ленты есть там, где её ищут. */
  { key: 'miboxer',         title: 'Зона прослушивания', groups: [1, 2, 3, 4, 5], spot: 'var(--c-g1)' },
  { key: 'televizory',      title: 'Телевизоры',         groups: [], device: 'Т1', spot: 'var(--c-g2)' },
  /* 🔴 БАССЛОВУШКИ - МЕЖДУ ТЕЛЕВИЗОРАМИ И КОНДИЦИОНЕРОМ, так велел владелец 21.09.
     Раньше порядок был подобран иначе: два его кадра совпадали по месту (Кондиционер и
     Бассловушки снимались из одной точки), и я разводил их, чтобы одинаковые виды не
     оказались соседями. Он переснял Бассловушки из другой точки - совпадения больше нет,
     и порядок можно ставить по смыслу комнаты, а не по технике. */
  { key: 'bass-u-vhoda',    title: 'Бассловушки у входа', groups: [7], spot: 'var(--c-g7)',
    /* Перекрёстная ссылка ведёт к пульту группы 6, а он живёт на остановке «Низ и правая».
       Её имя - слово владельца о стороне комнаты, и `safeChipText` (cards.js) глушит такое
       имя до штатного «к пульту»: пишем его явно, своих слов не добавляем. */
    chip: { group: 6, text: 'к пульту' } },
  { key: 'konditsioner',    title: 'Кондиционер',        groups: [], device: 'К',  spot: 'var(--c-g3)' },
  { key: 'zona-tv',         title: 'Зона TV',             groups: [6], spot: 'var(--c-g6)',
    also: ['зона тв'] },
];

/* Кольцо замкнуто, и длина его выводится из списка остановок: диаметр `floor(RING_LENGTH / 2)`
   свайпов, то есть худший путь до любой остановки. Число выводится из длины списка,
   в разметке не лежит. */
export const RING_LENGTH = STOPS.length;

/* Файл кадров владельца. Модуль его не читает: константа нужна сборщику, чтобы знать адрес.
   `FLIGHT_URL` - исходный файл `/1` (архив, единый на оба вида). С 25.09 кадры разведены на
   ДВА профиля: компьютер и iPhone настраиваются отдельно и живут в разных файлах. Позы в них
   хранятся УЖЕ в том виде, в каком показываются (композиция запечена в данные), поэтому ни
   карусель, ни редактор больше не досчитывают отход камеры на лету - профиль рисуется как есть. */
export const FLIGHT_URL = '/state/flight.json';
export const FLIGHT_PROFILES = Object.freeze(['desktop', 'iphone']);
export function flightUrl(profile) {
  return profile === 'iphone' ? '/state/flight-iphone.json' : '/state/flight-desktop.json';
}
/* Какой профиль показывает эту форму экрана. Портрет - телефон, иначе компьютер. Это НАСТРОЙКА,
   а не преобразование: профиль выбирается один раз при загрузке и не меняет чужие кадры. */
export function profileForViewport(width, height) {
  return Number(height) > Number(width) ? 'iphone' : 'desktop';
}
export const FLIGHT_SCHEMA = 'studio-pult/flight/1';

/* Длительность полёта - значение ползунка владельца из панели «Ракурсы» (`room-flight.js`),
   а не константа кода. Одно число на все полёты кольца, включая возврат. */
export const DEFAULT_MS = 900, MIN_MS = 200, MAX_MS = 2000;

/* Коробка полёта: обе крайние позы обрезаются в неё до старта, чтобы камера не прошла сквозь
   панель. 25 см по стенам перекрывает зазор панели у стола (22 см) с запасом 3 см,
   13 см по высоте - зазор потолочных панелей (10 см) плюс те же 3 см. */
export const FLIGHT_BOX = { x: 25, y: 25, z: 13 };

/* Сдвиг, ниже которого обрезка делается молча. Больше - шапка говорит, что кадр подтянут. */
export const BOX_NOTICE_CM = 5;

/* «Остановки совпали»: чистый доворот головы с места и чистый подъезд без поворота - честно
   разные виды, поэтому условие через «И», а не «ИЛИ». Оба числа - шаги самого редактора
   (`STEP = 20` см, поворот стрелками `10°`), то есть пара, которую редактор не считает
   перемещением, не считается и остановкой. */
export const DUP_EYE = 20;
export const DUP_AZ_DEG = 10;
export const DUP_AZ = DUP_AZ_DEG * Math.PI / 180;

/* Шумовой пол скорости: 50 px/с * 0.1747 = 8.7 px добавки, то есть меньше пути, которым жест
   вообще открывается (8 px). Ниже - палец стоящий, кривая выезжает из покоя. */
export const V_FLOOR = 50;

/* Кадры по умолчанию. Числа - столбец `y = 1/6` контракта (раздел 3.2), канонический:
   центр тяжести остановки стоит по центру кадра по горизонтали (`az`), а по вертикали -
   на верхней трети. `eye` - целые сантиметры, `az` и `el` - РАДИАНЫ: градусы в этих полях
   уедут в 57 раз и молча, потому что `validPose` проверяет только конечность числа.
   `el` посчитан под FOV 78° по вертикали (`room-baked.js`); смена FOV делает эти числа
   неверными (28.36° при 60°, 34.2° при 90°). Индекс массива = индекс остановки в `STOPS`. */
export const FOV_DEG = 78;
export const TILT_Y = 1 / 6;
export const DEFAULT_SHOTS = [
  { eye: [160, 515, 152], az: -1.5708, el: -0.5121 },   // Зона прослушивания
  /* Приборы: позы посчитаны ПО ГЕОМЕТРИИ `state/panels.json`, а не сняты владельцем -
     поэтому `provisional` у них стоит, и кадр обязан показываться плашкой. Тело прибора:
     Т1 лицом `L` (стена x = 0) на y 336..459, z 130..202; К лицом `B` (стена y = L)
     на x 220..290, z 210..240 (блок под потолком). Т2 там же на y 348..448, z 52..112 -
     своей остановки у него нет. `az` смотрит на стену прибора: `pi` - в минус X,
     `pi/2` - в плюс Y (room-baked.js). */
  { eye: [160, 397, 152], az:  3.1416, el: -0.1000 },   // Телевизоры: Т1 на левой стене
  { eye: [160,  60, 152], az:  1.5708, el: -0.5498 },   // Бассловушки у входа
  { eye: [255, 400, 152], az:  1.5708, el:  0.2500 },   // Кондиционер: К под потолком
  { eye: [ 60,  62, 152], az:  1.1530, el: -0.4016 },   // Низ и правая: полотна группы 6
];

/* Строка, которой модуль честно говорит: этот кадр не снят, а посчитан. Показывается плашкой
   (worklog-design-system, раздел 8), а не прячется. */
export const PROVISIONAL_NOTE = 'Кадр не снят: показана посчитанная поза, она временная.';

/* ---------------------------------------------------------------- позы */

function clamp(value, low, high) {
  return value < low ? low : (value > high ? high : value);
}

function clamp01(t) {
  return clamp(Number(t) || 0, 0, 1);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && isFinite(value);
}

/* Число или ноль. Нужно там, где поза может прийти битой: считать расстояние от `undefined`
   нельзя, а молча получить `NaN` и решить, что позы не совпали, - тем более. */
function num(value) {
  return isFiniteNumber(value) ? value : 0;
}

export function makePose(eye, az, el) {
  return { eye: [eye[0], eye[1], eye[2]], az: az, el: el };
}

export function copyPose(pose) {
  return pose ? makePose(pose.eye, pose.az, pose.el) : null;
}

/* Как `room-flight.js:57-62`: `eye` конечные и внутри комнаты, `az` и `el` конечные.
   Границы ракурса не проверяются намеренно - проверять «красиво ли видно» машина не умеет. */
export function validPose(pose, room) {
  const size = room || ROOM_DEFAULT;
  if (!pose || !Array.isArray(pose.eye) || pose.eye.length !== 3) return false;
  const limits = [size.W, size.L, size.H];
  for (let i = 0; i < 3; i++) {
    if (!isFiniteNumber(pose.eye[i]) || pose.eye[i] < 0 || pose.eye[i] > limits[i]) return false;
  }
  return isFiniteNumber(pose.az) && isFiniteNumber(pose.el);
}

/* Кратчайший угол из `from` в `to`, результат в (-pi, pi]. Форма та же, что в
   `room-flight.js:156`, но с поправкой на отрицательный остаток: у `%` в JS знак делимого,
   и на разнице в полный оборот прежняя запись давала -2pi вместо 0. */
export function shortest(from, to) {
  const twoPi = 2 * Math.PI;
  let delta = (to - from + Math.PI) % twoPi;
  if (delta < 0) delta += twoPi;
  return delta - Math.PI;
}

/* Имя контракта (раздел 2.2 `shots.js`). Одна реализация, два имени - не второй путь. */
export const shortestAngle = shortest;

/* Обрезка позы в коробку полёта. Возвращает новую позу и сдвиг в сантиметрах: исходная поза
   кадра не портится, врёт только обрезанная копия, и то на время полёта. */
export function clampBox(pose, room, box) {
  const size = room || ROOM_DEFAULT;
  const edge = box || FLIGHT_BOX;
  const low = [edge.x, edge.y, edge.z];
  const high = [size.W - edge.x, size.L - edge.y, size.H - edge.z];
  const eye = pose.eye.map(function (value, i) {
    return clamp(value, low[i], high[i]);
  });
  const moved = Math.sqrt(
    Math.pow(eye[0] - pose.eye[0], 2) +
    Math.pow(eye[1] - pose.eye[1], 2) +
    Math.pow(eye[2] - pose.eye[2], 2)
  );
  return { pose: { eye: eye, az: pose.az, el: pose.el }, moved: moved };
}

/* ---------------------------------------------------------------- похожесть поз */

/* Разбор «похожа ли поза на снятую». Возвращает не только ответ, но и два числа, из которых
   он получен, чтобы приёмка не пересчитывала формулу своей копией. */
export function matchOf(pose, shot, tol) {
  if (!pose || !shot) return null;
  const eyeTol = tol && isFiniteNumber(tol.eye) ? tol.eye : DUP_EYE;
  const azTol = tol && isFiniteNumber(tol.az) ? tol.az : DUP_AZ;
  const dEye = Math.sqrt(
    Math.pow(num(pose.eye[0]) - num(shot.eye[0]), 2) +
    Math.pow(num(pose.eye[1]) - num(shot.eye[1]), 2) +
    Math.pow(num(pose.eye[2]) - num(shot.eye[2]), 2)
  );
  const dAz = Math.abs(shortest(num(pose.az), num(shot.az)));
  return {
    same: dEye < eyeTol && dAz < azTol,
    dEye: dEye,
    dAz: dAz,
    dAzDeg: dAz * 180 / Math.PI,
    eyeTol: eyeTol,
    azTol: azTol,
  };
}

/* Главный вопрос модуля: стоит ли поза там, где снят кадр. Пара «поза - кадр», а не «кадр -
   кадр»: перехваченный полёт может встать между остановками, и это ровно тот случай,
   который надо отличить от прилёта. `el` в проверке не участвует намеренно: критерий
   из `worklog-motion.md` 2.3 назван по двум осям, третьей в нём нет. */
export function looksLikeShot(pose, shot, tol) {
  return matchOf(pose, shot, tol);
}

/* Тот же критерий, но для двух кадров: пара остановок, которую редактор не считает
   перемещением. Кольцо на такой паре не собирается (контракт 6.3, пункт 2). */
export function pairTooClose(a, b) {
  const match = matchOf(a, b);
  return !!(match && match.same);
}

/* ---------------------------------------------------------------- кривые и интерполяция */

/* Кривая из покоя: камера выезжает из покоя и приезжает в покой, между остановками она
   стоит. Дословно из `room-flight.js:172`. */
export function easeInOutCubic(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/* Кривая после броска: начальный наклон 3, то есть на шаге 195 px за 900 мс камера стартует
   со 650 px/с - середина между спокойной протяжкой (300) и фликом (1125). Нужна потому,
   что к моменту отпускания кадр уже едет за пальцем, и тормозить его в ноль перед
   полётом - видимый клевок после каждого флика. */
export function easeOutCubic(t) {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

/* Одна проверка обслуживает и «бросил», и «передумал»: возврат по построению случается
   только на низкой скорости, поэтому сам попадает в первую ветку. */
export function curveFor(velocity) {
  return Math.abs(Number(velocity) || 0) < V_FLOOR ? 'inout' : 'out';
}

export function easeFor(velocity) {
  return curveFor(velocity) === 'out' ? easeOutCubic : easeInOutCubic;
}

/* Линейная смесь двух поз по доле пути `t`. Азимут идёт кратчайшим углом: без этого полёт
   через границу -pi/pi разворачивал бы камеру на 359°. Это НЕ кривая: кривая ставится
   снаружи (`poseAt`), чтобы её можно было подменить, не трогая смесь. */
export function lerpPose(from, to, t) {
  const x = clamp01(t);
  return {
    eye: [
      from.eye[0] + (to.eye[0] - from.eye[0]) * x,
      from.eye[1] + (to.eye[1] - from.eye[1]) * x,
      from.eye[2] + (to.eye[2] - from.eye[2]) * x,
    ],
    az: from.az + shortest(from.az, to.az) * x,
    el: from.el + (to.el - from.el) * x,
  };
}

/* Поза по доле времени полёта: кривая выбирается по скорости пальца на отпускании,
   в px/с. При `|v| < 50` - выезд из покоя, иначе - продолжение движения.
   Ни длительность, ни расстояние в формулу не входят: длительность одна (`ring.ms`),
   а расстояние между соседями по кольцу одинаково по построению. */
export function poseAt(from, to, t, velocity) {
  return lerpPose(from, to, easeFor(velocity)(t));
}

/* ---------------------------------------------------------------- остановки */

export function normalizeTitle(text) {
  return String(text === undefined || text === null ? '' : text)
    .toLowerCase()
    .replace(/ё/g, 'е')
    /* Пробелы и дефисы - в один пробел. Дефисы заданы кодами: имя кадра владелец печатает
       руками, и туда попадает любой из шести знаков тире (2010..2015). */
    .replace(/[\s\u002d\u2010\u2011\u2012\u2013\u2014\u2015]+/g, ' ')
    .trim();
}

export function stopIndex(key) {
  for (let i = 0; i < STOPS.length; i++) {
    if (STOPS[i].key === key) return i;
  }
  return -1;
}

export function stopByKey(key) {
  const index = stopIndex(key);
  return index < 0 ? null : STOPS[index];
}

/* Заворот кольца. Краёв у замкнутого кольца нет, поэтому и резины на краях нет: `0.35`
   живёт на границе шага, а не на концах списка. */
export function ringStep(index, delta) {
  const n = RING_LENGTH;
  return ((index + delta) % n + n) % n;
}

/* Индекс остановки, которой принадлежит группа. У группы 6 две площадки: потолок у двери и
   ловушка в дверном углу, но остановка у неё одна - та, где живёт её строка. Вторая площадка
   даёт перекрёстную ссылку (`chip`), а не вторую строку. */
export function stopOfGroup(n) {
  for (let i = 0; i < STOPS.length; i++) {
    if (STOPS[i].groups.indexOf(n) >= 0) return i;
  }
  return -1;
}

export function stopGroups(index) {
  const stop = STOPS[index];
  return stop ? stop.groups.slice() : [];
}

/* ---------------------------------------------------------------- кадры по умолчанию */

/* Кадр остановки, посчитанный нами, а не снятый владельцем. Поле `provisional` - не
   украшение: пока оно `true`, кадр обязан показываться плашкой, а не комнатой. */
export function defaultShot(index) {
  const stop = STOPS[index];
  const shot = DEFAULT_SHOTS[index];
  if (!stop || !shot) return null;
  return {
    stopIndex: index,
    key: stop.key,
    title: stop.title,
    eye: shot.eye.slice(),
    az: shot.az,
    el: shot.el,
    shotTitle: stop.title,
    provisional: true,
    note: PROVISIONAL_NOTE,
  };
}

export function defaultShots() {
  const list = [];
  for (let i = 0; i < STOPS.length; i++) list.push(defaultShot(i));
  return list;
}

/* ---------------------------------------------------------------- файл кадров владельца */

function clampMs(value) {
  const ms = Number(value);
  if (!isFinite(ms) || ms <= 0) return DEFAULT_MS;
  return clamp(Math.round(ms), MIN_MS, MAX_MS);
}

/* Кадр приводится к пяти полям: `id`, `title`, `eye`, `az`, `el`. Остальное теряется -
   ровно как в `room-flight.js:263-267`. Привязку кадра к остановке здесь не хранить:
   она считается по имени, иначе разъедется с `flight.json`, где её нет. */
function normalizeShot(raw, index) {
  const shot = raw && typeof raw === 'object' ? raw : {};
  return {
    id: typeof shot.id === 'string' && shot.id ? shot.id : 'kadr-' + (index + 1),
    title: typeof shot.title === 'string' && shot.title ? shot.title : 'Кадр ' + (index + 1),
    eye: Array.isArray(shot.eye) ? shot.eye.slice(0, 3) : null,
    az: shot.az,
    el: shot.el,
  };
}

/* Разбор кадров владельца. `raw` - уже прочитанный текст или объект: сеть читает сборщик,
   этому модулю `fetch` запрещён. Границы комнаты здесь НЕ проверяются: форму проверяет
   `buildRing`, чтобы причина отказа жила в одном месте и попадала в `problems` по имени.
   Возвращает `{schema, updated, ms, shots, error}`; `error` - только про файл целиком. */
export function parseFlight(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) {
      return { schema: null, updated: '', ms: DEFAULT_MS, shots: [], error: null };
    }
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return { schema: null, updated: '', ms: DEFAULT_MS, shots: [],
        error: 'Файл кадров не разобран: ' + (err && err.message ? err.message : 'ошибка разбора') };
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { schema: null, updated: '', ms: DEFAULT_MS, shots: [],
      error: 'Файл кадров не объект: разбирать нечего' };
  }
  if (data.schema !== FLIGHT_SCHEMA) {
    return { schema: typeof data.schema === 'string' ? data.schema : null, updated: '',
      ms: DEFAULT_MS, shots: [],
      error: 'Схема файла кадров не та: ждём ' + FLIGHT_SCHEMA +
        ', в файле ' + (typeof data.schema === 'string' ? data.schema : 'схемы нет') };
  }
  const list = Array.isArray(data.shots) ? data.shots : [];
  return {
    schema: FLIGHT_SCHEMA,
    updated: typeof data.updated === 'string' ? data.updated : '',
    ms: clampMs(data.ms),
    shots: list.map(normalizeShot),
    error: null,
  };
}

/* Сборка кольца из кадров владельца.

   `allowDefaults` по умолчанию `false`, и это осознанно: контракт 6.1 требует, чтобы пустой
   `flight.json` ронял пульт в плоский список семи групп, а не в кольцо из выдуманных кадров.
   Сборщик, который хочет показать посчитанные кадры, зовёт `buildRing(flight, room, {
   allowDefaults: true })` - тогда не найденные остановки заполняются `defaultShot`, каждая
   получает `provisional: true`, а у кольца поднимается флаг `provisional`. Рисовать такое
   кольцо как комнату нельзя: это плашка, а не кадр.

   Коды `problems`: `no-shots`, `missing`, `duplicate`, `bad-pose`, `too-close`, `pulled-in`
   (контракт 2.2) плюс `provisional` - наш, он говорит ровно то, чего в списке контракта нет:
   кадр стоит, но временный.

   Два флага, и они разные:
   - `ok` - кольцо собрано из всех СНЯТЫХ кадров. Только он разрешает рисовать комнату;
   - `provisional` - все остановки на месте, но часть кадров посчитана нами. Кольцо с этим
     флагом показывается плашкой (контракт 6.1), а не комнатой. */
export function buildRing(flight, room, options) {
  const size = room || ROOM_DEFAULT;
  const opts = options || {};
  const allowDefaults = opts.allowDefaults === true;
  const data = flight && typeof flight === 'object' ? flight : { shots: [] };
  const ms = clampMs(data.ms);
  const shots = Array.isArray(data.shots) ? data.shots.slice() : [];
  const problems = [];
  const slots = STOPS.map(function () { return null; });

  if (data.error) {
    problems.push({ code: 'no-shots', text: 'Кадры зон не прочитаны: ' + data.error });
  } else if (!shots.length) {
    problems.push({ code: 'no-shots', text: 'Кадры зон не сняты' });
  }

  /* Сопоставление по нормализованному имени, а не по `id`: `id` - слаг имени, он нестабилен.
     Порядок - точное имя, затем `id` кадра, затем пусто (контракт 2.2). */
  const used = [];
  /* Кадр ищется по ТРЁМ именам: каноническое имя остановки, `id` кадра и `also` - подпись
     владельца. Первые два занимают кадр (второй остановке он уже не достанется), третий -
     нет: «телевизоры» у него один на две остановки. Возвращается номер и то, каким путём
     кадр найден: по псевдониму повтор разрешён, и об этом говорится словом. */
  function findShot(stop, byId) {
    const wanted = normalizeTitle(stop.title);
    for (let i = 0; i < shots.length; i++) {
      if (used.indexOf(i) >= 0) continue;
      const shot = shots[i];
      const candidate = byId ? normalizeTitle(shot.id) : normalizeTitle(shot.title);
      if (candidate === wanted) return { i: i, via: byId ? 'id' : 'title' };
    }
    const also = (Array.isArray(stop.also) ? stop.also : []).map(normalizeTitle);
    /* Псевдоним от `id` не зависит, и `used` в этом поиске не участвует: проход по `id`
       нашёл бы тот же кадр той же остановкой. Второго поиска нет - иначе причина отказа
       печатается дважды, а одна остановка выдаётся за две в `shared-shot`. */
    if (byId || !also.length) return null;
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i];
      if (also.indexOf(normalizeTitle(shot.title)) >= 0) return { i: i, via: 'also' };
    }
    return null;
  }

  const aliasUse = new Map();
  let provisional = false;
  for (let pass = 0; pass < 2; pass++) {
    for (let index = 0; index < STOPS.length; index++) {
      if (slots[index]) continue;
      const hit = findShot(STOPS[index], pass === 1);
      if (!hit) continue;
      const found = hit.i;
      const shot = shots[found];
      /* Кадр, взятый по псевдониму, НЕ занимается: им может быть снята и соседняя
         остановка. Кто именно им снят, видно в `aliasUse` - и только если таких
         остановок ДВЕ и больше, об этом говорится: у одной это просто её имя, которое
         владелец дал кадру сам. */
      if (hit.via === 'also') {
        if (!aliasUse.has(found)) aliasUse.set(found, []);
        aliasUse.get(found).push(STOPS[index].title);
      } else {
        used.push(found);
      }

      /* Второй кадр на то же имя: берём первый, но называем обоих. Выбор молча - это
         молчаливый отказ, а он тут запрещён. Имя сверяем с тем, которым кадр НАЙДЕН: у
         кадра по псевдониму каноническое имя остановки с его подписью не совпадает. */
      const wantedKey = hit.via === 'also'
        ? normalizeTitle(shot.title)
        : normalizeTitle(STOPS[index].title);
      const twins = [];
      for (let i = 0; i < shots.length; i++) {
        if (i === found || used.indexOf(i) >= 0) continue;
        if (normalizeTitle(shots[i].title) === wantedKey) twins.push(i);
      }
      if (twins.length) {
        twins.forEach(function (i) { used.push(i); });
        problems.push({ code: 'duplicate', text: 'Кадров «' + STOPS[index].title + '» ' +
          (twins.length + 1) + ': взят кадр ' + (found + 1) + ', пропущены ' +
          twins.map(function (i) { return i + 1; }).join(', ') });
      }

      if (!validPose(shot, size)) {
        problems.push({ code: 'bad-pose', text: 'Кадр «' + shot.title + '» вне комнаты: остановка «' +
          STOPS[index].title + '» считается не снятой' });
        continue;
      }

      const boxed = clampBox(shot, size);
      if (boxed.moved > BOX_NOTICE_CM) {
        problems.push({ code: 'pulled-in', text: 'Кадр «' + shot.title + '» стоял близко к стене: ' +
          'на полёте подтянут на ' + Math.round(boxed.moved) + ' см (остановка «' +
          STOPS[index].title + '»)' });
      }

      slots[index] = {
        stopIndex: index,
        key: STOPS[index].key,
        title: STOPS[index].title,
        eye: shot.eye.slice(),
        az: shot.az,
        el: shot.el,
        shotTitle: shot.title,
        provisional: false,
      };
    }
  }

  /* Один кадр на две остановки: владелец 21.09 снял «телевизоры» сразу для Тошибы и
     Филипса. Это не ошибка, но и не молчание: перелёт между такими остановками ничего
     не меняет, и об этом сказано одним предложением на кадр, а не по разу на остановку. */
  for (const [i, titles] of aliasUse) {
    if (titles.length < 2) continue;
    problems.push({ code: 'shared-shot', text: 'Кадр «' + shots[i].title + '» снят один на ' +
      titles.length + ' остановки: ' + titles.join(', ') });
  }

  /* Недобор называет ИМЕНА остановок, а не «кадров нет»: владелец должен прочитать
     инструкцию, а не загадку (контракт 6.2). */
  for (let index = 0; index < STOPS.length; index++) {
    if (slots[index]) continue;
    if (allowDefaults) {
      slots[index] = defaultShot(index);
      provisional = true;
      problems.push({ code: 'provisional', text: 'Остановка «' + STOPS[index].title +
        '»: ' + PROVISIONAL_NOTE });
    } else {
      problems.push({ code: 'missing', text: 'Нет кадра для остановки «' + STOPS[index].title + '»' });
    }
  }

  /* Совпавшая пара остановок: полёт между ними выглядит как «ничего не произошло», и
     владелец ищет баг в жесте. Об этом говорится СЛОВОМ, но кольцо на этом не встаёт.
     🔴 21.09 владелец записал кадр «телевизоры» сразу на две остановки: «телевизоры это
     и для филипса и для тошибы». Пара эта - соседняя и одинаковая по построению, и
     прежний запрет оставлял его без перелёта вовсе из-за того, что он и просил. Запрет
     снят; вместо него в задачах кольца лежит запись, а не молчание. */
  for (let index = 0; index < STOPS.length; index++) {
    const a = slots[index];
    const b = slots[ringStep(index, 1)];
    if (!a || !b || !pairTooClose(a, b)) continue;
    problems.push({ code: 'too-close', text: 'Остановки «' + a.title + '» и «' + b.title +
      '» показывают одно и то же место: перелёт между ними ничего не меняет' });
  }

  const complete = slots.every(function (slot) { return !!slot; });
  const blocked = false;
  return {
    ok: complete && !blocked && !provisional,
    provisional: complete && !!provisional,
    ms: ms,
    stops: slots,
    problems: problems,
  };
}

/* Итог модуля одной строкой - для шапки и плашки. Пустая строка значит «всё снято и собрано». */
export function ringSummary(ring) {
  if (!ring) return 'Кадры зон не собраны';
  if (ring.ok && !ring.provisional) return '';
  const lines = ring.problems.map(function (p) { return p.text; });
  return lines.length ? lines.join('. ') : 'Кадры зон не собраны';
}

export const POSE_MODULE_VERSION = '1.0.0';
