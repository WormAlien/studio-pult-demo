// DT 990 PRO (250 ohm), centimetres relative to the desk. Bake the tilt
// into vertices so arrangement can still rotate the entire desk about Z.
export function headphones({x,y,THREE:T,geometries,addMesh,flat,keep,hit}) {
  const rubber='#111116', shell='#282931', steel='#404149', trim='#595962';
  const batches=new Map(), V=T.Vector3, pi=Math.PI;
  function add(g,color) {
    if (!batches.has(color)) batches.set(color,{p:[],n:[],i:[]});
    const {p,n,i}=batches.get(color), base=p.length/3;
    for (const j of g.index.array) i.push(base+j);
    p.push(...g.attributes.position.array);
    n.push(...g.attributes.normal.array);
    g.dispose();
  }
  function wire(points,r,steps=24) {
    const path=new T.CatmullRomCurve3(points.map(p=>new V(...p)));
    add(new T.TubeGeometry(path,steps,r,7),rubber);
  }
  // Swept rounded strap, from one slider to the other. The back of the
  // padded crown rests on the desk, below the axis of the earcups.
  function strap(path,r,width,color,steps) {
    const g=new T.BufferGeometry(), p=[],idx=[];
    for (let j=0;j<=steps;j++) {
      const t=j/steps;
      for (let k=0;k<12;k++) {
        const a=k*pi/6, u=Math.cos(a),v=Math.sin(a);
        const soft=q=>Math.sign(q)*Math.abs(q)**.55;
        p.push(...path(t,r*soft(u),width*soft(v)));
        const m=j*12+k,l=j*12+(k+1)%12;
        if (j) idx.push(m-12,l-12,m,m,l-12,l);
      }
    }
    for (let k=1,b=steps*12;k<11;k++) idx.push(0,k+1,k,b,b+k,b+k+1);
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setIndex(idx); g.computeVertexNormals(); add(g,color);
  }
  const bow=(t,r,z)=>{
    const a=(2*t-1)*pi/2;
    return [(8+r)*Math.sin(a),-2-(8+r)*Math.cos(a),4.85-3.12*Math.cos(a)+z];
  };
  strap(bow,.21,1.23,steel,48);
  strap((t,r,z)=>bow(.082+.836*t,r,z),.81,1.73,shell,44);
  for (const side of [-1,1]) {
    for (const a of [.31,.91]) {
      const p=bow(.5+side*a/pi,.8,0);
      add(new T.CylinderGeometry(.28,.28,.15,16).rotateZ(side*a).translate(...p),steel);
    }
    add(new T.BoxGeometry(1.14,2.35,2.98).rotateZ(side*.17).translate(side*7.92,-3,4.43),rubber);
    // Fork straddles the housing; both ends terminate on pivot pins.
    strap((t,r,w)=>{
      const a=pi*t;
      return [side*(7.15+.85*Math.sin(a)+w),5.4-(5.9+r)*Math.sin(a),5.58+(5.28+r)*Math.cos(a)-.73*Math.sin(a)];
    },.3,.47,steel,32);
    add(new T.BoxGeometry(1.12,1.77,.45).translate(side*8,-1.21,4.85),steel);
    for (const sign of [-1,1]) {
      add(new T.CylinderGeometry(.39,.39,1.36,16).rotateX(pi/2).translate(side*7.15,5.4,5.58+sign*4.94),rubber);
      add(new T.CylinderGeometry(.21,.21,.1,12).rotateX(pi/2).translate(side*7.15,5.4,5.58+sign*5.53),trim);
    }
    wire([[side*7.8,-2.3,5.42],[side*8.5,-1.8,6.5],[side*8.25,.75,7.45],[side*7,1.37,7.1]],.105);
    // Cup local Z points outwards, local X runs across the grille.
    function cup(g,color) {
      add(g.rotateY(side*1.26).translate(side*6.42,5.4,5.58),color);
    }
    function disk(r,h,z,color) {
      cup(new T.CylinderGeometry(r,r,h,48).rotateX(pi/2).translate(0,0,z),color);
    }
    function ring(r,h,z,color) {
      cup(new T.TorusGeometry(r,h,12,48).translate(0,0,z),color);
    }
    disk(4.81,1.85,0,shell);
    disk(4.93,.36,-.83,rubber);
    disk(4.56,.67,1.14,steel);
    ring(4.39,.26,1.43,shell);
    disk(4.15,.28,1.56,rubber);
    ring(3.95,.18,1.73,shell);
    disk(3.81,.1,1.74,'#85868a');
    for (const sign of [-1,1]) {
      for (let j=0;j<7;j++) {
        const h=.76+j*.44;
        cup(new T.BoxGeometry(2*Math.sqrt(3.91**2-h*h),.26,.24).translate(0,sign*h,1.9),shell);
      }
      cup(new T.BoxGeometry(.12,7.12,.18).translate(sign*1.49,0,1.86),rubber);
    }
    cup(new T.BoxGeometry(7.84,1.31,.3).translate(0,0,1.94),shell);
    disk(4.4,.31,-1.18,rubber);
    const pad=new T.TorusGeometry(3.99,1.12,20,96);
    const pos=pad.attributes.position;
    // Slight compression ripples in the velour, continuous across the seam.
    for (let j=0;j<pos.count;j++) {
      const a=Math.atan2(pos.getY(j),pos.getX(j));
      pos.setZ(j,pos.getZ(j)+.035*Math.cos(37*a)+.022*Math.sin(21*a));
    }
    pad.computeVertexNormals();
    cup(pad.translate(0,0,-2.03),'#c4c3c7');
    ring(4.88,.094,-1.54,'#93939a');
  }
  // Single-sided lead, relaxed coil and a straight run to the interface.
  wire([[-6.5,9.9,5.6],[-6.5,11.65,5.55],[-6,13.8,3],[-4,14.7,.38],[0,14.7,.18],[3,14.4,.18]],.16);
  const coil=[];
  for (let j=0;j<=144;j++) {
    const a=j*pi/6;
    coil.push([3+j/18,14.4+.67*Math.sin(a),.83-.67*Math.cos(a)]);
  }
  wire(coil,.16,288);
  wire([[11,14.4,.16],[15,14.5,.16],[17,11,.16],[16,-8,.16],[20,-11,.16],[60,-12,.16],[75,-12,.16],[79,-14,1],[80,-17,2.4]],.16,90);
  for (const [color,{p,n,i}] of batches) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(n,3));
    g.setIndex(i); geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.position.set(x+27,y+43,69);
    keep(mesh);
  }
}
