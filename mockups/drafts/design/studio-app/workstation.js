import {alesisV49} from './alesis-v49.js';
import {headphones} from './headphones.js';
import {mouse} from './mouse.js';
import {boom} from './boom.js';
import {audient} from './audient.js';

export function workstation(context) {
  const {block,round,w,d,black,dark,top,monitor}=context;
  const ivory='#dddfe5', blue='#93b9d9';
  top();
  for (const x of [7,w-7]) for (const y of [7,d-7]) round(x,y,32.75,2,65.5,black);

  // Portrait and landscape, with a common horizon behind the glass.
  function display(x,width,height,kind) {
    block(x-10,9,69,20,16,1,black);
    block(x-2,17,70,4,7,31,dark);
    monitor(block(x-width/2,24,84,width,3,height,black),width,height,kind);
  }
  display(22,34,60,'benq');
  display(70,60,34,'asus');

  // Use strips rather than a mesh per key. Blue modifiers and pale spacebar.
  block(48,41,69,44,15,1.6,'#244556');
  for (let row=0;row<5;row++) block(49,42+row*2.6,70.6,42,2.2,.65,row===4?blue:ivory);
  block(60,52.4,71.25,16,2.2,.15,ivory);
  block(96,34,69,30,24,.35,black);
  mouse(context);
  headphones(context);
  boom(context);

  audient(context);

  alesisV49(context);
}
