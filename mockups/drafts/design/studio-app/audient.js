// Audient iD14 MKII. Local cm, +Y toward the player, origin at rear left.
export function audient({x,y,THREE:T,geometries,addMesh,flat,keep,hit}) {
  const metal='#535660', dark='#22242b', face='#33353c', ink='#101116',
    silver='#a4a7ae', white='#eef0f4', green='#67ee9a';
  // Bake by finish so the meter segments and print don't each cost a draw.
  const batches=new Map();
  function put(g,color,a,b,z) {
    if(!batches.has(color)) batches.set(color,{p:[],n:[],i:[]});
    const {p,n,i}=batches.get(color), start=p.length/3;
    g.translate(a,b,z);
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    for(let j=0;j<(g.index?.count??g.attributes.position.count);j++) i.push(start+(g.index?g.index.getX(j):j));
    g.dispose();
  }
  function box(color,a,b,z,w,d,h,angle=0) {
    put(new T.BoxGeometry(w,d,h).rotateZ(angle),color,a,b,z);
  }
  function disc(color,a,b,z,r,h) {
    put(new T.CylinderGeometry(r,r,h,32).rotateX(Math.PI/2),color,a,b,z);
  }
  function plate(color,inset,z,h) {
    const s=new T.Shape(), l=inset,r=17.3-l,f=12-l,k=.48-l;
    s.moveTo(l+k,l); s.lineTo(r-k,l); s.quadraticCurveTo(r,l,r,l+k);
    s.lineTo(r,f-k); s.quadraticCurveTo(r,f,r-k,f); s.lineTo(l+k,f);
    s.quadraticCurveTo(l,f,l,f-k); s.lineTo(l,l+k); s.quadraticCurveTo(l,l,l+k,l);
    put(new T.ExtrudeGeometry(s,{depth:h,curveSegments:5,bevelSegments:2,bevelSize:.05,bevelThickness:.05}),color,0,0,z);
  }
  for(const a of [1,16.3]) for(const b of [1,11]) disc(ink,a,b,.12,.48,.24);
  plate(dark,.15,.29,2.9); plate(metal,0,3.25,.18); plate(face,.22,3.49,.04);
  // Printed strokes, in the same light as the enclosure.
  function line(color,a,b,c,d,z,width=.045) {
    box(color,(a+c)/2,(b+d)/2,z,Math.hypot(c-a,d-b)+width,width,.018,Math.atan2(d-b,c-a));
  }
  const letters={A:'062046 1434',U:'000516364540',D:'06003041453606',I:'0040 2026 0646',E:'40000646 0333',N:'06004640',T:'0040 2026',i:'2020 2226','1':'022026','4':'300444 3036'};
  function print(text,a,b,size,z=3.6,color=white) {
    for(const ch of text) {
      for(const path of letters[ch].split(' ')) for(let j=2;j<path.length;j+=2)
        line(color,a+path[j-2]*size,b+path[j-1]*size,a+path[j]*size,b+path[j+1]*size,z,size*.78);
      a+=6*size;
    }
  }
  print('AUDIENT',1,1,.094); print('iD14',13.6,.92,.113);
  function knob(a,b,r,angle) {
    disc(ink,a,b,3.63,r+.13,.1); disc(metal,a,b,4.21,r,1.14);
    disc(dark,a,b,4.78,r-.055,.12); disc(face,a,b,4.85,r-.14,.04);
    if(!angle) return;
    const dx=Math.sin(angle),dy=-Math.cos(angle);
    line(white,a+dx*.36,b+dy*.36,a+dx*r,b+dy*r,4.89,.08);
    for(let j=-6;j<=6;j++) {
      const t=j*.39;
      box(silver,a+1.42*Math.sin(t),b-1.42*Math.cos(t),3.6,.045,.18,.02,t);
    }
  }
  for(const [a,t] of [[2.24,-.7],[5.67,.32]]) {
    knob(a,5.05,1.05,t);
    box(ink,a,8.62,3.62,1.44,.78,.13); box(silver,a-.27,8.62,3.82,.62,.52,.41);
    disc(ink,a,9.7,3.61,.13,.05);
  }
  knob(13.51,5.35,2.52);
  for(const a of [8.07,8.81]) for(let j=0;j<8;j++)
    box(j<(a<8.5?4:3)?green:ink,a,9-j*.75,3.62,.47,.44,.09);
  disc(green,8.44,1.66,3.62,.14,.08);
  for(const a of [11.22,13.51,15.8]) {
    disc(ink,a,9.92,3.65,.84,.14); disc(white,a,9.92,3.86,.72,.33);
  }
  box(dark,11.03,9.92,4.04,.22,.32,.02);
  line(dark,11.14,9.79,11.44,9.57,4.04,.09); line(dark,11.14,10.05,11.44,10.27,4.04,.09);
  line(dark,11.44,9.57,11.44,10.27,4.04,.09);
  put(new T.TorusGeometry(.33,.052,6,18,Math.PI).rotateZ(Math.PI),dark,13.51,9.96,4.04);
  for(const a of [13.2,13.82]) box(dark,a,10.06,4.04,.15,.32,.025);
  print('iD',15.48,9.73,.063,4.04,ink);
  // Instrument, full-size phones and mini-jack, facing the chair.
  for(const [a,r] of [[1.85,.63],[13.63,.63],[15.68,.39]]) {
    put(new T.CylinderGeometry(r,r,.45,24),ink,a,12,1.73);
    put(new T.TorusGeometry(r*.74,r*.21,8,32).rotateX(Math.PI/2),silver,a,12.23,1.73);
  }
  for(const [color,{p,n,i}] of batches) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(n,3));
    g.setIndex(i); geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.name='Audient iD14 MKII'; mesh.position.set(x+104.85,y+13,69); keep(mesh);
  }
}
