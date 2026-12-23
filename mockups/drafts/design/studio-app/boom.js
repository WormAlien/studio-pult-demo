// Desk-local centimetres. Soundking DD077B/W silhouette (stand model estimated),
// Shure SM7B guide pp. 6, 11: overhead yoke and 19.71 cm end-address body.
export function boom({x,y,w,d,THREE,geometries,addMesh,flat,keep,hit,black,dark}) {
  const V=(...p)=>new THREE.Vector3(...p), up=V(0,0,1), right=V(1,0,0);
  const steel='#626672', edge='#393c46', foam='#454650', rubber='#101017';
  // Bake the transforms once; one selectable desk part per finish, not per screw.
  const batches=new Map();
  function put(g,color,center,axis,local=V(0,1,0)) {
    if (axis) g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(local,axis));
    g.translate(center.x,center.y,center.z);
    if (!batches.has(color)) batches.set(color,{p:[],n:[],i:[]});
    const {p,n,i}=batches.get(color), offset=p.length/3;
    for (const j of g.index.array) i.push(offset+j);
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    g.dispose();
  }
  function pin(c,axis,r,h,color,segments=16) {
    put(new THREE.CylinderGeometry(r,r,h,segments),color,c,axis);
  }
  function bar(a,b,width,depth,color) {
    const dir=b.clone().sub(a);
    put(new THREE.BoxGeometry(width,depth,dir.length()),color,a.clone().lerp(b,.5),dir.normalize(),up);
  }
  function cable(points,r,color=black,steps=20) {
    put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),steps,r,6),color,V());
  }
  const base=V(w-2,d-27,76), elbow=V(w-10,d-24,117), tip=V(w-49,d-9,112);
  const at=(z,dx=0)=>V(base.x+dx,base.y,z);
  // C-clamp: fixed jaw on top, pressure pad against the underside at 65.5.
  for (const z of [69.5,61]) bar(at(z,-.7),at(z,3.3),1,4.8,dark);
  bar(at(61,2.8),at(70,2.8),1,4.8,dark);
  pin(at(65),up,1.45,1,black); pin(at(60.5),up,.38,8,steel);
  pin(at(56.5),right,.32,6,dark); pin(at(73),up,1.5,6,black);
  pin(at(70.6),up,1.85,1.2,edge);

  const axle=up.clone().cross(tip.clone().sub(base)).normalize();
  for (const [a,b] of [[base,elbow],[elbow,tip]]) {
    const along=b.clone().sub(a).normalize(), across=along.clone().cross(axle).normalize();
    for (const sign of [-1,1]) {
      const offset=across.clone().multiplyScalar(sign*1.35);
      bar(a.clone().add(offset),b.clone().add(offset),1.22,1.22,dark);
    }
    // Tension spring with hooked tails and a ribbed sleeve between the rails.
    const spring=t=>a.clone().lerp(b,t).addScaledVector(across,1.35-2.7*t);
    const axis=spring(1).sub(spring(0)),length=axis.length(); axis.normalize();
    pin(spring(.5),axis,.14,length,edge,8);
    pin(spring(.5),axis,.53,length*.53,edge,10);
    for (let i=-13;i<=13;i++) pin(spring(.5+i*.019),axis,.56,.22,black,8);
  }
  for (const p of [base,elbow,tip]) {
    pin(p,axle,2.18,2.55,black); pin(p,axle,1.4,2.88,edge);
    pin(p,axle,.68,3.15,steel,6);
  }

  // Pitch the capsule toward the chair, independently of the vertical suspension.
  const aim=V(-.77,.64,-.19).normalize(), side=V(aim.y,-aim.x,0).normalize();
  const pivot=tip.clone().addScaledVector(up,-12.1);
  const mic=(t,s=0,z=0)=>pivot.clone().addScaledVector(aim,t).addScaledVector(side,s).addScaledVector(up,z);
  pin(mic(0,0,9),up,1.14,6.2,black); pin(mic(0,0,9.8),up,1.35,.48,steel);
  bar(mic(0,-3.85,6.3),mic(0,3.85,6.3),.64,.64,edge);
  for (const s of [-1,1]) {
    bar(mic(0,s*3.7),mic(0,s*3.7,6.45),.55,1.45,edge);
    pin(mic(0,s*3.45),side,1.42,1.5,black);
    pin(mic(0,s*4.42),side,1.25,.9,dark);
    pin(mic(0,s*4.88),side,.57,.07,steel);
  }
  pin(mic(-1.2),aim,2.9,9.6,dark,32);
  pin(mic(-5.84),aim,3,.32,black,32);
  pin(mic(-6.04),aim,2.52,.1,edge,32);
  pin(mic(3.4),aim,3.08,.86,rubber,32);
  pin(mic(3.08),aim,3.11,.1,steel,32);
  const profile=[[0,3.65],[3,3.65],[3.125,3.93],[3.125,11.8],[3.06,12.42],
    [2.85,12.93],[2.5,13.27],[2,13.49],[1,13.6],[0,13.62]];
  put(new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),32),foam,pivot,aim);
  pin(mic(-2.35,0,7.45),up,1.04,5.2,dark);
  pin(mic(-2.35,0,9.85),up,1.09,.43,steel);
  cable([mic(-4,1,2),mic(-6,2,4),mic(-5,1,6),mic(-2.35,0,5)],.17,rubber);
  cable([mic(-2.35,0,10),mic(-3,0,13),tip.clone().add(V(6,0,1)),
    elbow.clone().add(V(-3,1,2)),elbow.clone().add(V(2,0,1)),
    base.clone().add(V(2,0,2)),at(71,4),at(62,5)],.29,rubber,60);
  for (const [color,{p,n,i}] of batches) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3)); g.setIndex(i);
    geometries.add(g);
    const mesh=addMesh(g,flat(color),hit); mesh.position.set(x,y,0); keep(mesh);
  }
}
