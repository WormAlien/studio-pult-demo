/* Комната на запечённых СЛОЯХ света. Three.js 0.180.0, локальный vendor (MIT).
 *
 * Свет здесь НЕ считается: он запечён в `baked/*.png` рейкастером
 * `tools/bake_light.py` отдельными слоями - база (окно, люстра, экраны) и по слою на
 * каждую группу света (ленты БЕЛЫМ светом). Рендер складывает слои и домножает
 * групповые на цвет и яркость группы, поэтому переключение группы в пульте
 * перекрашивает комнату без пересчёта: освещение остаётся ЗАПЕЧЁННЫМ.
 *
 *   линейная яркость кадра = base + сумма по включённым группам (цвет * яркость * слой)
 *   display = shoulder(srgb(линейная * exposure))
 *
 * Кривая кадра (экспозиция и колено) приезжает из `baked/index.json` - в атласах
 * лежит линейная яркость, а не готовый вид, иначе сумма слоёв не имела бы смысла.
 *
 * Координаты и камера - как в room-webgl.js, чтобы модуль можно было подменить один
 * на другой: сантиметры, Z вверх, az = atan2(y,x), el = наклон, зеркальная по
 * горизонтали проекция (владелец 16.09: «3д модель лево с право перепутана» - знак
 * сохранён намеренно, план и объём должны читаться одинаково).
 *
 * Публичный API тот же: update/render/resize/pick/surfacePoint/dispose/diagnostics,
 * плюс project(point) для проб.
 */
import * as THREE from './vendor/three.module.min.js';

const BAKED = new URL('./baked/', import.meta.url);
const finite = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const same = (a, b) => String(a) === String(b);
const vec = p => new THREE.Vector3(...p);
const DEFAULT_ROOM = { W: 320, L: 575, H: 250 };
const GROUP_IDS = [1, 2, 3, 4, 5, 6, 7];
/* Ореол вокруг полотна рисовать НЕ надо: лента стоит за полотном, свет обходит его по
   периметру и ложится на стену - это запечено в текстуру стены слоем группы
   (bake_light.py: edge_leak). Полотно на экране читается тёмной плитой на светящейся
   стене, как на фотографиях комнаты. */

/* Копия из room-webgl.js: раскладка панели и угловой ловушки. Держим у себя, чтобы
   модуль не тянул соседний файл (и работал, даже если его не раздаёт сервер). */
export function panelBounds(q, room = DEFAULT_ROOM) {
  const gap = finite(q.gap, 7), h = finite(q.h, 90), z = finite(q.zc, 205);
  if (q.pl === 'C') return [q.x0, q.x1, q.y0, q.y1, room.H - gap - 5, room.H - gap];
  if (q.pl === 'L') return [gap, gap + 8, q.a, q.b, z - h / 2, z + h / 2];
  return [room.W - gap - 8, room.W - gap, q.a, q.b, z - h / 2, z + h / 2];
}
export function trapCorners(b, room = DEFAULT_ROOM) {
  if (Array.isArray(b.a) && b.a.length === 4) return b.a.map(p => p.slice(0, 2));
  const k = clamp(Math.round(finite(b.c)), 0, 3), right = k % 2, rear = k > 1;
  const p = [right ? room.W : 0, rear ? room.L : 0];
  const u = [(right ? -1 : 1) / Math.SQRT2, (rear ? -1 : 1) / Math.SQRT2];
  const v = [u[0], -u[1]], s = finite(b.s, 54), t = finite(b.t, -4);
  const half = finite(b.len, 76) / 2, w = finite(b.wid, 20);
  return [[s, t - half], [s, t + half], [s + w, t + half], [s + w, t - half]]
    .map(([a, c]) => [p[0] + u[0] * a + v[0] * c, p[1] + u[1] * a + v[1] * c]);
}
/* В дампе сцены у устройств нет face/kind - они живут в pult.next.html. */
const DEVICE_TABLE = {
  'Т1': { kind: 'tv', face: 'L', wallOffset: 3 },
  'Т2': { kind: 'tv', face: 'L', wallOffset: 18 },
  'К': { kind: 'ac', face: 'B', wallOffset: 7 },
  'П': { kind: 'panel', face: 'B', wallOffset: 7 },
};
const deviceDepth = d => d.kind === 'ac' ? 20 : (d.kind === 'panel' ? 10 : 7);
/* В дампе сцены нет face/kind - добираем их из таблицы, не трогая объект вызывающего. */
const deviceSpec = d => ({ ...(DEVICE_TABLE[d && d.n] || {}), ...d });

/* Полоса вдоль корпуса устройства: у боковой стены это y, у окна и двери - x.
   Нужна для деталей кондиционера - створки, щели забора и глазка. */
function deviceStrip(fr, from, to, away, z0, z1) {
  const t = fr.at + fr.dir * away;
  const lo = Math.min(fr.at, t), hi = Math.max(fr.at, t);
  return fr.axis === 0 ? [lo, hi, from, to, z0, z1] : [from, to, lo, hi, z0, z1];
}
/* Проём под кондиционер: блок проходит сквозь полотно, и полотно в этом месте режется.
   В реальном времени это делал room-webgl.js, в запечённом виде деталь потерялась. */
function cutPort(bounds, plane, model) {
  return model.devices.reduce((parts, raw) => {
    const d = deviceSpec(raw);
    if (d.kind !== 'ac') return parts;
    const ac = deviceBounds(d, model.room);
    if (d.face !== plane) return parts;
    const y0 = ac[2] - 2, y1 = ac[3] + 2, z0 = ac[4] - 2, z1 = ac[5] + 2;
    return parts.flatMap(p => {
      if (y1 <= p[2] || y0 >= p[3] || z1 <= p[4] || z0 >= p[5]) return [p];
      const out = [];
      if (p[2] < y0) out.push([p[0], p[1], p[2], y0, p[4], p[5]]);
      if (y1 < p[3]) out.push([p[0], p[1], y1, p[3], p[4], p[5]]);
      const a = Math.max(p[2], y0), c = Math.min(p[3], y1);
      if (p[4] < z0) out.push([p[0], p[1], a, c, p[4], z0]);
      if (z1 < p[5]) out.push([p[0], p[1], a, c, z1, p[5]]);
      return out;
    });
  }, [bounds]);
}

