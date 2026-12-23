// Local overrides are deliberately independent of the furniture position draft.
const key = id => `studio-app.wall.${id}`;
const rpiDefault = () => {
  const qs = new URLSearchParams(location.search);
  const isDemo = qs.get('preview') === '1' ||
    (qs.get('live') !== '1' && /^(127\.0\.0\.1|localhost)$/i.test(location.hostname)) ||
    (qs.get('live') !== '1' && /(^|\.)github\.io$/i.test(location.hostname));
  return isDemo ? new URL('./rpi.webp?v=2112f', import.meta.url).href : '/api/rpi-screenshot.webp';
};
const defaults = {'Т1':new URL('./toshiba.webp',import.meta.url).href, 'Т2':new URL('./philips.webp',import.meta.url).href, pc:new URL('./pc.webp',import.meta.url).href, rpi:rpiDefault()};
function stored(id) {
  try { return localStorage.getItem(key(id)); } catch { return null; }
}
export function screenImages() {
  return Object.fromEntries(Object.entries(defaults).map(([id,url])=>[id,stored(id)||url]));
}
async function shrink(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size>24000000) throw Error('Нужен PNG, JPEG или WebP до 24 МБ.');
  const img=await createImageBitmap(file);
  const scale=Math.min(1,1536/Math.max(img.width,img.height));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.width*scale)); c.height=Math.max(1,Math.round(img.height*scale));
  c.getContext('2d').drawImage(img,0,0,c.width,c.height); img.close();
  return c.toDataURL('image/webp',.86);
}
export function wallpaperEditor(root,camera) {
  const panel=document.createElement('details'); panel.id='walls'; panel.className='placement';
  panel.innerHTML=`<summary>Обои экранов</summary>
    <select id="wall-target" aria-label="Экран"><option value="Т1">Toshiba</option><option value="Т2">Philips</option><option value="pc">Мониторы ПК</option><option value="rpi">Экран Raspberry Pi</option></select>
    <div><button id="wall-pick">Выбрать фото</button><button id="wall-reset">Сбросить</button></div>
    <input id="wall-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
    <p role="status"></p>`;
  root.append(panel);
  const [pick,reset]=panel.querySelectorAll('button'), target=panel.querySelector('select'), file=panel.querySelector('input'), note=panel.querySelector('p');
  function refresh(message='Сохраняется сразу, только в этом браузере.') {
    reset.disabled=!stored(target.value); note.textContent=message;
  }
  async function change(photo) {
    const id=target.value, prior=stored(id);
    pick.disabled=reset.disabled=target.disabled=true;
    try {
      const data=photo?await shrink(photo):null;
      if (!panel.isConnected) return;
      const save=v=>v?localStorage.setItem(key(id),v):localStorage.removeItem(key(id));
      save(data);
      try { await camera.wallpaper(id,data||defaults[id]); }
      catch(e) { save(prior); throw e; }
      refresh(data?'Обои сохранены в браузере.':'Исходный экран восстановлен.');
    } catch(e) { refresh(e.name==='Error'?e.message:'Не удалось сохранить. Попробуй файл поменьше.'); }
    finally { pick.disabled=target.disabled=false; file.value=''; }
  }
  target.onchange=()=>refresh(); pick.onclick=()=>file.click(); reset.onclick=()=>change(null);
  file.onchange=()=>{if(file.files[0]) change(file.files[0]);}; refresh();
}
