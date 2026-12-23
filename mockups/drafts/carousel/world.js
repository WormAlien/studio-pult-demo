/* world.js - комната пульта: раскладка из /state/panels.json, проверенная по канону.
 *
 * Модуль появился 21.09, когда к карусели добавилась вторая страница про люстру:
 * сборка комнаты один в один повторялась бы в двух файлах, а второе место, где
 * решается «какие полотна стоят в комнате», разошлось бы с первым на первой же
 * правке расстановки. Здесь ровно то, что было в pult-carousel.html, и ни строки
 * сверх: проверка полотен, ловушек и приборов плюс сама люстра.
 *
 * Формат расстановки - studio-pult/panels/3 (его пишет редактор, читает пульт).
 * Ни одного числа о свете здесь нет: краска комнаты живёт в печи (baked/), а это
 * только геометрия.
 */

import { trapCorners } from '../../room-baked.js';

export const PANELS_SCHEMA = 'studio-pult/panels/3';

export function validateGeometry(data) {
  const within = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  const need = (ok, why) => { if (!ok) throw new Error(why); };
  need(data && data['schema'] === PANELS_SCHEMA, 'расстановка не того формата');
  const r = data.room;
  need(r && within(r.W, 220, 2000) && within(r.L, 250, 3000) && within(r.H, 214, 1000), 'размеры комнаты вне допуска');
  need(Array.isArray(data.panels) && data.panels.length > 0 && data.panels.length < 100, 'полотен не 1..99');
  for (const p of data.panels) {
    need(['L', 'R', 'C'].indexOf(p.pl) >= 0 && Number.isInteger(p.g) && within(p.g, 1, 7) && within(p.h, 1, r.H), 'полотно вне канона');
    need(within(p.gap, 0, p.pl === 'C' ? r.H - 5 : r.W - 8), 'отступ полотна вне комнаты');
    if (p.pl === 'C') need(within(p.x0, 0, r.W) && within(p.x1, p.x0 + 1, r.W) && within(p.y0, 0, r.L) && within(p.y1, p.y0 + 1, r.L), 'потолочное полотно вне комнаты');
    else need(within(p.a, 0, r.L) && within(p.b, p.a + 1, r.L) && within(p.zc, p.h / 2, r.H - p.h / 2), 'полотно на стене вне комнаты');
  }
  need(Array.isArray(data.traps) && data.traps.length === 4, 'ловушек не четыре');
  for (const t of data.traps) {
    need(within(t.c, 0, 3) && Number.isInteger(t.c) && within(t.g, 1, 7) && within(t.s, 0, 400) && within(t.t, -400, 400), 'ловушка вне канона');
    need(within(t.len, 5, 400) && within(t.wid, 2, 240) && within(t.z0, 0, r.H) && within(t.z1, t.z0 + 1, r.H), 'размеры ловушки вне комнаты');
    need(trapCorners(t, r).every(([x, y]) => within(x, 0, r.W) && within(y, 0, r.L)), 'ловушка вылезла за стены');
  }
  const specs = {
    'Т1': { kind: 'tv', face: 'L', wallOffset: 3 }, 'Т2': { kind: 'tv', face: 'L', wallOffset: 18 },
    'К': { kind: 'ac', face: 'B', wallOffset: 7 }, 'П': { kind: 'panel', face: 'B', wallOffset: 7 },
  };
  need(Array.isArray(data.devices) && data.devices.length === 4, 'устройств не четыре');
  const devices = data.devices.map((d) => {
    need(d && specs[d.n], 'устройство не из канона');
    const spec = { ...specs[d.n], ...d };
    need(['L', 'R', 'F', 'B'].indexOf(spec.face) >= 0, 'стена устройства вне канона');
    const length = ['L', 'R'].indexOf(spec.face) >= 0 ? r.L : r.W;
    need(within(d.a, 0, length) && within(d.b, d.a + 4, length) && within(d.z0, 0, r.H) && within(d.z1, d.z0 + 4, r.H), 'устройство вне комнаты');
    return { ...spec, on: 0 };
  });
  /* Люстра: `on` не передан вовсе, и это не пропуск. Прошивка читает её состояние
     по своему маршруту, а пульт его не спрашивает, поэтому люстра рисуется «как
     снята». null отличается от false: false значило бы «мы знаем, что не горит».
     21.09 к этому добавились цвет и яркость: их кладёт карточка люстры, и до
     первого нажатия их тоже нет - комната показывает запечённое, а не выдуманное.
     Высота - `H - 2`: люстра висит в двух сантиметрах от потолка, это замер
     владельца 21.09 («сама люстра от потолка сантиметра 2»). */
  return { room: r, panels: data.panels, traps: data.traps, devices,
    lustre: { p: [r.W / 2, r.L / 2], r: 21.5, z: r.H - 2, on: null }, selected: null };
}

/* Поза, из которой люстру ВИДНО. Карусель не умеет поднимать голову - она ездит по
   остановкам, - а люстра висит под потолком, и без этого её свет в комнате показать
   нечем. Считается от размеров комнаты, а не подставлена числами: в комнате другого
   размера та же формула даст тот же вид.
   🔴 Люстра встаёт в ВЕРХНЮЮ часть кадра, а не в середину: середину закрывает карточка,
   и в первом заходе 21.09 люстра оказалась ровно под ней. Смещение задано долей кадра
   (`LUSTRE_ABOVE` в радианах), а не градусами объектива: объектив меняется (у линзы он
   шире), а место люстры на экране от этого меняться не должно.
   Камера стоит у окна и смотрит ровно: люстра светит ВНИЗ (правка владельца 21.09), и
   смотреть на неё снизу в упор значило бы не увидеть главного - куда этот свет падает. */
const LUSTRE_ABOVE = 0.38;
export function lustrePose(room) {
  const x = room.W / 2;
  const y = Math.max(40, room.L * 0.07);
  const eye = [x, y, Math.max(90, room.H * 0.6)];
  const dz = (room.H - 2) - eye[2];
  const dy = room.L / 2 - eye[1];
  const toTop = Math.atan2(dz, Math.abs(dy) || 1);
  return { eye, az: Math.atan2(dy, 0), el: toTop - LUSTRE_ABOVE };
}