function deviceBounds(d, room) {
  const o = finite(d.wallOffset, 7), t = deviceDepth(d);
  if (d.face === 'L') return [o, o + t, d.a, d.b, d.z0, d.z1];
  if (d.face === 'R') return [room.W - o - t, room.W - o, d.a, d.b, d.z0, d.z1];
  if (d.face === 'F') return [d.a, d.b, o, o + t, d.z0, d.z1];
  return [d.a, d.b, room.L - o - t, room.L - o, d.z0, d.z1];
}
function deviceFront(d, b) {
  if (d.face === 'L') return { axis: 0, at: b[1], dir: 1 };
  if (d.face === 'R') return { axis: 0, at: b[0], dir: -1 };
  if (d.face === 'F') return { axis: 1, at: b[3], dir: 1 };
  return { axis: 1, at: b[2], dir: -1 };
}
export async function createBakedRoomView(canvas, options = {}) {
  const quality = options?.quality === 'studio' ? 'studio' : 'legacy';
  if (!canvas || typeof canvas.getContext !== 'function') throw new TypeError('createBakedRoomView requires a canvas');
  const bakedUrl = options.bakedUrl ?? BAKED;
  const index = await fetch(new URL('index.json', bakedUrl).href)
    .then(response => {
      if (!response.ok) throw new Error(`baked/index.json: HTTP ${response.status}`);
      return response.json();
    });
  const bakedRoom = index.room || DEFAULT_ROOM;
  const tone = index.tone || {};
  const EXPOSURE = finite(tone.exposure, 1);
  const KNEE = finite(tone.knee, 0.7);
  const KNEE_SOFT = finite(tone.knee_soft, 0.2);
  const GAMMA = Math.max(1, finite(index.encoding && index.encoding.gamma, 2));
  const GAINS = (index.encoding && index.encoding.gains) || {};
  const surfaces = index.surfaces || [];
  const layers = index.layers || [];
  const layerById = new Map(layers.map(l => [String(l.id), l]));
  /* ЛЮСТРА - СВОЙ СЛОЙ, А НЕ ЧАСТЬ БАЗЫ. Пекарь кладёт её в слой `lu` белым светом,
     а цвет и яркость даёт рантайм - тем же приёмом, каким живут группы. Пока пульт
     люстру не передал, она горит так, как её снял пекарь: тёплым и в полную силу,
     то есть ровно как выглядела комната, пока её свет лежал в базе. */
  const LUSTRE_ID = 'lu';
  /* Два слоя люстры: `lu` - белый свет ВНИЗ, в комнату; `lc` - цвет на ПОТОЛОК, венчиком
     вокруг плафона. Владелец 21.09 показал снимком, что в цвете люстра светит на
     потолок, а белым на потолок не светит вовсе: режимы светят в РАЗНЫЕ стороны,
     поэтому и слоя два. Один слой имеет одно распределение, и развести их нечем. */
  const LUSTRE_UP_ID = 'lc';
  const LUSTRE_DEFAULT = (index.lustre && index.lustre.color) || '#ffebc6';
  const LUSTRE_OFF = '#787b81';
  /* Цвет тарелки люстры. Два состояния, и разница не в оттенке, а в том, падает ли на
     неё свет.
     🔴 Владелец 21.09: «когда режим цвет - сама люстра не должна гореть». В цвете свет
     уходит венчиком по потолку, на тарелку ничего не падает, и она обязана читаться
     тёмной - ровно как на его снимке, где синий венчик обходит тёмный плафон.
     Не белоснежный и в белом режиме: в комнате она светлая, но не светящаяся, и чистый
     #ffffff сделал бы её вторым источником. */
  const PLATE_LIT = '#dcdcd8';
  const PLATE_DARK = '#5f6368';
  const boxLin = new Map();
  for (const box of index.boxes || []) boxLin.set(`${box.kind}:${box.index}`, box.lin || {});

  const loader = new THREE.TextureLoader();
  const textures = {};
  const screens = new Map();
  async function setScreen(name,url) {
    const image=url?await loader.loadAsync(url):null;
    screens.get(name)?.value?.dispose();
    const slot=screens.get(name)??{value:null};
    slot.value=image; screens.set(name,slot);
    if (image) image.anisotropy=4;
  }
  await Promise.all(Object.entries(options.screenImages || {}).map(async ([name, url]) => {
    try {
      await setScreen(name,url);
    } catch { console.warn('Нет изображения для экрана', name); }
  }));
  await Promise.all(layers.map(async layer => {
    const atlasUrl = new URL(layer.file, bakedUrl);
    atlasUrl.searchParams.set('v', '2112g');
    const texture = await loader.loadAsync(atlasUrl.href);
    /* В атласе ЛИНЕЙНАЯ яркость в степенной гамме, а не готовый sRGB: three.js не
       должен её трогать, декод делает шейдер (pow(t, gamma)/gain). */
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;   /* мипмапы смешали бы соседние поверхности атласа */
    texture.needsUpdate = true;
    textures[String(layer.id)] = texture;
  }));
  const rectUv = (surfaceId, layerId) => {
    const surface = surfaces.find(s => s.id === surfaceId);
    const layer = layerById.get(String(layerId));
    const rect = surface && surface.rects && surface.rects[String(layerId)];
    const atlas = layer && layer.atlas;
    if (!rect || !atlas) return new THREE.Vector4(0, 0, 1, 1);
    const [x, y, w, h] = rect;
    const [W, H] = atlas;
    /* Прямоугольник лежит в пикселях картинки, начало - левый верх. У three.js с
       flipY=true v=1 - это строка 0 файла, поэтому верх тайла переезжает в v=1. */
    return new THREE.Vector4(x / W, (H - y - h) / H, w / W, h / H);
  };
  const gainOf = id => Math.max(1e-6, finite(GAINS[String(id)], 1));

  /* Кривая кадра - сохраняет соотношение каналов (оттенок и насыщенность цветных диодов)
     на ярких ореолах у белого потолка и кромках панелей: пик сжимается плавным линейным коленом
     ДО sRGB, поэтому насыщенный синий/голубой/красный свет не выбеливается по-канальным clamp(..., 1.0)! */
  const srgbEnc = x => x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  const shoulder = x => x > KNEE ? KNEE + KNEE_SOFT * (1 - Math.exp(-(x - KNEE) / KNEE_SOFT)) : x;
  const toneChannel = lin => clamp(shoulder(srgbEnc(clamp(lin * EXPOSURE, 0, 1))), 0, 1);
  function toneRgb(r, g, b, br = 0, bg = 0, bb = 0) {
    const lr = Math.max(0, r - br), lg = Math.max(0, g - bg), lb = Math.max(0, b - bb);
    const lPeak = Math.max(lr, lg, lb), lMin = Math.min(lr, lg, lb);
    const sat = lPeak > 1e-4 ? (lPeak - lMin) / lPeak : 0;
    const baseAtten = 1 / (1 + 2.8 * sat * lPeak * EXPOSURE);
    const er = br * baseAtten + lr, eg = bg * baseAtten + lg, eb = bb * baseAtten + lb;
    const peak = Math.max(er, eg, eb, 1e-6);
    const x = peak * EXPOSURE;
    const mappedPeak = x > 0.56 ? 0.56 + 0.44 * (1 - Math.exp(-(x - 0.56) / 0.44)) : x;
    const scale = mappedPeak / peak;
    return [
      clamp(shoulder(srgbEnc(clamp(er * scale, 0, 1))), 0, 1),
      clamp(shoulder(srgbEnc(clamp(eg * scale, 0, 1))), 0, 1),
      clamp(shoulder(srgbEnc(clamp(eb * scale, 0, 1))), 0, 1),
    ];
  }

  const transparent = options.transparent === true;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  /* Никакого тонмаппинга: кривая кадра применяется вручную (шейдер поверхностей) или
     числом (грани коробок), своя кривая сверху её сломает. */
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  if (!transparent) scene.background = new THREE.Color(options.background || '#0b0e13');
  const interiorCamera = new THREE.PerspectiveCamera(78, 1, 1, 4000);
  const overviewCamera = new THREE.OrthographicCamera(-500, 500, 500, -500, 1, 5000);
  let camera = interiorCamera;
  interiorCamera.up.set(0, 0, 1);
  overviewCamera.up.set(0, 0, 1);
  const root = new THREE.Group(), selection = new THREE.Group();
  scene.add(root, selection);

  /* --- рыбий глаз ----------------------------------------------------------
     Настройка живёт ЗДЕСЬ, а не в редакторе: объектив один на всех, и смотреть сквозь
     него может и редактор (снимая точки), и карусель (показывая комнату). Владелец
     21.09: «настройка рыбьего глаза для камеры в целом».

     Как это сделано: сцена рисуется в НЕВИДИМУЮ мишень, а на холст кладётся
     четырёхугольник во весь экран, который эту мишень читает С РАСШИРЕНИЕМ К КРАЮ -
     в середине кадра искажения нет, к краю оно растёт. Первый заход тянул в другую
     сторону (сжимал край), владелец 21.09 посмотрел и сказал: «в обратную сторону». Иначе никак: перспективная камера даёт прямые линии
     прямыми, а рыбий глаз - это как раз их искривление.
     `fisheye = 0` - обычный объектив, и тогда второго прохода нет вовсе: платить за
     настройку, которой не пользуются, незачем. */
  let fisheye = 0, cutaway = 0;
  const eyeTarget = new THREE.WebGLRenderTarget(1, 1);
  /* Сглаживание просим у САМОЙ мишени: холст создан с `antialias: true`, но на
     отрисовку в мишень это не распространяется, и без этой строки рёбра полотен
     становятся рваными, а средний цвет кадра уезжает. */
  eyeTarget.samples = 4;
  /* 🔴 КОДИРОВКА МИШЕНИ - КАК У ХОЛСТА, и это стоило перебора. Первый заход: мишень
     sRGB + шейдер без кодировки - кадр темнел (замерено 21.09: 40/49/65 против 48/64/91
     у прямой отрисовки); своя кодировка в шейдере - пересвечивал (80/96/121); чанк three
     `<colorspace_fragment>` - то же пересвечивание. Причина оказалась не в кривой, а в
     том, ЧЕМ класть кадр: четырёхугольник собран СЕТКОЙ и его вершины смещаются, а
     материал - родной `MeshBasicMaterial` с картинкой. Родной материал читает текстуру
     тем же правилом, каким она записана, поэтому кодировка сходится сама, без подбора. */
  /* Мишень отдаётся БЕЗ декодирования: в ней лежит готовый кадр, и материал
     четырёхугольника обязан положить его как есть. */
  eyeTarget.texture.colorSpace = THREE.SRGBColorSpace;
  const eyeScene = new THREE.Scene();
  const eyeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /* Линза - смещением вершин, а не правкой координат в шейдере: в середине кадра
     искажения нет, к краю оно растёт. */
  const eyeGeometry = new THREE.PlaneGeometry(2, 2, 48, 48);
  const eyeBase = Float32Array.from(eyeGeometry.attributes.position.array);
  /* 🔴 ШЕЙДЕР БЕЗ КОДИРОВКИ, и это здесь решающее. Замерено 21.09 по точке кадра:
     готовый кадр (171,193,207) превращался в (214,226,233) - ровно одно sRGB-кодирование
     поверх уже закодированного, сходится до единицы. Кодирует его three на выводе
     материала, и снять это можно только шейдером без его чанка кодировки: родной
     `MeshBasicMaterial` чанк несёт всегда. Поэтому кадр читается и кладётся ГЛАЗАМИ,
     без единого преобразования на пути. Геометрия (сетка и смещение вершин) остаётся
     прежней - линза от неё, а не от материала. */
  const eyeMaterial = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: eyeTarget.texture } },
    vertexShader: [
      'varying vec2 vUv;',
      'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D uTex; varying vec2 vUv;',
      'void main(){ gl_FragColor = texture2D(uTex, vUv); }',
    ].join('\n'),
    depthTest: false, depthWrite: false,
  });
  eyeScene.add(new THREE.Mesh(eyeGeometry, eyeMaterial));

  /* 🔴 ЯДРО ЛИНЗЫ ЖИВЁТ В ОДНОМ МЕСТЕ, и берут его оба конца пути. `setFisheye` кладёт
     тексел кадра в точку, отстоящую от середины в `k` раз; `project` обязан вернуть ту же
     долю холста, а не долю кадра. До 11.10 второй множитель не применялся, и пометка «не
     в кадре» судила кадр, которого на экране нет: на средних линиях нарисовано лишь
     |u| <= 0.632 (доли 0.184..0.816), а маркер принимал [0,1] - пятно, целиком ушедшее в
     полосу 0.816..1.0, оставалось без подписи. Обратный ход линзы (`unwarp`) выписан
     отдельно и справедливо: он решает то же уравнение относительно радиуса кадра, а не
     подставляет `k`. */
  function lensK(x, y) {
    const a = fisheye * 0.85;
    return (1 + a) / (1 + a * (x * x + y * y) / 2);
  }
  function setFisheye(value) {
    fisheye = clamp(finite(value, 0), 0, 1);
    /* 🔴 ПЕРВАЯ ПОЛОВИНА ДЕЛА - ОБЪЕКТИВ ШИРЕ, и без неё линза не работает.
       Бочка сама по себе только ПЕРЕКЛАДЫВАЕТ тот же кадр: чтобы середина выросла,
       край обязан ужаться, а ужимать было нечего - камера смотрела те же 78 градусов.
       Владелец 21.09 дважды сказал «не в ту сторону», и оба раза был прав: без
       расширения объектива получалось «приближено в середине», а не рыбий глаз.
       Теперь камера смотрит шире (до 132 градусов), и бочка раскладывает этот широкий
       кадр по прямоугольнику: середина почти как была, край поджат - то, что и делает
       короткофокусный объектив. */
    interiorCamera.fov = clamp(finite(pose?.fov, 78), 20, 140) + fisheye * 54;
    syncProjection();   /* она же возвращает зеркало проекции: оно поверх updateMatrix */
    const pos = eyeGeometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = eyeBase[i * 3], y = eyeBase[i * 3 + 1];
      /* Середина растёт, углы стоят на месте: без нормировки на углы четырёхугольник
         стягивался внутрь и по краям кадра оставалось чёрное поле (проверено снимком). */
      const k = lensK(x, y);
      pos.setXY(i, x * k, y * k);
    }
    pos.needsUpdate = true;
    eyeGeometry.computeBoundingSphere();
  }

  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const discGeometry = new THREE.CylinderGeometry(1, 1, 1, 64);
  const materials = new Map(), geometries = new Set(), objects = [], selectable = [];
  const cutawayMaterials = new Set();
  /* Грани коробок и кромки: их цвет пересчитывается при смене групп (свет запечён,
     но цвет группы - рантайм). */
  const litFaces = [];         // {material, lin}
  let lustreDisc = null, lustreMaterial = null;
  const surfaceUniforms = [];  // uniform'ы шейдеров поверхностей
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let disposed = false, width = 1, height = 1, buildKey = '', lightKey = '', selectionKey = '', builds = 0, frames = 0;
  /* Группы по умолчанию - из дампа сцены (index.json.groups): модуль, которого не
     дёргают через update({groups}), показывает комнату в том состоянии, в котором
     её снял пекарь. Пульт передаёт свои группы и перекрывает это. */
  let model = { room: { ...DEFAULT_ROOM }, panels: [], traps: [], devices: [], lustre: null, selected: null,
    neutral: false, groups: Array.isArray(index.groups) ? index.groups : [] };
  let pose = { eye: null, az: -Math.PI / 2, el: 0.03 };

  function assertLive() { if (disposed) throw new Error('Room view has been disposed'); }

  /* --- свет: состояние групп -> линейные множители -------------------------- */
  function groupState(n) {
    const g = model.groups.find(x => same(x.n, n));
    if (!g) return { on: false, tint: [0, 0, 0], br: 0, c: null };
    const on = Number(finite(g.on, 0)) > 0;
    const br = on ? clamp(finite(g.br ?? 255, 255) / 255, 0, 1) : 0;   /* br:null из JSON = 255 */
    const color = new THREE.Color().setStyle(g.c || '#ffffff');   /* рабочее пространство - линейное */
    return { on, br, c: g.c || '#ffffff', tint: [color.r * br, color.g * br, color.b * br] };
  }
  /* 🔴 НЕЙТРАЛЬНЫЙ СВЕТ ЗДЕСЬ БЫЛ ОБЪЯВЛЕН НЕПОДДЕРЖАННЫМ, и кнопка в редакторе от
     этого не работала: 16.09 редактор перешёл на запечённый свет, а кнопка осталась от
     расчётного (`room-webgl.js`), и в диагностике честно стояло `neutralIgnored: true`.
     Владелец 21.09: «сейчас кнопка нейтральный свет не работает» - верно, ей нечего было
     переключать.

     Смысл тот же, что был у расчётного: РАБОЧАЯ подсветка, при которой видно геометрию
     и полотна независимо от того, что горит сейчас. Поэтому в нейтральном режиме все
     семь групп дают ровный белый вклад целиком, а состояние `on`, яркость и цвет из
     модели не читаются вовсе - иначе это была бы не подсветка, а ещё одно показание. */
  const NEUTRAL_TINT = Object.freeze([1, 1, 1]);
  /* Люстра отвечает на два вопроса теми же словами, что и группа: горит ли и каким
     светом. `on: null` от пульта значит «неизвестно» - это НЕ «выключена»: чтения
     люстры у пульта нет, и рисовать её погасшей по незнанию значило бы утверждать
     то, чего никто не мерил. Поэтому неизвестность показывается как «как снята».
     Яркость приходит процентами (0..100), как её принимает прошивка
     (`/chandelier/set?bri=`), а не в шкале 0..255, которой живут группы. */
  function lustreState() {
    const l = model.lustre || {};
    const on = l.on === false ? false : true;
    /* Режим приходит снаружи ('white' или 'rgb'), а до первого нажатия его нет вовсе:
       комната показывает запечённое, то есть белый свет вниз, и цвет не выдумывает. */
    const rgb = on && l.mode === 'rgb';
    const zero = [0, 0, 0];
    if (model.neutral) {
      return { on: true, c: LUSTRE_DEFAULT, br: 1, rgb: false,
        tint: NEUTRAL_TINT, tintUp: zero };
    }
    const br = on ? clamp(finite(l.br ?? 100, 100) / 100, 0, 1) : 0;
    const hex = on ? (l.c || LUSTRE_DEFAULT) : '#000000';
    const color = new THREE.Color().setStyle(hex);
    const lit = [color.r * br, color.g * br, color.b * br];
    /* Белый уходит вниз, цвет - на потолок, и вместе они не горят: это разные команды
       прошивке (mode=white и mode=rgb). */
    return { on, c: hex, br, rgb, tint: rgb ? zero : lit, tintUp: rgb ? lit : zero };
  }
  function currentTints() {
    const out = {};
    if (model.neutral) {
      for (const n of GROUP_IDS) out[n] = NEUTRAL_TINT;
      out[LUSTRE_ID] = NEUTRAL_TINT;
      out[LUSTRE_UP_ID] = [0, 0, 0];
      return out;
    }
    for (const n of GROUP_IDS) out[n] = groupState(n).tint;
    const lu = lustreState();
    out[LUSTRE_ID] = lu.tint;
    out[LUSTRE_UP_ID] = lu.tintUp;
    return out;
  }

  /* Сложить слои и прогнать кривую с сохранением насыщенности цвета: то же, что делает шейдер поверхностей. */
  function faceDisplay(lin, tints, baseScale = 1) {
    const base = lin.base || [0, 0, 0];
    const br = base[0] * baseScale, bg = base[1] * baseScale, bb = base[2] * baseScale;
    let r = br, g = bg, b = bb;
    for (const n of GROUP_IDS) {
      const layer = lin[String(n)];
      if (!layer) continue;
      const t = tints[n];
      r += t[0] * layer[0]; g += t[1] * layer[1]; b += t[2] * layer[2];
    }
    for (const id of [LUSTRE_ID, LUSTRE_UP_ID]) {
      const layer = lin[id];
      if (!layer) continue;
      const t = tints[id];
      r += t[0] * layer[0]; g += t[1] * layer[1]; b += t[2] * layer[2];
    }
    return quality === 'studio' ? toneRgb(r, g, b, br, bg, bb) : [toneChannel(r), toneChannel(g), toneChannel(b)];
  }
  // Movable surfaces have no fixed lightmap. Share the live direct and bounce
  // exposure across all finishes, including cloned upholstery and cutaway faces.
  const bounce = {value:new THREE.Vector3()}, overhead = {value:new THREE.Vector3()};
  // 1D texture (64x1 RGBA) for high-res WLED strip gradient along the real
  // 3-panel path on wallL: left vertical (170cm) -> bottom horizontal loop (334cm) -> right vertical (170cm).
  const STRIP_TEX_W = 64;
  const stripTexData = new Uint8Array(STRIP_TEX_W * 4);
  const stripTexture = new THREE.DataTexture(stripTexData, STRIP_TEX_W, 1, THREE.RGBAFormat);
  stripTexture.magFilter = THREE.LinearFilter;
  stripTexture.minFilter = THREE.LinearFilter;
  stripTexture.wrapS = THREE.ClampToEdgeWrapping;
  stripTexture.wrapT = THREE.ClampToEdgeWrapping;
  stripTexture.needsUpdate = true;

  function applyLight(force = false) {
    const st = lustreState();
    const g5 = model.groups.find(g => same(g.n, 5));
    const key = JSON.stringify([model.neutral, model.ceilingMode || 0, model.groups.map(g => [g.n, g.c, g.on, g.br]),
      [st.on, st.c, st.br, st.rgb], g5?.bands, g5?.stripSamples]);
    if (!force && key === lightKey) return;
    lightKey = key;
    const tints = currentTints();
    const samples = !model.neutral && Array.isArray(g5?.stripSamples) && g5.stripSamples.length >= STRIP_TEX_W * 3
      ? g5.stripSamples : null;
    const bands = !model.neutral && g5?.bands;
    const power = groupState(5).br;
    // Перцептивный подъём видимости адресной ленты WLED: физические светодиоды на bri=40 (ночник)
    // уже дают отчётливый ореол на стене, тогда как линейное 40/255 ≈ 0.16 в тёмной сцене почти терялось.
    const stripVis = model.neutral ? 1 : (power > 0 ? Math.min(1, Math.pow(power, 0.62) * 1.18) : 0);
    if (samples) {
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < STRIP_TEX_W; i++) {
        const sr = samples[i * 3], sg = samples[i * 3 + 1], sb = samples[i * 3 + 2];
        r += sr; g += sg; b += sb;
        stripTexData[i * 4] = Math.round(clamp(sr, 0, 1) * 255);
        stripTexData[i * 4 + 1] = Math.round(clamp(sg, 0, 1) * 255);
        stripTexData[i * 4 + 2] = Math.round(clamp(sb, 0, 1) * 255);
        stripTexData[i * 4 + 3] = 255;
      }
      stripTexture.needsUpdate = true;
      tints[5] = [stripVis * r / STRIP_TEX_W, stripVis * g / STRIP_TEX_W, stripVis * b / STRIP_TEX_W];
    } else if (bands) {
      tints[5] = [0, 1, 2].map(i => stripVis * (bands[i] + bands[i + 3] + bands[i + 6]) / 3);
      for (let i = 0; i < STRIP_TEX_W; i++) {
        const t = i / (STRIP_TEX_W - 1);
        const seg = t < 0.5 ? 0 : 1;
        const f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        for (let c = 0; c < 3; c++) {
          const v = bands[seg * 3 + c] + (bands[(seg + 1) * 3 + c] - bands[seg * 3 + c]) * f;
          stripTexData[i * 4 + c] = Math.round(clamp(v, 0, 1) * 255);
        }
        stripTexData[i * 4 + 3] = 255;
      }
      stripTexture.needsUpdate = true;
    } else {
      const base5 = groupState(5).tint;
      const denom = power > 0.001 ? power : 1;
      const unit5 = [base5[0] / denom, base5[1] / denom, base5[2] / denom];
      if (!model.neutral) tints[5] = [unit5[0] * stripVis, unit5[1] * stripVis, unit5[2] * stripVis];
      for (let i = 0; i < STRIP_TEX_W; i++) {
        stripTexData[i * 4] = Math.round(clamp(unit5[0], 0, 1) * 255);
        stripTexData[i * 4 + 1] = Math.round(clamp(unit5[1], 0, 1) * 255);
        stripTexData[i * 4 + 2] = Math.round(clamp(unit5[2], 0, 1) * 255);
        stripTexData[i * 4 + 3] = 255;
      }
      stripTexture.needsUpdate = true;
    }
    const flat = [tints[1], tints[2], tints[3], tints[4], tints[5], tints[6], tints[7]];
    for (let i=0; i<3; i++) {
      const energy=flat.reduce((sum,t)=>sum+t[i],0)*.28 + tints[LUSTRE_UP_ID][i]*.65;
      bounce.value.setComponent(i, Math.sqrt(energy/(1+energy)));
      overhead.value.setComponent(i, Math.sqrt(tints[LUSTRE_ID][i]));
    }
    // One baked layer covers both the sofa wall and all three long clouds.
    const zone = model.groups.find(g=>same(g.n,6));
    const centre = !model.neutral && zone?.centreAccent
      ? new THREE.Color(zone.centreAccent).multiplyScalar(groupState(6).br).toArray() : flat[5];
    const accentTints = {...tints, 6:centre};
    // В base-атлас запечён дневной свет из окна на шторы/стены; масштабируем его
    // плавно по реальной энергии включённого света в комнате, чтобы и при полном
    // выключении, и в тусклом ночнике шторы и тарелка люстры не светились серым.
    const totalEnergy = model.neutral ? 1 : Math.min(1,
      flat.reduce((s, t) => s + (t[0] + t[1] + t[2]) / 3, 0) * 1.1 +
      ((tints[LUSTRE_ID][0] + tints[LUSTRE_ID][1] + tints[LUSTRE_ID][2]) / 3) * 1.4 +
      ((tints[LUSTRE_UP_ID][0] + tints[LUSTRE_UP_ID][1] + tints[LUSTRE_UP_ID][2]) / 3) * 1.2
    );
    const baseScale = model.neutral ? 1.0 : (0.025 + 0.975 * Math.pow(totalEnergy, 0.75));
    const cMode = Number(model.ceilingMode) || 0;
    // Для вариантов со светом потолка на стенах/кромке/ореоле:
    // зона над прослушкой = 3D-слой 3 (M2), зона над диваном = 3D-слой 6 (IR1), плюс цветной венчик люстры.
    const roofFront = flat[2]; // group 3 (y ~ 40..250)
    const roofBack = flat[5];  // group 6 (y ~ 260..560)
    const roofLu = [
      tints[LUSTRE_UP_ID][0] + tints[LUSTRE_ID][0] * 0.35,
      tints[LUSTRE_UP_ID][1] + tints[LUSTRE_ID][1] * 0.35,
      tints[LUSTRE_UP_ID][2] + tints[LUSTRE_ID][2] * 0.35,
    ];
    for (const u of surfaceUniforms) {
      if (u.uCentreTint) u.uCentreTint.value.fromArray(centre);
      if (u.uStripPower) u.uStripPower.value = stripVis;
      if (u.uBaseScale) u.uBaseScale.value = baseScale;
      if (u.uCeilingMode) u.uCeilingMode.value = cMode;
      if (u.uRoofTintFront) u.uRoofTintFront.value.set(roofFront[0], roofFront[1], roofFront[2]);
      if (u.uRoofTintBack) u.uRoofTintBack.value.set(roofBack[0], roofBack[1], roofBack[2]);
      if (u.uRoofTintLustre) u.uRoofTintLustre.value.set(roofLu[0], roofLu[1], roofLu[2]);
      if (u.uStrip) u.uStrip.value.forEach((v,i)=>bands?v.fromArray(bands,i*3).multiplyScalar(stripVis):v.fromArray(flat[4]));
      for (let i = 0; i < 7; i++) u[`uTint${i}`].value.set(flat[i][0], flat[i][1], flat[i][2]);
      u.uTintLu.value.set(tints[LUSTRE_ID][0], tints[LUSTRE_ID][1], tints[LUSTRE_ID][2]);
      u.uTintLc.value.set(tints[LUSTRE_UP_ID][0], tints[LUSTRE_UP_ID][1], tints[LUSTRE_UP_ID][2]);
    }
    /* Тарелка: светлая там, где на неё падает белый свет, и тёмная в цветном/выкл режиме. */
    if (lustreDisc) {
      const darkRaw = displayColor(PLATE_DARK), lit = displayColor(PLATE_LIT);
      const ambientFactor = model.neutral ? 1 : (0.14 + 0.86 * Math.min(1, totalEnergy * 1.35));
      const dark = darkRaw.map(v => v * ambientFactor);
      const level = st.on && !st.rgb ? Math.sqrt(st.br) : 0;
      lustreDisc.uColor.value.setRGB(...dark.map((v,i) => v + (lit[i]-v)*level));
    }
    for (const item of litFaces) {
      const c = faceDisplay(item.lin, item.centre ? accentTints : tints, baseScale);
      item.material.uniforms.uColor.value.setRGB(c[0], c[1], c[2]);
    }
  }

  /* --- материалы ------------------------------------------------------------ */
  /* Response to baked color only, with world-centimetre scale and filtered weave.
     No runtime light sources, new textures or extra sRGB transfer. */
  const detailVertex = quality === 'studio' ? 'varying vec3 vWorld; varying vec3 vLocal; varying vec3 vFaceNormal;' : '';
  const detailPosition = quality === 'studio' ? 'vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vLocal = position; vFaceNormal = normal;' : '';
  const detailShader = quality === 'studio' ? `
    #define HAS_STUDIO_WORLD 1
    ${detailVertex}
    uniform float uDetailKind; uniform float uEdgeRadius; uniform vec3 uBoxSize;
    uniform vec3 uRoom;
    float grain(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
      float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
      float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
      float d = fract(sin(dot(i + vec2(1.0), vec2(127.1, 311.7))) * 43758.5453);
      return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
    }
    vec3 materialResponse(vec3 c) {
      vec3 n = abs(normalize(cross(dFdx(vWorld), dFdy(vWorld))));
      vec2 p = n.z > max(n.x,n.y) ? vWorld.xy : (n.x > n.y ? vWorld.yz : vWorld.xz);
      float response = 1.0;
      if (uDetailKind == 1.0) {
        vec2 weave = p * 4.8;
        vec2 fade = vec2(1.0) - smoothstep(vec2(0.15), vec2(0.8), fwidth(weave));
        vec2 threads = cos(weave * 6.2831853) * fade;
        response = 1.03 + 0.055 * threads.x * threads.y + 0.075 * (grain(p * 0.7) - 0.5);
        // Soft nap catches grazing views, with a darker stitched return.
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float grazing = 1.0 - abs(dot(n, viewDir));
        response += 0.24 * grazing * grazing;
        response *= 0.88 + 0.12 * smoothstep(0.0, 28.0, vWorld.z);
      } else if (uDetailKind == 2.0) {
        response = 0.987 + 0.022 * (grain(p * 0.22) - 0.5);
        // Lime paint, timber skirting and a stepped white ceiling profile.
        float z = vWorld.z, top = uRoom.z - z;
        float aa = max(0.15, fwidth(z));
        float skirt = 1.0 - smoothstep(7.0 - aa, 7.0 + aa, z);
        float cap = 1.0 - smoothstep(4.5 - aa, 4.5 + aa, top);
        c *= mix(vec3(1.0), vec3(0.64,0.43,0.29), skirt);
        response *= 0.78 + 0.22 * smoothstep(0.0, 24.0, z);
        response += 0.12 * cap - 0.24 * (1.0 - smoothstep(0.0, 1.1 + aa, abs(top - 5.0)));
        response += 0.15 * (1.0 - smoothstep(0.0, 0.7 + aa, abs(z - 7.0)));
      } else if (uDetailKind == 4.0 || uDetailKind == 5.0) {
        vec2 d = min(vWorld.xy, uRoom.xy - vWorld.xy);
        float border = min(d.x,d.y);
        response = 0.74 + 0.26 * smoothstep(0.0, 16.0, border);
        if (uDetailKind == 5.0) {
          response += 0.035 * (grain(p * 0.32) - 0.5);
          response += 0.18 * (1.0 - smoothstep(2.0, 4.0, border));
        } else {
          // Секция паркета пола студии (размер плашки 9.5 см × 96 см, палубная разбежка со сдвигом
          // и микрофаской 4V по всем 4 сторонам каждой плашки + продольные волокна и вариация ламелей):
          const vec2 plank = vec2(9.5, 96.0); // World cm: 9.5 см ширина (9 см 5 мм) × 96 см длина.
          float row = floor(p.x / plank.x);
          float stagger = fract(row * 0.381966 + 0.23 * grain(vec2(row * 1.37, 2.7))) * plank.y;
          vec2 cell = vec2(p.x, p.y + stagger);
          vec2 id = floor(cell / plank);
          vec2 local = fract(cell / plank);
          vec2 distCm = min(local, vec2(1.0) - local) * plank;
          vec2 aa = max(fwidth(p), vec2(0.065));
          // Чёткая микрофаска 4V (~0.24 см по длинной кромке и ~0.30 см по торцу 96 см) с защитой от муара вдалеке:
          float grooveX = 1.0 - smoothstep(0.04, 0.24 + aa.x * 0.85, distCm.x);
          float grooveY = 1.0 - smoothstep(0.05, 0.32 + aa.y * 0.85, distCm.y);
          grooveX *= clamp(0.62 / max(aa.x, 0.08), 0.22, 1.0);
          grooveY *= clamp(0.85 / max(aa.y, 0.08), 0.22, 1.0);
          float bevelHi = (1.0 - smoothstep(0.20, 0.55 + aa.x, distCm.x)) * 0.045;
          float seam = max(grooveX, grooveY * 1.08);
          // Индивидуальный тон каждой плашки 96×9.5 см + продольные волокна дуба/ясеня:
          float h1 = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453) - 0.5;
          float h2 = fract(sin(dot(id, vec2(269.5, 183.3))) * 43758.5453) - 0.5;
          float fadeGrain = 1.0 - smoothstep(0.22, 0.95, aa.x);
          float wave = p.x * 2.3 + 1.45 * grain(vec2(p.x * 0.24 + h1 * 11.0, p.y * 0.042 + h2 * 19.0));
          float fiber = (0.65 * sin(7.5 * wave) + 0.35 * sin(19.0 * wave + h2 * 6.0)) * fadeGrain;
          float pore = (grain(vec2(p.x * 1.6 + id.x * 3.1, p.y * 0.22 + id.y * 5.7)) - 0.5) * fadeGrain;
          response *= 0.98 + 0.21 * h1 + 0.055 * fiber + 0.045 * pore + bevelHi - 0.42 * seam;
          c *= vec3(1.07 + 0.04 * h2, 0.98, 0.89 - 0.03 * h2);
        }
      } else if (uDetailKind == 6.0) {
        // Fold occlusion is interpolated from the drape mesh, not a light source.
        float hem = min(vWorld.z - 2.0, uRoom.z - 8.0 - vWorld.z);
        response = vFaceNormal.x * (0.75 + 0.25 * smoothstep(0.0, 12.0, hem));
        response *= 1.0 - 0.11 * (1.0 - smoothstep(0.0, 0.8 + fwidth(hem), abs(hem - 5.0)));
        c = mix(c, vec3(dot(c,vec3(0.25,0.65,0.10))), 0.32);
      } else if (uDetailKind == 3.0) {
        float board = floor(p.x / 16.0);
        vec2 cell = vec2(p.x / 16.0, (p.y + mod(board, 3.0) * 57.0) / 170.0);
        vec2 seam = min(fract(cell), 1.0 - fract(cell));
        vec2 aa = max(fwidth(cell), vec2(0.0001));
        float joint = min(smoothstep(0.002, 0.002 + aa.x, seam.x), smoothstep(0.001, 0.001 + aa.y, seam.y));
        response = (0.96 + 0.045 * grain(vec2(p.x * 0.8, p.y * 0.025)) + 0.018 * (grain(vec2(board, 0.0)) - 0.5)) * mix(0.85, 1.0, joint);
      }
      if (uEdgeRadius > 0.0) {
        vec3 distances = (vec3(0.5) - abs(vLocal)) * uBoxSize;
        vec3 face = abs(vFaceNormal);
        float edge = face.x > 0.5 ? min(distances.y, distances.z) : (face.y > 0.5 ? min(distances.x, distances.z) : min(distances.x, distances.y));
        float rim = 1.0 - smoothstep(0.0, uEdgeRadius + fwidth(edge), edge);
        response *= 1.0 - rim * 0.14;
      }
      return c * response;
    }` : '';
  const detailApply = quality === 'studio' ? 'materialResponse' : '';
  function detailUniforms(kind = 0, size = [1, 1, 1], edge = 0) {
    return quality === 'studio' ? {
      uRoom: { value: new THREE.Vector3(model.room.W, model.room.L, model.room.H) },
      uDetailKind: { value: kind }, uBoxSize: { value: new THREE.Vector3(...size) }, uEdgeRadius: { value: edge },
    } : {};
  }
  /* Шейдер поверхности: base-атлас, семь групповых и слой люстры, каждый со своим
     гейном кодировки. Сэмплеры перечислены поимённо (индексация массивов сэмплеров
     в GLSL ES ограничена), поэтому исходник собирается строкой. */
  function surfaceMaterial(id, finish = id) {
    const key = `s:${finish}`;
    if (materials.has(key)) return materials.get(key);
    const uniforms = {
      uBase: { value: textures.base || null },
      uRect: { value: rectUv(id, 'base') },
      uGroupRect: { value: rectUv(id, '1') },
      uGainBase: { value: gainOf('base') },
      uBaseScale: { value: 1 },
      uCeilingMode: { value: 0 },
      uCeilingCutaway: { value: 0 },
      uWallBounce: { value: id.startsWith('wall') ? 1 : 0 },
      uIsWall: { value: id.startsWith('wall') ? 1 : 0 },
      uRoofTintFront: { value: new THREE.Vector3(0, 0, 0) },
      uRoofTintBack: { value: new THREE.Vector3(0, 0, 0) },
      uRoofTintLustre: { value: new THREE.Vector3(0, 0, 0) },
      uGainGroup: { value: gainOf('1') },
      uExposure: { value: EXPOSURE },
      uKnee: { value: KNEE },
      uKneeSoft: { value: KNEE_SOFT },
      uGamma: { value: GAMMA },
      uOpacity: { value: 1 },
      ...detailUniforms(({floor:4, ceiling:5, curtain:6})[finish] ?? 2),
    };
    let uniformsSrc = '', decodeSrc = '';
    uniformsSrc += 'uniform sampler2D uBase; uniform vec4 uRect; uniform vec4 uGroupRect;\n';
    uniformsSrc += 'uniform float uGainBase; uniform float uBaseScale; uniform float uCeilingMode; uniform float uCeilingCutaway; uniform float uWallBounce; uniform float uGainGroup; uniform float uGamma;\n';
    uniformsSrc += 'uniform vec3 uRoofTintFront; uniform vec3 uRoofTintBack; uniform vec3 uRoofTintLustre;\n';
    decodeSrc += '  vec4 bt = texture2D(uBase, uRect.xy + vUv * uRect.zw);\n';
    decodeSrc += '  vec3 baseLin = vec3(dec(bt.r, uGainBase), dec(bt.g, uGainBase), dec(bt.b, uGainBase)) * uBaseScale;\n';
    decodeSrc += '  vec3 lin = baseLin;\n';
    for (let i = 0; i < 7; i++) {
      uniforms[`uTint${i}`] = { value: new THREE.Vector3(0, 0, 0) };
      uniforms[`uG${i}`] = { value: textures[String(i + 1)] || null };
      uniforms[`uGain${i}`] = { value: gainOf(String(i + 1)) };
      uniformsSrc += `uniform sampler2D uG${i}; uniform vec3 uTint${i}; uniform float uGain${i};\n`;
      decodeSrc += `  vec4 t${i} = texture2D(uG${i}, uGroupRect.xy + vUv * uGroupRect.zw);\n`;
      let tint = `uTint${i}`;
      if(i===4 && quality==='studio') {
        // Group 5: 64-bucket WLED strip texture along the real 3-panel path on wallL.
        uniforms.uStrip={value:[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()]};
        uniforms.uStripTex={value:stripTexture};
        uniforms.uStripPower={value:1};
        uniformsSrc+='uniform vec3 uStrip[3]; uniform sampler2D uStripTex; uniform float uStripPower;\n';
        uniformsSrc+='vec3 sampleWled(vec3 w) {\n';
        uniformsSrc+='  float uL = clamp((217.0 - w.z) / 170.0, 0.0, 1.0) * 0.28;\n';
        uniformsSrc+='  float dL = length(vec2(w.y - 305.0, w.z - clamp(w.z, 47.0, 217.0)));\n';
        uniformsSrc+='  float uM = 0.28 + clamp((w.y - 346.0) / 103.0, 0.0, 1.0) * 0.44;\n';
        uniformsSrc+='  float dM = length(vec2(w.y - clamp(w.y, 346.0, 449.0), w.z - 68.0));\n';
        uniformsSrc+='  float uR = 0.72 + clamp((w.z - 44.0) / 170.0, 0.0, 1.0) * 0.28;\n';
        uniformsSrc+='  float dR = length(vec2(w.y - 491.0, w.z - clamp(w.z, 44.0, 214.0)));\n';
        uniformsSrc+='  float wL = 1.0 / (dL * dL + 90.0);\n';
        uniformsSrc+='  float wM = 1.0 / (dM * dM + 90.0);\n';
        uniformsSrc+='  float wR = 1.0 / (dR * dR + 90.0);\n';
        uniformsSrc+='  vec3 cL = texture2D(uStripTex, vec2(uL, 0.5)).rgb;\n';
        uniformsSrc+='  vec3 cM = texture2D(uStripTex, vec2(uM, 0.5)).rgb;\n';
        uniformsSrc+='  vec3 cR = texture2D(uStripTex, vec2(uR, 0.5)).rgb;\n';
        uniformsSrc+='  return (cL * wL + cM * wM + cR * wR) / (wL + wM + wR);\n';
        uniformsSrc+='}\n';
        tint=`(sampleWled(vWorld) * uStripPower)`;
      }
      if (i===5 && id==='ceiling' && quality==='studio') {
        uniforms.uCentreTint = {value:new THREE.Vector3()};
        uniformsSrc += 'uniform vec3 uCentreTint;\n';
        tint = `mix(uTint5, uCentreTint, (1.0-smoothstep(32.0,59.0,abs(vWorld.x-uRoom.x*.5)))
          * smoothstep(293.0,337.0,vWorld.y))`;
      }
      decodeSrc += `  lin += ${tint} * vec3(dec(t${i}.r, uGain${i}), dec(t${i}.g, uGain${i}), dec(t${i}.b, uGain${i}));\n`;
    }
    /* Слой люстры - тем же прямоугольником атласа, что и группы: пекарь раскладывает
       все небазовые слои одной сеткой, поэтому второй `rect` не нужен. Атласа нет
       (старый прогон печи) - сэмплер берёт единицу, вклад нулевой. */
    uniforms.uTintLu = { value: new THREE.Vector3(0, 0, 0) };
    uniforms.uLu = { value: textures[LUSTRE_ID] || null };
    uniforms.uGainLu = { value: gainOf(LUSTRE_ID) };
    uniformsSrc += 'uniform sampler2D uLu; uniform vec3 uTintLu; uniform float uGainLu;\n';
    decodeSrc += '  vec4 tlu = texture2D(uLu, uGroupRect.xy + vUv * uGroupRect.zw);\n';
    decodeSrc += '  lin += uTintLu * vec3(dec(tlu.r, uGainLu), dec(tlu.g, uGainLu), dec(tlu.b, uGainLu));\n';
    /* Второй слой люстры - цветной венчик на потолке. */
    uniforms.uTintLc = { value: new THREE.Vector3(0, 0, 0) };
    uniforms.uLc = { value: textures[LUSTRE_UP_ID] || null };
    uniforms.uGainLc = { value: gainOf(LUSTRE_UP_ID) };
    uniformsSrc += 'uniform sampler2D uLc; uniform vec3 uTintLc; uniform float uGainLc;\n';
    decodeSrc += '  vec4 tlc = texture2D(uLc, uGroupRect.xy + vUv * uGroupRect.zw);\n';
    decodeSrc += '  lin += uTintLc * vec3(dec(tlc.r, uGainLc), dec(tlc.g, uGainLc), dec(tlc.b, uGainLc));\n';
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; ${detailVertex}
        void main() { vUv = uv; ${detailPosition} gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp float;
        varying vec2 vUv;
        uniform float uExposure; uniform float uKnee; uniform float uKneeSoft; uniform float uOpacity;
        ${uniformsSrc}
        ${detailShader}
        float dec(float t, float g) { return pow(max(t, 0.0), uGamma) / g; }
        float srgbEnc(float x) { return x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1.0 / 2.4) - 0.055; }
        float shoulder(float x) {
          float o = max(x - uKnee, 0.0);
          return x > uKnee ? uKnee + uKneeSoft * (1.0 - exp(-o / uKneeSoft)) : x;
        }
        void main() {
          ${decodeSrc}
          float finalAlpha = uOpacity;
          #ifdef HAS_STUDIO_WORLD
            if (uWallBounce > 0.001) {
              float yMix = smoothstep(185.0, 315.0, vWorld.y);
              float luBell = exp(-pow((vWorld.y - uRoom.y * 0.5) / 120.0, 2.0));
              vec3 roofCol = mix(uRoofTintFront, uRoofTintBack, yMix) + uRoofTintLustre * luBell;
              if (abs(uCeilingMode - 1.0) < 0.2) {
                float topBand = smoothstep(uRoom.z - 92.0, uRoom.z, vWorld.z);
                lin += roofCol * (topBand * 1.35 * uWallBounce);
              } else if (abs(uCeilingMode - 3.0) < 0.2) {
                float rimBand = smoothstep(uRoom.z - 16.0, uRoom.z - 1.0, vWorld.z);
                float haloBand = smoothstep(uRoom.z - 52.0, uRoom.z, vWorld.z);
                lin += roofCol * ((rimBand * 2.4 + haloBand * 0.55) * uWallBounce);
              }
            }
            if (uCeilingCutaway > 0.001) {
              vec3 lightOnly = max(vec3(0.0), lin - baseLin);
              float loPeak = max(lightOnly.r, max(lightOnly.g, lightOnly.b));
              float loScaled = loPeak * uExposure * 1.45;
              float loMapped = loScaled > 0.56 ? 0.56 + 0.44 * (1.0 - exp(-(loScaled - 0.56) / 0.44)) : loScaled;
              vec3 loNorm = lightOnly * (loMapped / max(loPeak, 1e-5));
              vec3 encL = vec3(srgbEnc(clamp(loNorm.r, 0.0, 1.0)),
                               srgbEnc(clamp(loNorm.g, 0.0, 1.0)),
                               srgbEnc(clamp(loNorm.b, 0.0, 1.0)));
              float eL = max(encL.r, max(encL.g, encL.b));
              if (abs(uCeilingMode - 2.0) < 0.2) {
                vec2 bd2 = min(vWorld.xy, uRoom.xy - vWorld.xy);
                float softEdge = smoothstep(0.0, 26.0, min(bd2.x, bd2.y));
                lin = mix(lin, lightOnly * 0.92, uCeilingCutaway);
                baseLin = mix(baseLin, vec3(0.0), uCeilingCutaway);
                float glowA = clamp(pow(eL, 1.45) * 0.16 * softEdge, 0.0, 0.16);
                finalAlpha = mix(1.0, glowA, uCeilingCutaway);
              } else if (abs(uCeilingMode - 4.0) < 0.2) {
                lin = mix(lin, baseLin * 0.30 + lightOnly * 2.2, uCeilingCutaway);
                float finalizeA = clamp(0.22 + pow(eL, 0.75) * 0.66, 0.0, 0.88);
                finalAlpha = mix(1.0, finalizeA, uCeilingCutaway);
              } else if (abs(uCeilingMode - 5.0) < 0.2) {
                vec2 bd = min(vWorld.xy, uRoom.xy - vWorld.xy);
                float border = min(bd.x, bd.y);
                float ring = 1.0 - smoothstep(18.0, 82.0, border);
                lin = mix(lin, lightOnly * 2.5, uCeilingCutaway);
                baseLin = mix(baseLin, vec3(0.0), uCeilingCutaway);
                finalAlpha = mix(1.0, ring * clamp(0.15 + pow(eL, 0.7) * 0.82, 0.0, 0.92), uCeilingCutaway);
              }
            }
            // Сохранение чистого цвета (синего/голубого/красного) на белом потолке и в ярких ореолах:
            // вместо по-канального clamp(lin * uExposure, 0, 1) (который клипует и G, и B в 1.0 и превращает
            // синий свет на белом потолке в белёсо-голубой!) сжимаем общий пик яркости с сохранением пропорций R:G:B.
            vec3 colLight = max(vec3(0.0), lin - baseLin);
            float cPeak = max(colLight.r, max(colLight.g, colLight.b));
            float cMin  = min(colLight.r, min(colLight.g, colLight.b));
            float cSat  = cPeak > 1e-4 ? (cPeak - cMin) / cPeak : 0.0;
            float baseAtten = 1.0 / (1.0 + 2.8 * cSat * cPeak * uExposure);
            vec3 effLin = baseLin * baseAtten + colLight;
            float linPeak = max(max(effLin.r, effLin.g), max(effLin.b, 1e-5));
            float xExp = linPeak * uExposure;
            float mappedPeak = xExp > 0.56 ? 0.56 + 0.44 * (1.0 - exp(-(xExp - 0.56) / 0.44)) : xExp;
            vec3 scaledLin = effLin * (mappedPeak / linPeak);
            vec3 c = vec3(srgbEnc(clamp(scaledLin.r, 0.0, 1.0)),
                          srgbEnc(clamp(scaledLin.g, 0.0, 1.0)),
                          srgbEnc(clamp(scaledLin.b, 0.0, 1.0)));
          #else
            vec3 c = vec3(srgbEnc(clamp(lin.r * uExposure, 0.0, 1.0)),
                          srgbEnc(clamp(lin.g * uExposure, 0.0, 1.0)),
                          srgbEnc(clamp(lin.b * uExposure, 0.0, 1.0)));
          #endif
          gl_FragColor = vec4(${detailApply}(vec3(shoulder(c.r), shoulder(c.g), shoulder(c.b))), finalAlpha);
        }`,
      side: THREE.DoubleSide,
    });
    materials.set(key, material);
    surfaceUniforms.push(uniforms);
    return material;
  }
  /* 🔴 ПЛОСКИЙ МАТЕРИАЛ СВОЙ, А НЕ `MeshBasicMaterial`, и это лечит разъезд цвета на линзе.
     Кодировку в sRGB у материалов three делает САМ three - и делает её ТОЛЬКО при выводе
     на холст. Через мишень (рыбий глаз) кадр идёт без неё, и всё, что нарисовано
     материалом three, уезжало в мишень РАСКОДИРОВАННЫМ: замерено 21.09 - грань панели
     (18,42,88) превращалась в (2,6,25), то есть ровно в своё линейное значение, тогда как
     поверхности не менялись вовсе (их рисует свой шейдер, одинаковый в обоих путях).
     Здесь цвет выводится ГОТОВЫМ - тем же правилом, что у поверхностей, - и обе дороги
     дают одно и то же. Приёмка: снимки с проходом и без совпадают попиксельно. */
  function flatMaterial(display, kind = 0, size = [1, 1, 1], edge = 0) {
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: display ? new THREE.Color(display[0], display[1], display[2])
                                            : new THREE.Color(0, 0, 0) }, uOpacity: { value: 1 }, ...detailUniforms(kind, size, edge) },
      vertexShader: `${detailVertex} void main(){
        ${detailPosition}
        vec4 local = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * local;
      }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; ${detailShader} void main(){ gl_FragColor = vec4(${detailApply}(uColor), uOpacity); }`,
      side: THREE.DoubleSide,
    });
  }
  /* Цвет в display-шкале: `setStyle` по умолчанию переводит в линейную, а материал
     поверхностей выводит готовую, поэтому возвращаем обратно - иначе плоские
     поверхности потемнели бы вдвое. */
  function displayColor(hex) {
    const c = new THREE.Color().setStyle(hex).convertLinearToSRGB();
    return [c.r, c.g, c.b];
  }
  function flat(hex) {
    const key = `f:${hex}`;
    if (!materials.has(key)) {
      const m=flatMaterial(displayColor(hex));
      if (options.furniture) {
        const {W,L,H}=model.room;
        Object.assign(m.uniforms,{uBounce:bounce,uOverhead:overhead});
        const vary='varying vec3 vN; varying vec3 vP;\n';
        m.vertexShader=vary+m.vertexShader.replace('gl_Position = projectionMatrix',`
          vN=normalize(normalMatrix*normal);
          vP=(modelMatrix*local).xyz;
          gl_Position = projectionMatrix`);
        m.fragmentShader=vary+`uniform vec3 uBounce, uOverhead;
          vec3 reflected(vec3 albedo){
            vec3 n=normalize(vN);
            vec3 light=normalize(mat3(viewMatrix)*(vec3(${W/2},${L/2},${H})-vP));
            vec3 up=mat3(viewMatrix)*vec3(0.,0.,1.);
            float diffuse=max(0.,dot(n,light));
            float sky=.75+.24*dot(n,up);
            vec3 exposure=uBounce*sky+uOverhead*(.22+.65*diffuse);
            vec3 eye=normalize(mat3(viewMatrix)*(cameraPosition-vP));
            float rim=pow(max(0.,1.-abs(dot(n,eye))),3.);
            float gloss=pow(max(0.,dot(n,normalize(eye+light))),24.);
            // Keep fine black hardware legible under saturated side lights.
            // Derive fill from live energy so powering off still darkens the room.
            float energy=min(1.,max(exposure.r,max(exposure.g,exposure.b)));
            vec3 fill=mix(min(exposure,vec3(1.04)),vec3(energy),.38);
            float bevel=.12*rim+.085*gloss+.035*diffuse;
            return albedo*(vec3(.048,.052,.068)+fill)
              +bevel*energy+.045*gloss*uOverhead;
          }\n`+m.fragmentShader.replace('(uColor)','(reflected(uColor))');
      }
      materials.set(key,m);
    }
    return materials.get(key);
  }
  function addMesh(geometry, material, hit = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.hit = hit;
    root.add(mesh); objects.push(mesh);
    if (hit) selectable.push(mesh);
    return mesh;
  }
  /* Четырёхугольник поверхности: углы в мировых сантиметрах и uv ровно по краям -
   та же раскладка, что у пекаря (u вдоль оси u, v вдоль оси v, строка 0 файла = v=1). */
  function quad(points, material, hit = null) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometries.add(geometry);
    return addMesh(geometry, material, hit);
  }
  function box(bounds, material, hit = null) {
    if (!bounds.every(Number.isFinite)) return null;
    const mesh = addMesh(boxGeometry, material, hit);
    mesh.position.set((bounds[0] + bounds[1]) / 2, (bounds[2] + bounds[3]) / 2, (bounds[4] + bounds[5]) / 2);
    mesh.scale.set(Math.max(0.03, Math.abs(bounds[1] - bounds[0])), Math.max(0.03, Math.abs(bounds[3] - bounds[2])),
      Math.max(0.03, Math.abs(bounds[5] - bounds[4])));
    return mesh;
  }
  /* Коробка, грани которой красятся запечённой по слоям яркостью (index.json: lin). */
  function bakedBox(bounds, name, hit = null) {
    if (!bounds.every(Number.isFinite)) return null;
    const lin = boxLin.get(name) || {};
    const size = [bounds[1] - bounds[0], bounds[3] - bounds[2], bounds[5] - bounds[4]].map(Math.abs);
    const fabric = name.startsWith('panel:') || (hit?.kind === 'device' && deviceSpec(model.devices[hit.index]).kind === 'panel');
    const slots = [0, 1, 2, 3, 4, 5].map(slot => {
      const material = flatMaterial(null, fabric ? 1 : (name.startsWith('desk:') ? 3 : 0), size, Math.min(fabric ? 0.65 : 0.35, Math.min(...size) * 0.15));
      const per = {};
      for (const key of ['base', ...GROUP_IDS.map(String), LUSTRE_ID, LUSTRE_UP_ID]) {
        const v = (lin[key] || [])[slot] || [0, 0, 0];
        per[key] = [v[0], v[1], v[2]];
      }
      const panel = hit?.kind==='panel' && model.panels[hit.index];
      const centre = panel?.pl==='C' && panel.g===6 && panel.x0<model.room.W/2 && panel.x1>model.room.W/2;
      litFaces.push({ material, lin: per, centre });
      materials.set(`b:${name}:${slot}`, material);
      return material;
    });
    const mesh = addMesh(boxGeometry, slots, hit);
    mesh.position.set((bounds[0] + bounds[1]) / 2, (bounds[2] + bounds[3]) / 2, (bounds[4] + bounds[5]) / 2);
    mesh.scale.set(Math.max(0.03, Math.abs(bounds[1] - bounds[0])), Math.max(0.03, Math.abs(bounds[3] - bounds[2])),
      Math.max(0.03, Math.abs(bounds[5] - bounds[4])));
    return mesh;
  }
  // Draw the image and bezel in the same fragment. No depth competition
  // between a front plate and a decal, even far from the camera.
  function displayFace(material,id,width,height,frame,axis,powered=true) {
    if (!screens.has(id)) screens.set(id,{value:null});
    const slot=screens.get(id);
    const power=typeof powered==='function'?powered:()=>powered;
    material.uniforms.uImage=slot;
    material.uniforms.uPanel={value:new THREE.Vector3(width,height,frame)};
    /* Питание экрана - живой uniform, а не константа шейдера: переключение
       питания перерисовывает кадр, не пересобирая комнату и не компилируя
       шейдеры заново. */
    material.uniforms.uPowered={get value(){return power()?1:0;}};
    material.vertexShader=`varying vec2 vPanel; void main(){
      vPanel=${axis===0?'vec2(1.-uv.y,1.-uv.x)':axis===2?'vec2(1.-uv.x,uv.y)':'vec2(uv.x,1.-uv.y)'};
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
    material.fragmentShader=`uniform sampler2D uImage; uniform vec3 uPanel,uColor;
      uniform float uOpacity,uPowered; varying vec2 vPanel;
      void main(){
        vec2 size=uPanel.xy-2.*uPanel.z;
        vec2 p=(vPanel-.5)*uPanel.xy;
        vec2 photo=vec2(textureSize(uImage,0));
        vec2 fit=photo*${axis>=1?'max':'min'}(size.x/photo.x,size.y/photo.y);
        vec2 st=p/max(fit,vec2(.01))+.5;
        vec3 img=texture2D(uImage,st,.18).rgb;
        if (uPowered < .5) { fit=size; img=vec3(.025,.038,.052); }${
          id==='Т2' ? ' else if (photo.x <= 1.) { fit=size; img=vec3(.105,.19,.25)+.06*vPanel.y; }' : ''}
        vec2 edge=(.5*min(fit,size)-abs(p))/max(fwidth(p),vec2(.001));
        float mask=clamp(min(edge.x,edge.y)+.5,0.,1.);
        gl_FragColor=vec4(mix(uColor,img,mask),uOpacity);
      }`;
    return material;
  }
  function monitor(mesh,width,height,kind='pc',faceSlot=2,screenId='pc',frame=1) {
    const powered = typeof kind === 'boolean' ? kind : () => {
      const st = model.monitors || options.monitors;
      if (!st) return true;
      if (kind === 'benq') return st.benq !== false;
      if (kind === 'asus') return st.asus !== false;
      if (kind === 'rpi') return st.rpi !== false;
      return st.on !== false;
    };
    const panel=displayFace(flatMaterial(displayColor('#101622')),screenId,width,height,frame,faceSlot===3?2:1,powered);
    materials.set(`screen:${kind}:${width}:${faceSlot}`,panel);
    // A planar front, not the rounded shell's generated UVs.
    mesh.geometry=boxGeometry; mesh.scale.set(width,3,height);
    mesh.material=Array(6).fill(mesh.material); mesh.material[faceSlot]=panel;
  }
  // Carrier: свет сквозь пластик, без отдельной плоскости и рамки.
  function carrierDisplay(material, index, front) {
    const horizontal = front.axis === 0 ? 'vLocal.y' : 'vLocal.x';
    // Both room cameras mirror projection X to match the floor plan.
    const sign = front.axis === 0 ? -front.dir : front.dir;
    material.uniforms.uTemperature = {get value() {
      const ac = model.devices[index];
      return ac.powered && ac.led ? ac.temperature : 0;
    }};
    material.fragmentShader = `uniform vec3 uColor; uniform float uOpacity;
      uniform int uTemperature;
      ${detailShader}
      // Bits: top, upper right, lower right, bottom, lower left, upper left, middle.
      const int digits[10] = int[10](63,6,91,79,102,109,125,7,127,111);
      float bar(vec2 p) { return length(vec2(max(abs(p.x)-.15,0.),p.y)); }
      void main(){
        vec3 plastic = ${detailApply}(uColor);
        vec2 p = vec2(${sign}.0 * ${horizontal} * uBoxSize.${front.axis===0?'y':'x'} / uBoxSize.z, vLocal.z-.12) / .16;
        float aa = max(.012, .55*length(fwidth(p)));
        if (uTemperature > 0 && max(abs(p.x),abs(p.y)) < 1.) {
          int mask = digits[p.x < 0. ? uTemperature/10 : uTemperature%10];
          p.x += p.x < 0. ? .31 : -.31;
          float d = 1.;
          if ((mask & 1)!=0) d=min(d,bar(p-vec2(0.,.44)));
          if ((mask & 2)!=0) d=min(d,bar(p.yx-vec2(.22,.22)));
          if ((mask & 4)!=0) d=min(d,bar(p.yx-vec2(-.22,.22)));
          if ((mask & 8)!=0) d=min(d,bar(p+vec2(0.,.44)));
          if ((mask & 16)!=0) d=min(d,bar(p.yx+vec2(.22,.22)));
          if ((mask & 32)!=0) d=min(d,bar(p.yx+vec2(-.22,.22)));
          if ((mask & 64)!=0) d=min(d,bar(p));
          float led = 1.-smoothstep(.053-aa,.053+aa,d);
          plastic=mix(plastic,vec3(1.),min(1.,led+.34*exp(-12.*d)));
        }
        gl_FragColor=vec4(plastic,uOpacity);
      }`;
  }
  function clearGeometry() {
    for (const child of [...selection.children]) { child.geometry.dispose(); child.material.dispose(); selection.remove(child); }
    selectionKey = '';
    cutawayMaterials.forEach(m => m.dispose()); cutawayMaterials.clear();
    if (lustreMaterial) lustreMaterial.dispose();
    lustreMaterial = null; lustreDisc = null;
    for (const mesh of objects) if (mesh.isInstancedMesh) mesh.dispose();
    root.clear(); objects.length = 0; selectable.length = 0;
    litFaces.length = 0;
    /* surfaceUniforms НЕ чистим: материалы поверхностей живут весь срок модуля, и
       список униформов наполняется один раз вместе с ними. */
    for (const [key, material] of materials) {
      if (key.startsWith('b:') || key.startsWith('screen:')) { material.dispose(); materials.delete(key); }
    }
    geometries.forEach(g => g.dispose()); geometries.clear();
  }
  // One indexed cloth surface. Sample the front-wall bake continuously across
  // the folds; leave the left jamb and sill exposed. No separate pick target.
  function curtain({W,H}) {
    const positions = [], shade = [], uv = [], indices = [];
    const columns = 160, rows = 8;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      for (let i = 0; i <= columns; i++) {
        const u = i / columns;
        const phase = u * 38 * Math.PI + 0.62 * Math.sin(31*u + t) + 0.48 * Math.sin(13*u - 3*t);
        const fold = Math.cos(phase);
        const x = W/2 + (u-.5)*(180+7*(1-t));
        const y = 18 + (4.8 - t) * fold + Math.sin(2*phase) * 0.85;
        const z = 2 + (H-10)*t + (1-t)*0.65*fold;
        positions.push(x,y,z);
        shade.push(0.79 + 0.17*fold + 0.08*Math.sin(phase),0,0);
        uv.push(x/W,z/H);
        if (i && j) {
          const k = j*(columns+1)+i, a = k-columns-2;
          indices.push(a,k-1,k, a,k,a+1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(shade,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(indices);
    geometries.add(g);
    addMesh(g,surfaceMaterial('wallF','curtain'));
    box([W/2-97,W/2+97,15,21,H-8,H-5],flat('#777980'));
  }

  // Two wall-to-wall lines support both short clouds from below (photo 18).
  function deskCables(W, bottom, far) {
    const radius=.24;
    // Reflect a broad light strip along the cylinder, even without an environment map.
    const silver=flatMaterial(displayColor('#62686f'));
    materials.set('b:desk-cable',silver);
    Object.assign(silver.uniforms,{uBounce:bounce,uOverhead:overhead});
    silver.vertexShader=`varying vec3 vNormal, vEye;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vNormal=normalMatrix*normal;
        vEye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`;
    silver.fragmentShader=`varying vec3 vNormal, vEye;
      uniform vec3 uColor, uBounce, uOverhead;
      uniform float uOpacity;
      void main(){
        vec3 n=normalize(vNormal), eye=normalize(vEye);
        float band=dot(reflect(-eye,n),vec3(0.,.6,.8));
        float shine=pow(max(0.,band),8.);
        float edge=pow(1.-clamp(dot(n,eye),0.,1.),3.);
        vec3 light=uBounce+.45*uOverhead;
        float energy=min(1.,max(light.r,max(light.g,light.b)));
        vec3 tint=mix(vec3(energy),min(light,vec3(1.)),.055);
        vec3 steel=uColor*(.78+.18*band)+vec3(.24*shine+.14*edge);
        gl_FragColor=vec4(steel*(.055+tint),uOpacity);
      }`;
    function fit(g,colour,x,y,z) {
      geometries.add(g);
      const mesh=addMesh(g,typeof colour==='string'?flat(colour):colour);
      mesh.position.set(x,y,z);
      mesh.userData.shellTrim='ceiling';
      mesh.userData.cutaway=true;
      mesh.raycast=()=>{};
      return mesh;
    }
    // End each cable at the outer rim, not in the empty middle of the eye.
    const end=12+.59;
    const cable=new THREE.CylinderGeometry(radius,radius,W-2*end,10).rotateZ(Math.PI/2);
    const eye=new THREE.TorusGeometry(1,.19,6,20).rotateX(Math.PI/2);
    const stem=new THREE.CylinderGeometry(.29,.29,2,8).rotateZ(Math.PI/2);
    const turns=Array.from({length:121},(_,i)=>new THREE.Vector3(3.5+i*7.5/120,
      .58*Math.sin(i*Math.PI/4),.58*Math.cos(i*Math.PI/4)));
    const coil=new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(3,0,0),...turns,new THREE.Vector3(12-.59,0,0)
    ]),244,.13,6,false);
    for(const y of [far,far+68]) {
      const z=bottom-radius;
      fit(cable,silver,W/2,y,z).name='desk-cable';
      for(const s of [1,-1]) {
        const wall=s===1?0:W;
        fit(stem,'#88888a',wall+s,y,z);
        fit(eye,'#88888a',wall+2*s,y,z);
        fit(coil,'#a5a5a8',wall,y,z).scale.x=s;
        fit(eye,'#67676b',wall+12*s,y,z).scale.setScalar(.59);
      }
    }
  }

  function hangers({H,W}) {
    const rods = [];
    const desk=model.panels.find(p=>p.pl==='C' && p.g===3);
    const side=model.panels.find(p=>p.pl==='R' && p.g===4 && desk && p.a>=desk.y0 && p.a<=desk.y1-68);
    if (desk) deskCables(W,panelBounds(desk,model.room)[4],side?.a??(desk.y0+desk.y1-68)/2);
    for (const p of model.panels) if (p.pl === 'C') {
      if (p.g===3) continue;
      const [x0,x1,y0,y1,,top] = panelBounds(p,model.room);
      if (top >= H) continue;
      for (const x of [x0+7,x1-7]) for (const y of [y0+12,y1-12]) {
        rods.push(new THREE.Matrix4().makeScale(0.65,0.65,H-top).setPosition(x,y,(H+top)/2));
      }
    }
    if (!rods.length) return;
    const mesh = new THREE.InstancedMesh(boxGeometry,flat('#656771'),rods.length);
    rods.forEach((matrix,i) => mesh.setMatrixAt(i,matrix));
    mesh.userData.shellTrim = 'ceiling';
    mesh.userData.cutaway = true;
    root.add(mesh); objects.push(mesh);
  }

  function shell() {
    const { W, L, H } = model.room;
    function shellFace(id, points, cutaway = false) {
      const mesh = quad(points, surfaceMaterial(id));
      mesh.userData.shellFace = id;
      if (cutaway) mesh.userData.cutaway = true;
    }
    quad([[0, 0, 0], [W, 0, 0], [W, L, 0], [0, L, 0]], surfaceMaterial('floor')).userData.floor = true;
    shellFace('ceiling', [[0, 0, H], [W, 0, H], [W, L, H], [0, L, H]], true);
    shellFace('wallL', [[0, 0, 0], [0, L, 0], [0, L, H], [0, 0, H]]);
    shellFace('wallR', [[W, 0, 0], [W, L, 0], [W, L, H], [W, 0, H]], true);
    shellFace('wallF', [[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]]);
    shellFace('wallB', [[0, L, 0], [W, L, 0], [W, L, H], [0, L, H]], true);
    /* Наличник окна: свет в него не запечён (это сантиметровые бруски), поэтому просто
       тёмная рамка вокруг светлого проёма - она и читается как переплёт. */
    // Material-only consumers rely on unchanged topology. Extra fittings need
    // the directional shell so they disappear with their supporting faces.
    const fittings = quality === 'studio' && options.directionalCutaway;
    if (fittings) hangers(model.room);
    const windowStart = objects.length;
    if (fittings) curtain(model.room);
    box([66, 255, 2, 5, 75, 83], flat('#20262f'));
    box([66, 74, 2, 5, 83, 227], flat('#20262f'));
    box([247, 255, 2, 5, 83, 227], flat('#20262f'));
    box([158, 161, 3, 6, 83, 227], flat('#20262f'));
    box([70, 251, 2, 11, 78, 83], flat('#20262f'));
    objects.slice(windowStart).forEach(mesh => { mesh.userData.shellTrim = 'wallF'; });
    /* ДВЕРЬ: чёрное полотно, наличник по краю и панель на ней. Полотно стены в запечённой
       сцене цельное, проёма в нём нет, поэтому дверь рисуется поверх.
       Владелец 16.09: «дверь не вернулась».
       🔴 21.09 владелец обвёл ВНУТРЕННЮЮ полосу: «дверь должна быть из 2 элементов без
       серой полу хуйни, чисто чёрная дверь и на ней панель», и уточнил: «наличник двери
       это окантовка? я про другое». Внутренняя полоса - это была «светлая полоса из
       коридора» (#1b2029), нарисованная поверх полотна; в отражённом виде изнутри она
       выходила серой плашкой посреди двери. Убрана. Наличник по краю остаётся: это
       окантовка двери, и прежний цвет ей возвращён (#20262f) - я его сперва затемнил,
       приняв за ту самую полосу.
       Панель на двери - не отсюда: это прибор «П» из расстановки, приходит из печи. */
    const doorStart = objects.length;
    const D0 = 114, D1 = 206, DH = 208;
    quad([[D0, L - 0.4, 0], [D1, L - 0.4, 0], [D1, L - 0.4, DH], [D0, L - 0.4, DH]], flat('#080a0f'));
    box([D0 - 5, D0, L - 7, L, 0, DH + 5], flat('#20262f'));
    box([D1, D1 + 5, L - 7, L, 0, DH + 5], flat('#20262f'));
    box([D0 - 5, D1 + 5, L - 7, L, DH, DH + 5], flat('#20262f'));
    objects.slice(doorStart).forEach(mesh => { mesh.userData.cutaway = true; mesh.userData.shellTrim = 'wallB'; });

    if (options.furniture) {
      options.furniture.build({box, bakedBox, flat, addMesh, geometries, THREE, monitor});
      return;
    }
    /* Стол: коробка столешницы и ножки - с запечённой яркостью граней. */
    bakedBox([90, 230, 42, 102, 68, 72], 'desk:0');
    [[94, 46], [218, 46], [94, 90], [218, 90]].forEach(([x, y]) =>
      box([x, x + 6, y, y + 6, 0, 68], flat('#2e251b')));
  }
  function build() {
    clearGeometry(); shell();
    const { H } = model.room;
    model.panels.forEach((p, i) => {
      const bounds = panelBounds(p, model.room);
      /* Проём под кондиционер режется там, где блок проходит сквозь полотно. */
      cutPort(bounds, p.pl, model).forEach(part => {
        bakedBox(part, `panel:${i}`, { kind: 'panel', index: i, group: p.g });
      });
    });
    model.traps.forEach((b, i) => {
      const corners = trapCorners(b, model.room);
      const area = corners.reduce((v, p, k) => v + p[0] * corners[(k + 1) % 4][1] - corners[(k + 1) % 4][0] * p[1], 0);
      if (area < 0) corners.reverse();
      const z0 = finite(b.z0, 0), z1 = finite(b.z1, H);
      const outline = points => new THREE.Shape(points.map(p => new THREE.Vector2(...p)));
      const shape = outline(corners);
      /* Порт под кондиционер: полотно ловушки рассекается на высоте блока. */
      const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
      const tx0 = Math.min(...xs), tx1 = Math.max(...xs);
      const ty0 = Math.min(...ys), ty1 = Math.max(...ys);
      let bands = [[z0, z1]];
      model.devices.forEach(raw => {
        const dd = deviceSpec(raw);
        if (dd.kind !== 'ac') return;
        const ab = deviceBounds(dd, model.room);
        if (!(tx1 > ab[0] - 3 && tx0 < ab[1] + 3 && ty1 > ab[2] - 3 && ty0 < ab[3] + 3)) return;
        const cut = [finite(dd.z0, 0) - 3, finite(dd.z1, 0) + 3];
        bands = bands.flatMap(([lo, hi]) => {
          if (cut[1] <= lo || cut[0] >= hi) return [[lo, hi]];
          const out = [];
          if (lo < cut[0]) out.push([lo, cut[0]]);
          if (cut[1] < hi) out.push([cut[1], hi]);
          return out;
        });
      });
      const lin = boxLin.get(`trap:${i}`) || {};
      const caps = [4, 0].map(slot => {
        const material = flatMaterial(null, 1);
        const per = {};
        for (const key of ['base', ...GROUP_IDS.map(String), LUSTRE_ID, LUSTRE_UP_ID]) {
          const v = (lin[key] || [])[slot] || [0, 0, 0];
          per[key] = [v[0], v[1], v[2]];
        }
        litFaces.push({ material, lin: per });
        materials.set(`b:trap:${i}:${slot}`, material);
        return material;
      });
      function trapPart(profile, lo, hi, material) {
        if (hi - lo < 1) return;
        const geometry = new THREE.ExtrudeGeometry(profile, { depth: hi - lo, bevelEnabled: false, steps: 1 });
        geometries.add(geometry);
        const mesh = addMesh(geometry, material, { kind: 'trap', index: i, group: b.g });
        mesh.position.z = lo;
      }
      if (b.c === 3 && bands.length === 2) {
        // У Carrier полотно заканчивается под проёмом. Со стороны боковой
        // стены остаётся стойка, со стороны блока проход свободен.
        const sill = bands[0][1], lintel = bands[1][0];
        /* Доделка вокруг кондиционера - то же полотно ловушки, а не служебная краска:
           `flat('#191c24')` в мебельном режиме отражает все зоны сразу и сереет
           сиреневым. Материал полотна берёт запечённый свет ловушки. */
        const frame = caps;
        const [a, end, backEnd, back] = corners;
        const rail = (p, q) => {
          const t = 5 / Math.hypot(q[0] - p[0], q[1] - p[1]);
          return p.map((v, axis) => v + (q[axis] - v) * t);
        };
        trapPart(shape, z0, sill - 3, caps);
        trapPart(shape, sill - 3, sill, frame);
        trapPart(outline([a, rail(a, end), rail(back, backEnd), back]), sill, lintel, frame);
        trapPart(shape, lintel, z1, frame);
      } else {
        bands.forEach(([lo, hi]) => trapPart(shape, lo, hi, caps));
      }
    });
    model.devices.forEach((raw, i) => {
      const d = deviceSpec(raw);
      const bounds = deviceBounds(d, model.room);
      const body=bakedBox(bounds, `device:${i}`, { kind: 'device', index: i, group: d.g ?? null });
      if (d.kind === 'ac') {
        /* Кондиционер, а не вентиляция: корпус, щель забора сверху, широкая нижняя
           створка и глазок индикатора. Владелец 16.09: «сдеградировал кондёр». */
        const fr = deviceFront(d, bounds);
        const a0 = fr.axis === 0 ? bounds[2] : bounds[0];
        const a1 = fr.axis === 0 ? bounds[3] : bounds[1];
        const hit = { kind: 'device', index: i, group: d.g ?? null };
        box(deviceStrip(fr, a0 + 3, a1 - 3, 3.5, d.z0 - 2.5, d.z0 + 1.4), flat('#c9cac6'), hit);
        box(deviceStrip(fr, a0 + 3, a1 - 3, 1.2, d.z0 + 1.4, d.z0 + 2.6), flat('#20252d'), hit);
        box(deviceStrip(fr, a0 + 6, a1 - 6, 1.2, d.z1 - 1.2, d.z1), flat('#20252d'), hit);
        if (quality === 'studio' && Number.isInteger(d.temperature)) {
          carrierDisplay(body.material[fr.axis*2 + (fr.dir < 0 ? 1 : 0)], i, fr);
        } else {
          box(deviceStrip(fr, a1 - 9, a1 - 5, 1.2, d.z0 + 5, d.z0 + 7), flat(d.on ? '#9fd8e2' : '#4a5b60'), hit);
        }
      } else if (d.kind === 'tv') {
        const front = deviceFront(d, bounds);
        if (front.dir===1 && screens.has(d.n)) {
          displayFace(body.material[front.axis*2],d.n,d.b-d.a,d.z1-d.z0,2,front.axis,
            () => deviceSpec(model.devices[i]).on !== false);
          return;
        }
        const edge = front.at + front.dir * 0.2;
        const screen = flatMaterial(displayColor(d.on ? (d.screen || '#16232a') : '#0a0f14'));

        materials.set(`screen:${i}`, screen);
        quad(front.axis === 0
          ? [[edge, d.a + 2, d.z0 + 2], [edge, d.b - 2, d.z0 + 2], [edge, d.b - 2, d.z1 - 2], [edge, d.a + 2, d.z1 - 2]]
          : [[d.a + 2, edge, d.z0 + 2], [d.b - 2, edge, d.z0 + 2], [d.b - 2, edge, d.z1 - 2], [d.a + 2, edge, d.z1 - 2]],
          screen, { kind: 'device', index: i, group: d.g ?? null });
      }
    });
    const l = model.lustre;
    if (l) {
      const p = l.p || [model.room.W / 2, model.room.L / 2];
      const z = finite(l.z, H - 2), r = finite(l.r, 33);
      box([p[0] - 2, p[0] + 2, p[1] - 2, p[1] + 2, z, H], flat('#2d3442'), { kind: 'lustre', index: 0 });
      /* 🔴 ПЛАФОН НЕ СВЕТИТ, А ОСВЕЩАЕТСЯ. Владелец 21.09: «плафон белый, блять. Но он
         не светит», и вслед за этим - «когда режим цвет, сама люстра не должна гореть».
         Это тарелка: белая, свет падает на неё снаружи, а в цветном режиме на неё не
         падает ничего - свет уходит венчиком по потолку, и тарелка читается тёмной.
         Поэтому цвет ей кладёт `applyLight` по режиму, а не краска при сборке. */
      lustreMaterial = flatMaterial();
      const disc = addMesh(discGeometry, lustreMaterial, { kind: 'lustre', index: 0 });
      lustreDisc = disc.material.uniforms;
      disc.rotation.x = Math.PI / 2;
      disc.scale.set(r, 5, r);
      disc.position.set(p[0], p[1], z - 2.5);
    }
    // A cut wall must take its fittings with it; otherwise the dolly passes
    // through opaque panel backs. Keep the legacy/Atelier scene untouched.
    if (options.directionalCutaway) for (const mesh of selectable) {
      const {kind,index} = mesh.userData.hit;
      let faces;
      if (kind === 'panel') {
        const side = model.panels[index].pl;
        faces = [side === 'C' ? 'roofMount' : 'wall' + side];
      } else if (kind === 'device') faces = ['wall' + deviceSpec(model.devices[index]).face];
      else if (kind === 'lustre') faces = ['roofMount'];
      else if (kind === 'furniture' && mesh.userData.hit.id === 'dexp') faces = ['wallB'];
      else if (kind === 'trap') {
        const corners = trapCorners(model.traps[index],model.room);
        const right = corners.reduce((sum,p)=>sum+p[0],0)/4 > model.room.W/2;
        const back = corners.reduce((sum,p)=>sum+p[1],0)/4 > model.room.L/2;
        faces = [right ? 'wallR':'wallL', back ? 'wallB':'wallF'];
      }
      mesh.userData.mountFaces = faces;
    }
    root.updateMatrixWorld(true);
    builds++;
    applyLight(true);
  }
  function highlight() {
    const key = JSON.stringify(model.selected);
    if (key === selectionKey) return;
    for (const child of [...selection.children]) { child.geometry.dispose(); child.material.dispose(); selection.remove(child); }
    selectionKey = key;
    const s = model.selected; if (!s) return;
    root.updateMatrixWorld(true);
    for (const mesh of selectable) {
      const h = mesh.userData.hit;
      const matches = s.kind === 'group' ? h.group === s.group : h.kind === s.kind && same(h.index, s.index);
      if (!matches) continue;
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25),
        new THREE.LineBasicMaterial({ color: s.kind === 'group' ? '#e8e9ea' : '#f5cd79' }));
      line.matrixAutoUpdate = false; line.matrix.copy(mesh.matrixWorld);
      line.userData.sourceMesh = mesh;
      selection.add(line);
    }
  }
  function update(data = {}) {
    if (data.fisheye !== undefined) setFisheye(data.fisheye);
    assertLive();
    model = { ...model, ...data, room: { ...model.room, ...(data.room || {}) } };
    model.room = {
      W: Math.max(220, finite(model.room.W, DEFAULT_ROOM.W)),
      L: Math.max(250, finite(model.room.L, DEFAULT_ROOM.L)),
      H: Math.max(214, finite(model.room.H, DEFAULT_ROOM.H)),
    };
    for (const field of ['panels', 'traps', 'groups', 'devices']) if (!Array.isArray(model[field])) model[field] = [];
    /* Группы в ключ геометрии НЕ входят: смена группы меняет только свет.
       Питание живых экранов (ТВ с обоями и кондиционер со студийным дисплеем)
       тоже не входит: его читают геттеры uniform-ов при отрисовке кадра. */
    const liveOn = raw => {
      const d = deviceSpec(raw);
      if (d.kind === 'tv') return deviceFront(d, deviceBounds(d, model.room)).dir === 1 && screens.has(d.n);
      if (d.kind === 'ac') return quality === 'studio' && Number.isInteger(d.temperature);
      return false;
    };
    const key = JSON.stringify([model.room, model.panels, model.traps,
      model.devices.map(d => ({ kind: d.kind, face: d.face, a: d.a, b: d.b, z0: d.z0, z1: d.z1, wallOffset: d.wallOffset, ...(liveOn(d) ? {} : { on: d.on }), n: d.n })),
      model.lustre ? { p: model.lustre.p, r: model.lustre.r, z: model.lustre.z, on: model.lustre.on } : null]);
    if (key !== buildKey) { build(); buildKey = key; }
    options.furniture?.apply();
    applyLight();
    highlight();
  }
  function aim() {
    const overview = pose.mode === 'overview';
    camera = overview ? overviewCamera : interiorCamera;
    cutaway = overview ? 1 : clamp(finite(pose.cutaway, pose.mode === 'perspective-overview' ? 1 : 0), 0, 1);
    const roofCutaway = overview ? 1 : clamp(finite(pose.roofCutaway, cutaway), 0, 1);
    const e = pose.eye;
    const directional = options.directionalCutaway && !overview && Array.isArray(e);
    const {W,L,H} = model.room;
    const distances = directional ? {wallL:e[0], wallR:W-e[0], wallF:e[1], wallB:L-e[1], roofMount:H-e[2]} : null;
    const faceFade = id => id === 'ceiling' ? roofCutaway : id === 'roofMount' ? cutaway * (1 - clamp(distances[id] / 32, 0, 1)) : cutaway * (1 - clamp(distances[id] / 32, 0, 1));
    const cMode = Number(model.ceilingMode) || 0;
    const wallBounce = directional ? cutaway : 0;
    for (const u of surfaceUniforms) {
      if (u.uWallBounce && u.uIsWall) u.uWallBounce.value = u.uIsWall.value * wallBounce;
      if (u.uCeilingMode) u.uCeilingMode.value = cMode;
    }
    for (const mesh of objects) {
      if (!directional && quality === 'studio' && pose.mode === 'perspective-overview') {
        if (mesh.userData.shellTrim === 'wallF') { mesh.visible = pose.eye[1] >= 0; continue; }
        if (mesh.userData.shellTrim === 'ceiling') { mesh.visible = false; continue; }
        const coords = mesh.geometry.attributes.position;
        if (coords?.count === 4 && !mesh.userData.hit) {
          const xs = Array.from({length:4},(_,i)=>coords.getX(i));
          const ys = Array.from({length:4},(_,i)=>coords.getY(i));
          const zs = Array.from({length:4},(_,i)=>coords.getZ(i));
          if (xs.every(x=>x===0)) { mesh.visible = pose.eye[0] >= 0; continue; }
          if (xs.every(x=>x===model.room.W)) { mesh.visible = pose.eye[0] <= model.room.W; continue; }
          if (ys.every(y=>y===0)) { mesh.visible = pose.eye[1] >= 0; continue; }
          if (ys.every(y=>y===model.room.L)) { mesh.visible = pose.eye[1] <= model.room.L; continue; }
          if (zs.every(z=>z===model.room.H)) { mesh.visible = false; continue; }
        }
      }
      const face = mesh.userData.shellFace ?? mesh.userData.shellTrim;
      const mounts = directional && mesh.userData.mountFaces;
      // Угловая треугольная бас-ловушка упирается в ДВЕ стены угла: она должна
      // скрываться только когда скрыты ОБЕ её стены (Math.min), а когда хотя бы
      // одна стена угла уже видна в кадре - бас-ловушка тоже сразу видна из-за угла!
      const fade = mounts
        ? (mesh.userData.hit?.kind === 'trap' ? Math.min(...mounts.map(faceFade)) : Math.max(...mounts.map(faceFade)))
        : directional && face ? faceFade(face) : (mesh.userData.cutaway ? cutaway : 0);
      // Варианты 2, 4, 5 используют саму потолочную плиту с ЕДИНЫМ плавным
      // переходом в шейдере (NormalBlending, без смены blending и без двойного фейда).
      const ceilingShaderOverlay = directional && face === 'ceiling' && !mounts && (cMode === 2 || cMode === 4 || cMode === 5);
      mesh.userData.ghostOverview = ceilingShaderOverlay && fade > 0.05;
      mesh.renderOrder = ceilingShaderOverlay && fade > 0.05 ? 3 : 0;
      mesh.visible = ceilingShaderOverlay || fade < 1;
      if (!mesh.userData.cutaway && !(directional && face) && !mounts && !mesh.userData.opacityMaterials) continue;
      /* Door trim shares flat colors with window trim. Keep opacity local, but
         retain shared light uniforms so group updates still reach cutaway faces. */
      if (!mesh.userData.opacityMaterials) {
        const isolate = original => {
          const copy = original.clone();
          copy.uniforms = {
            ...original.uniforms,
            uOpacity: { value: 1 },
            uCeilingCutaway: { value: 0 },
            uWallBounce: { value: 0 },
          };
          cutawayMaterials.add(copy);
          return copy;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(isolate) : isolate(mesh.material);
        mesh.userData.opacityMaterials = true;
      }
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (material.uniforms.uCeilingMode) material.uniforms.uCeilingMode.value = cMode;
        if (material.uniforms.uRoofTintFront) material.uniforms.uRoofTintFront.value.copy(surfaceUniforms[0].uRoofTintFront.value);
        if (material.uniforms.uRoofTintBack) material.uniforms.uRoofTintBack.value.copy(surfaceUniforms[0].uRoofTintBack.value);
        if (material.uniforms.uRoofTintLustre) material.uniforms.uRoofTintLustre.value.copy(surfaceUniforms[0].uRoofTintLustre.value);
        if (ceilingShaderOverlay) {
          const transparent = fade > 0;
          if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
          material.depthWrite = !transparent;
          material.uniforms.uOpacity.value = 1;
          if (material.uniforms.uCeilingCutaway) material.uniforms.uCeilingCutaway.value = fade;
          if (material.uniforms.uWallBounce) material.uniforms.uWallBounce.value = 0;
        } else {
          const transparent = fade > 0 && fade < 1;
          if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
          material.depthWrite = !transparent;
          material.uniforms.uOpacity.value = 1 - fade;
          if (material.uniforms.uCeilingCutaway) material.uniforms.uCeilingCutaway.value = 0;
          if (material.uniforms.uWallBounce) material.uniforms.uWallBounce.value = face && face.startsWith('wall') ? wallBounce : 0;
        }
      }
    }
    if (directional) for (const line of selection.children) line.visible = line.userData.sourceMesh.visible;
    if (overview) {
      const { W, L, H } = model.room;
      const target = new THREE.Vector3(W / 2, L / 2, H / 2);
      camera.position.copy(target).add(new THREE.Vector3(1000, 1000, 1000));
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const corners = [];
      for (const x of [0, W]) for (const y of [0, L]) for (const z of [0, H])
        corners.push(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
      const extent = axis => Math.max(...corners.map(p => p[axis])) - Math.min(...corners.map(p => p[axis]));
      const halfHeight = Math.max(extent('y'), extent('x') * height / width) * 0.55;
      camera.top = halfHeight; camera.bottom = -halfHeight;
      camera.right = halfHeight * width / height; camera.left = -camera.right;
      camera.updateProjectionMatrix();
      /* 🎯 То же зеркало, что у интерьера, и это ПОЧИНКА, а не украшение.
         Обзорная камера смотрит из центр+(1000,1000,1000) при up=(0,0,1), её правая
         ось выходит (-0.7071,+0.7071,0): мировой +x уезжает на экране ВЛЕВО. Замер
         17.09: стена плана x≈0 даёт экранный 0.433, стена x≈W - 0.256, то есть
         правая стена левее левой. У плана правая ось +x, и интерьер зеркалён ровно
         чтобы с планом сходиться (приёмка check-room-orientation.py). Без этой
         строки пульт ПЕРЕВОРАЧИВАЛ комнату при переключении «Сверху»/«Изнутри».
         Зеркало ставится здесь, а не в syncProjection: там оно только на ресайзе,
         а вид сверху пересобирает проекцию каждый кадр. */
      camera.projectionMatrix.elements[0] *= -1;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      return;
    }
    const fov = clamp(clamp(finite(pose.fov, 78), 20, 140) + fisheye * 54, 20, 150);
    if (interiorCamera.fov !== fov) { interiorCamera.fov = fov; syncProjection(); }
    const eye = pose.eye || [model.room.W / 2, model.room.L / 2, 152];
    const a = Array.isArray(eye) ? eye : [eye.x, eye.y, eye.z];
    camera.position.set(finite(a[0], model.room.W / 2), finite(a[1], model.room.L / 2), finite(a[2], 152));
    const az = finite(pose.az, -Math.PI / 2), el = clamp(finite(pose.el), -Math.PI / 2 + 0.001, Math.PI / 2 - 0.001);
    camera.lookAt(camera.position.clone().add(new THREE.Vector3(
      Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el))));
    camera.updateMatrixWorld(true);
  }
  function render(next = {}) {
    assertLive(); pose = { ...pose, ...next }; aim();
    applyLight();
    if (fisheye > 0.001) {
      renderer.setRenderTarget(eyeTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(eyeScene, eyeCamera);
    } else {
      renderer.render(scene, camera);
    }
    frames++;
  }
  function syncProjection() {
    interiorCamera.aspect = width / height;
    interiorCamera.updateProjectionMatrix();
    interiorCamera.projectionMatrix.elements[0] *= -1;   /* прежняя ориентация вида изнутри */
    interiorCamera.projectionMatrixInverse.copy(interiorCamera.projectionMatrix).invert();
  }
  function resize(w, h) {
    assertLive();
    width = Math.max(1, finite(w, canvas.clientWidth || 1));
    height = Math.max(1, finite(h, canvas.clientHeight || 1));
    renderer.setSize(Math.round(width), Math.round(height), false);
    eyeTarget.setSize(Math.round(width * renderer.getPixelRatio()),
                      Math.round(height * renderer.getPixelRatio()));
    syncProjection();
  }
  /* 🔴 ОБРАТНЫЙ ХОД ЛИНЗЫ: ТОЧКА ЭКРАНА -> ТОЧКА КАДРА.
     Линза - отложенная обработка: сцена рисуется в мишень, а на холст её кладёт
     четырёхугольник, у которого вершины раздвинуты на `k`. Значит всё, что видно на
     экране, нарисовано НЕ там, где посчитала камера, и попадание пальцем обязано пройти
     тот же путь назад. Без этого клик уезжает от рисунка тем сильнее, чем дальше от
     середины: владелец 21.09 включил линзу по умолчанию и сразу сказал «клики не попадают
     по панелям (как будто курсор смещён)».
     Решаем `s = t * (1+a) / (1 + a t²/2)` относительно `t`: s - радиус точки на экране,
     t - радиус той же точки в кадре. Выходит `(a s/2) t² - (1+a) t + s = 0`, берём
     меньший корень (больший - второй, нефизический, на ветви после разворота). */
  function unwarp(x, y) {
    const u = x / width * 2 - 1, v = 1 - y / height * 2;
    if (fisheye <= 0.001) return [u, v];
    const a = fisheye * 0.85;
    const s = Math.hypot(u, v);
    if (s < 1e-4 || a < 1e-4) return [u, v];
    const disc = Math.max(0, (1 + a) * (1 + a) - 2 * a * s * s);
    const f = ((1 + a) - Math.sqrt(disc)) / (a * s * s);
    return [u * f, v * f];
  }
  function ray(x, y) {
    if (disposed || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) return false;
    aim(); root.updateMatrixWorld(true);
    const [u, v] = unwarp(x, y);
    pointer.set(u, v);
    raycaster.setFromCamera(pointer, camera);
    raycaster.near = camera.near; raycaster.far = camera.far;
    return true;
  }
  function pick(x, y, {includeFloor = false} = {}) {
    if (!ray(x, y)) return null;
    // Пропускаем полупрозрачную «призрачную» потолочную плиту и потолочные панели на обзоре,
    // чтобы тап по полу/стене сквозь них попадал куда целился пользователь.
    const pickable = objects.filter(mesh => mesh.visible && !mesh.userData.ghostOverview);
    const first = raycaster.intersectObjects(pickable, false)[0];
    if (includeFloor && first?.object.userData.floor) return {kind:'floor', point:first.point.toArray()};
    if (!first?.object.userData.hit) return null;
    return { ...first.object.userData.hit, point: first.point.toArray() };
  }
  function surfacePoint(x, y, plane) {
    if (!ray(x, y) || !plane?.normal) return null;
    const normal = vec(plane.normal), length = normal.length();
    if (!Number.isFinite(length) || length < 1e-8) return null;
    const p = new THREE.Plane(normal.divideScalar(length), finite(plane.constant) / length);
    const hit = raycaster.ray.intersectPlane(p, new THREE.Vector3());
    return hit ? hit.toArray() : null;
  }
  function project(point) {
    assertLive(); aim();
    camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const v = vec(point).project(camera);
    if (fisheye <= 0.001) return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, depth: v.z };
    /* Доля ХОЛСТА, а не кадра: тот же множитель, которым `setFisheye` раздвигает вершины
       четырёхугольника. Порог взят один с `unwarp` (`fisheye <= 0.001`), чтобы у пары
       «прямой ход - обратный ход» не завелось двух разных отсечек. */
    const k = lensK(v.x, v.y);
    return { x: (v.x * k + 1) / 2, y: (1 - v.y * k) / 2, depth: v.z };
  }
  function diagnostics() {
    return {
      version: THREE.REVISION, disposed, frames, rebuilds: builds, width, height,
      eye: camera.position.toArray(), direction: camera.getWorldDirection(new THREE.Vector3()).toArray(), quality,
      cameraMode: pose.mode === 'overview' ? 'overview' : (pose.mode === 'perspective-overview' ? 'perspective-overview' : 'inside'),
      fov: camera.isPerspectiveCamera ? camera.fov : null, cutaway,
      visibleWalls: objects.filter(m => m.visible && m.userData.shellFace?.startsWith('wall')).map(m=>m.userData.shellFace),
      meshes: objects.length, selectableMeshes: selectable.length, selectionEdges: selection.children.length,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      baked: {
        generator: index.generator, source: index.scene, seed: index.seed,
        room: bakedRoom, exposureApplied: EXPOSURE,
        layers: layers.map(l => ({ id: l.id, file: l.file, kind: l.kind, atlas: l.atlas, scale: l.scale })),
        encoding: { gamma: GAMMA, gains: GAINS },
        tone: { exposure: EXPOSURE, knee: KNEE, kneeSoft: KNEE_SOFT },
        surfaces: surfaces.map(s => ({ id: s.id, size: s.size, stats: s.stats })),
        faceAverages: (index.boxes || []).length,
        window: index.window, windowRadiance: index.constants?.K_SKY, approximations: index.approximations || [],
      },
      /* Свет запечён, но слои складываются в рантайме: группы включаются и красятся
         через update({groups}), нейтраль по-прежнему ничего не переключает. */
      groupsFrom: (Array.isArray(index.groups) ? 'baked/index.json' : 'caller'),
      lights: GROUP_IDS.map(n => {
        const g = groupState(n);
        return { n, on: g.on, br: g.br, c: g.c, tint: g.tint.map(v => Math.round(v * 1000) / 1000) };
      }).concat([(() => {
        const s = lustreState();
        return { n: LUSTRE_ID, on: s.on, br: s.br, c: s.c, rgb: s.rgb,
          tint: s.tint.map(v => Math.round(v * 1000) / 1000),
          tintUp: s.tintUp.map(v => Math.round(v * 1000) / 1000) };
      })()]),
      fisheye,
      neutral: !!model.neutral,   /* нейтральная подсветка: читается через applyLight */
      staleScene: JSON.stringify(model.room) !== JSON.stringify(bakedRoom),
      parts: objects.filter(m => m.userData.hit).map(m => ({ ...m.userData.hit })),
    };
  }
  function dispose() {
    if (disposed) return; disposed = true;
    clearGeometry(); boxGeometry.dispose(); discGeometry.dispose();
    eyeGeometry.dispose(); eyeMaterial.dispose(); eyeTarget.dispose(); eyeScene.clear();
    materials.forEach(m => m.dispose()); materials.clear();
    Object.values(textures).forEach(t => t.dispose());
    screens.forEach(t => t.value?.dispose());
    renderer.renderLists.dispose(); renderer.dispose(); scene.clear();
  }
  resize(canvas.clientWidth || canvas.width || 1, canvas.clientHeight || canvas.height || 1);
  update(); aim();
  return { update, render, resize, pick, surfacePoint, project, dispose, diagnostics, setScreen };
}

/* Имя-двойник: пульт сможет подменить модуль, не переписывая импорт. */
export const createRoomView = createBakedRoomView;
export default createBakedRoomView;
