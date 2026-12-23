// Floor recording station. Dimensions in cm are visual estimates, not measurements.
// Local +Y points through the pop screen; arrangement rotates around the tripod.
export function microphone({THREE:T,addMesh,flat,keep,geometries,hit,x,y,w,d}) {
  const black='#171820', steel='#292b30', edge='#45474b', rubber='#0d0e11', ink='#deddd6';
  const V=([a,b,z])=>new T.Vector3(a,b,z);
  const up=V([0,1,0]), batches=new Map();
  // Bake all local rotations into the vertices. Only room yaw remains on the meshes.
  function part(g,color) {
    if (!batches.has(color)) batches.set(color,{positions:[],normals:[],indices:[]});
    const {positions,normals,indices}=batches.get(color), offset=positions.length/3;
    positions.push(...g.attributes.position.array);
    normals.push(...g.attributes.normal.array);
    for (const i of g.index.array) indices.push(offset+i);
    g.dispose();
  }
  function rod(start,end,r,color=black,n=12,top=r) {
    const a=V(start), delta=V(end).sub(a), mid=a.addScaledVector(delta,.5);
    const g=new T.CylinderGeometry(top,r,delta.length(),n);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,delta.normalize()));
    part(g.translate(mid.x,mid.y,mid.z),color);
  }
  function wire(points,r,color=black,steps=24) {
    part(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(V)),steps,r,6,false),color);
  }
  function rim(y,z,r,t,color,vertical=false) {
    const g=new T.TorusGeometry(r,t,8,56);
    if (vertical) g.rotateX(Math.PI/2);
    part(g.translate(0,y,z),color);
  }
  function shaft(lo,hi,r,color,top=r) { rod([0,0,lo],[0,0,hi],r,color,48,top); }

  const tau=2*Math.PI;
  const polar=(a,r,z)=>[Math.sin(a)*r,Math.cos(a)*r,z];
  function box(x,y,z,w,d,h,color,tilt=0) {
    part(new T.BoxGeometry(w,d,h).rotateY(tilt).translate(x,y,z),color);
  }
  // Soundking folding base, pivot pins and split compression nut.
  for (let i=0;i<3;i++) {
    const a=i*tau/3, leg=(r,z)=>polar(a,r,z);
    rod(leg(1,9),leg(28,1.2),.89,steel);
    rod(leg(25,1.9),leg(29,1.15),1.13,rubber);
    rod(leg(1,9),leg(4.5,8),1.28);
    rod(leg(2,8.7).map((v,j)=>v+polar(a+tau/4,1.4,0)[j]),
        leg(2,8.7).map((v,j)=>v-polar(a+tau/4,1.4,0)[j]),.42,edge,6);
  }
  shaft(5,12,2.55,black,1.85); shaft(12,84,1.13,steel);
  shaft(81,87,1.66,black); shaft(87,88,1.65,black,1.1); shaft(88,141,.8,steel);
  for(let i=0;i<20;i++) rod(polar(i*tau/20,1.65,82),polar(i*tau/20,1.65,86.6),.095,steel,5);
  for(const z of [81,87]) rim(0,z,1.62,.08,edge);
  for(const z of [10,130,140]) {
    rod([0,0,z],[-3.4,0,z],.36,edge);
    rod([-3,0,z],[-3.8,0,z],1,black,10);
  }
  // EA-style rear swivel leaves the centre clear for the XLR plug.
  shaft(138,141,1.23,black);
  wire([[0,0,140],[0,-5,141],[0,-7,144],[0,-7,147]],.57,steel);
  rod([-1.7,-7,147],[1.7,-7,147],1.35,black,24);
  rod([-2,-7,147],[2,-7,147],.62,edge,8);
  rod([0,-7,147],[0,-6,149],.58,steel);
  shaft(140.9,145,1,steel); shaft(144,145.7,1.65,black);
  for(const z of [145.4,149.1]) rim(0,z,6,.22,steel);
  rim(0,146,3.24,.21,edge);
  for(let i=0;i<8;i++) {
    const a=(i+.5)*tau/8;
    rod(polar(a,6,145.2),polar(a,6,149.35),.135,steel);
    for(const s of [-1,1]) {
      const b=a+s*tau/16;
      rod(polar(a,6,149.15),polar(b,3.24,146),.085,'#949397',8);
      rod(polar(a,6,145.4),polar(a+s*tau/8,6,149.15),.075,'#949397',8);
      rod(polar(b,3.24,146),polar(b,1.5,144.8),.125,steel);
    }
  }
  // TLM 103 mt, 60 x 132 mm. Broad face, tapered side and folded steel spine.
  shaft(146,146.45,2.48,black,2.83); shaft(146.45,152.1,2.83,black,2.94);
  shaft(147.7,148.9,2.89,rubber,2.91);
  shaft(152.1,152.86,3,steel); rim(0,152.8,2.96,.055,edge);
  shaft(152.85,154.8,.54,steel);
  rod([0,-.6,155.86],[0,.55,155.86],2.05,black,56);
  rod([0,.55,155.86],[0,.61,155.86],1.7,'#c8974d',56);
  rim(.62,155.86,1.78,.085,'#877250',true);
  for(let i=0;i<12;i++) {
    const a=i*tau/12, u=1.89*Math.sin(a), z=155.86+1.89*Math.cos(a);
    rod([u,.55,z],[u,.62,z],.062,edge,8);
  }
  // Elliptical sections flatten toward the crown. Leave real gaps over the diaphragm.
  const profile=[[152.82,2.95,2.95],[154,2.94,2.64],[156,2.92,2.1],
    [157.6,2.89,1.66],[158.19,2.76,1.43],[158.66,2.43,1.15],
    [158.96,1.99,.83],[159.09,1.48,.53],[159.15,.85,.27],[159.17,0,0]];
  for(let i=0;i<152;i++) {
    const a=i*tau/152;
    wire(profile.map(([z,rx,ry])=>[rx*Math.sin(a),ry*Math.cos(a),z]),.034,steel,14);
  }
  for(let j=1;j<profile.length;j++) {
    const [z,x0,y0]=profile[j-1], [end,x1,y1]=profile[j];
    const count=Math.ceil(Math.hypot(end-z,y1-y0)/.118);
    for(let k=0;k<count;k++) {
      const u=k/count, rx=x0+(x1-x0)*u, ry=y0+(y1-y0)*u;
      const ring=new T.TorusGeometry(1,.014,5,52).scale(rx,ry,2.25);
      part(ring.translate(0,0,z+(end-z)*u),edge);
    }
  }
  for(const s of [-1,1]) wire(profile.map(([z,r])=>[s*r,0,z]),.16,black,24);
  box(0,2.93,150.72,1.36,.12,1.36,ink,Math.PI/4);
  box(0,3,150.72,1.23,.05,1.23,'#d11827',Math.PI/4);
  for(const s of [-1,1]) box(s*.29,3.04,150.72,.105,.04,.64,ink);
  box(0,3.04,150.72,.11,.04,.9,ink,-.7);

  // Twin rolled edges and open threads, without alpha sorting in the room shader.
  shaft(128,131,1.45,black);
  wire([[0,0,129],[-4,6,130],[-4,13,137],[0,15,144],[0,15,148]],.395,steel,40);
  rod([0,15,146.5],[0,15,148.6],.68,black);
  for(const y of [14.7,15.3]) rim(y,156,7.65,.41,black,true);
  for(let i=-24;i<=24;i++) {
    const v=i*.3,h=Math.sqrt(7.65**2-v*v);
    rod([v,15,156-h],[v,15,156+h],.026,black,4);
    rod([-h,15,156+v],[h,15,156+v],.026,black,4);
  }

  // K271 MKII: spring rails, floating strap, closed cups and mini-XLR.
  shaft(115,117,1.35,black);
  rod([0,0,116],[13,0,116],.62); rod([13,0,116],[13,0,119],.53);
  for(const a of [7,10]) wire([[a,-8,104],[a,-8.8,112],[a,-6,117],[a,0,119],[a,6,117],[a,8.8,112],[a,8,104]],.19,steel,40);
  for(let i=-6;i<=6;i++) {
    const a=8.5+i*.29;
    wire([[a,-8,106],[a,-6.7,113],[a,0,116.8],[a,6.7,113],[a,8,106]],.19,black);
  }
  for(const s of [-1,1]) {
    const ear=(y,z=101)=>[8.5,s*y,z];
    const ring=(y,r,t,c)=>part(new T.TorusGeometry(r,t,10,48).rotateX(Math.PI/2).translate(...ear(y)),c);
    ring(4.6,3.91,1.23,rubber); ring(4.25,5.08,.055,steel);
    rod(ear(5),ear(6),4.96,black,48); rod(ear(6),ear(8.6),4.86,steel,48,3.23);
    ring(6.1,4.78,.1,edge); ring(8.5,3.3,.105,ink);
    rod(ear(8.49),ear(9.1),3.32,black,48,2.84); ring(9.06,2.85,.08,edge);
    rod(ear(9.1),ear(9.4),2.14,steel,40); ring(9.36,2.1,.066,ink);
    box(8.5,s*8.2,106.4,3.8,1.65,4.2,black);
    rod(ear(9,106.7),ear(9.4,106.7),1.52,steel,32);
    rod(ear(9.4,106.7),ear(9.5,106.7),.58,edge,12);
    // Continuous strokes, viewed from outside each cup (+Y looks toward -Y).
    const strokes=[[[0,0],[.36,1],[.72,0]],[[.14,.38],[.58,.38]],
      [[1,0],[1,1]],[[1.67,1],[1,.47],[1.68,0]],
      [[2.65,.85],[2.5,1],[2.1,1],[1.94,.83],[1.94,.17],[2.1,0],[2.65,0],[2.65,.45],[2.35,.45]]];
    const mark=([u,v])=>[8.5+s*(u-1.325),s*9.44,100.5+v];
    for(const line of strokes) for(let j=1;j<line.length;j++) rod(mark(line[j-1]),mark(line[j]),.085,ink,6);
  }
  rod([8.5,8,98],[8.5,9,94],.54,steel);
  wire([[8.5,9,94],[8,9,86],[3,3,79],[1,1,45],[1,2,6],[6,6,.6],[14,4,.6]],.18,black,48);
  wire([[0,0,141],[-5,-3,136],[-2,-1,124],[-1,-2,82],[2,-2,40],
        [2,-3,7],[5,-7,1],[12,-10,.95],[16,-6,.95]],.32,black,60);

  for (const [color,{positions,normals,indices}] of batches) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    g.setIndex(indices);
    geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.position.set(x+w/2,y+d/2,0);
    keep(mesh);
  }
}
