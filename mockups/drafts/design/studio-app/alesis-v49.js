// Local centimetres, rear left origin. +Y faces the chair. Keep the retracted
// controls below the desk underside (65.5), white playing surface at 65.
export function alesisV49({THREE:T,x,y,w,d,flat,hit,keep,geometries,addMesh}) {
  const shell='#27282f', rubber='#41434a', ink='#101116', white='#ecebf0', cyan='#26dafa';
  const finishes=new Map();
  function part(color,g,a,b,z) {
    if(!finishes.has(color)) finishes.set(color,{p:[],n:[],i:[]});
    const {p,n,i}=finishes.get(color), start=p.length/3;
    g.translate(a,b,z);
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    for(let j=0;j<(g.index?.count??g.attributes.position.count);j++) i.push(start+(g.index?g.index.getX(j):j));
    g.dispose();
  }
  function box(c,a,b,z,width,depth,height,angle=0) {
    part(c,new T.BoxGeometry(width,depth,height).rotateZ(angle),a,b,z);
  }
  function raised(c,a,b,z,width,depth,height,r) {
    const s=new T.Shape(), u=width/2-r, v=depth/2-r;
    s.moveTo(-u,-v); s.lineTo(u,-v); s.lineTo(u,v); s.lineTo(-u,v); s.closePath();
    part(c,new T.ExtrudeGeometry(s,{depth:height-2*r,bevelSize:r,bevelThickness:r,bevelSegments:2}),a,b,z+r);
  }
  // Support rails outside the case; key fronts finish at d+10.
  for(const a of [-.6,85.6]) box(ink,a,6,61.75,1.2,12,7.5);
  raised(ink,42.5,11.5,58,85,23,4,.32);
  raised(shell,8.1,11.5,61.9,16.2,23,1.55,.22);
  raised(shell,50.6,4.25,61.9,68.8,8.5,3.25,.14);
  raised(shell,84.6,15.65,61.9,.8,14.7,3.25,.12);
  // C to C. Shoulders follow the offset accidentals, not a rectangular
  // slab under floating sharps. A final C has no right notch.
  const pitch=67.6/29, boundary=i=>16.4+i*pitch;
  const sharps=new Map();
  for(let oct=0;oct<4;oct++) for(const [k,dx] of [[1,-.16],[2,.16],[4,-.21],[5,0],[6,.21]]) {
    const i=7*oct+k, a=boundary(i)+dx;
    sharps.set(i,a);
    raised(ink,a,13.05,62.2,1.27,8.8,3.26,.085);
  }
  for(let i=0;i<29;i++) {
    const l=boundary(i)+.075, r=boundary(i+1)-.075;
    if(i>0 && !sharps.has(i)) box(ink,boundary(i),15.8,64.88,.09,14.3,.12);
    else if(i>0) box(ink,boundary(i),20.26,64.88,.09,5.36,.12);
    const a=sharps.has(i)?sharps.get(i)+.75:l, b=sharps.has(i+1)?sharps.get(i+1)-.75:r;
    const s=new T.Shape(); s.moveTo(a,8.68); s.lineTo(b,8.68);
    if(b!==r) { s.lineTo(b,17.58); s.lineTo(r,17.58); }
    s.lineTo(r,22.97); s.lineTo(l,22.97);
    if(a!==l) { s.lineTo(l,17.58); s.lineTo(a,17.58); }
    s.closePath();
    part(white,new T.ExtrudeGeometry(s,{depth:2.44,bevelSize:.03,bevelThickness:.03,bevelSegments:1}),0,0,62.53);
  }
  for(let col=0;col<4;col++) {
    const a=2.55+3.7*col;
    for(const b of [16.8,20.45]) {
      raised(cyan,a,b,63.44,3.35,3.35,.26,.12);
      raised(rubber,a,b,63.68,3,3,.35,.14);
    }
    const theta=[-.8,.42,-.22,1.21][col];
    part(ink,new T.CylinderGeometry(.91,1.04,1.85,24).rotateX(Math.PI/2),a,2.5,64.38);
    part(rubber,new T.CylinderGeometry(.84,.84,.1,24).rotateX(Math.PI/2),a,2.5,65.33);
    box(white,a+.54*Math.sin(theta),2.5-.54*Math.cos(theta),65.4,.11,.68,.04,theta);
    for(let j=-5;j<=5;j++) box(white,a+1.43*Math.sin(j*.46),2.5-1.43*Math.cos(j*.46),63.47,.055,.25,.025,j*.46);
  }
  for(const a of [2.5,6]) {
    raised(ink,a,9.6,63.44,2.54,6.94,.22,.1);
    part(rubber,new T.CylinderGeometry(3.4,3.4,1.85,40).rotateZ(Math.PI/2),a,9.6,61.77);
    for(let j=-7;j<=7;j++) part(ink,new T.BoxGeometry(1.72,.13,.1).rotateX(-j*.14),a,9.6+3.4*Math.sin(j*.14),61.77+3.4*Math.cos(j*.14));
  }
  for(const a of [10,13.45]) for(const b of [6.65,9.35,12.55]) {
    raised(b===12.55?cyan:ink,a,b,63.44,2.66,1.68,.24,.1);
    raised(rubber,a,b,63.67,2.37,1.39,.3,.12);
    if(b===12.55) {
      box(white,a,b,64,.78,.1,.04);
      if(a>11) box(white,a,b,64,.1,.78,.04);
    }
  }
  // Silkscreen strokes in the same finish batches as keys and pad rims.
  const glyph={A:['6028','35'],L:['068'],E:['2068','34'],S:['203586'],I:['17'],V:['072'],4:['035','28'],9:['82035']};
  function print(text,a,b,size,z) {
    for(const ch of text) {
      for(const path of glyph[ch]) for(let i=1;i<path.length;i++) {
        const p=+path[i-1], q=+path[i], dx=q%3-p%3, dy=Math.floor(q/3)-Math.floor(p/3);
        box(ch==='V'?cyan:white,a+(p%3+dx/2)*size,b+(Math.floor(p/3)+dy/2)*size,z,
          (Math.hypot(dx,dy)+.24)*size,.31*size,.024,Math.atan2(dy,dx));
      }
      a+=3*size;
    }
  }
  print('ALESIS',18,3.4,.83,65.17); print('V49',75,3.25,.98,65.17);
  for(const [color,{p,n,i}] of finishes) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(n,3));
    g.setIndex(i); geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.name='Alesis V49'; mesh.position.set(x+(w-85)/2,y+d-13,0); keep(mesh);
  }
}
