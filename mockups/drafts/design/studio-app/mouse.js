// Desk centimetres, +Y towards the wrist. The dock is a separate desk accessory;
// the Basilisk V2 itself is wired. Razer layout: mysupport.razer.com/a_id/3715.
export function mouse({x,y,THREE:T,geometries,addMesh,flat,keep,hit}) {
  const shell='#393b43', key='#45474f', seam='#090a0e', rubber='#202129', edge='#575b62', led='#55ff97';
  // One draw per finish, including the tread, side grip and inlaid emblem.
  const batches=new Map();
  function part(g,color,a=0,b=0,c=0) {
    if (!batches.has(color)) batches.set(color,{points:[],normals:[],indices:[]});
    const {points,normals,indices}=batches.get(color), start=points.length/3;
    const {position,normal}=g.attributes;
    for(let i=0;i<position.count;i++) {
      points.push(a+position.getX(i),b+position.getY(i),c+position.getZ(i));
      normals.push(normal.getX(i),normal.getY(i),normal.getZ(i));
    }
    for(let i=0;i<(g.index?.count??position.count);i++) indices.push(start+(g.index?g.index.getX(i):i));
    g.dispose();
  }
  function skin(color,n,m,point) {
    const g=new T.BufferGeometry(), points=[], indices=[];
    for(let j=0;j<=m;j++) for(let i=0;i<=n;i++) {
      points.push(...point(i/n,j/m));
      const k=j*(n+1)+i;
      if(i<n&&j<m) indices.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1);
    }
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setIndex(indices); g.computeVertexNormals(); part(g,color);
  }
  function line(color,r,points) {
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    part(new T.TubeGeometry(path,points.length*2,r,6,false),color);
  }
  function box(color,a,b,c,w,d,h,tilt=0) {
    part(new T.BoxGeometry(w,d,h).rotateX(tilt),color,a,b,c);
  }
  // Longitudinal stations: distance from centre, thumb and pinky shoulders,
  // crown height, transverse fall. Shoulder widths exclude the thumb shelf.
  const stations=[[-6.5,2.46,2.32,1.54,.24],[-6.15,2.94,2.76,1.83,.33],
    [-5,3.12,2.94,2.24,.41],[-3,2.95,2.84,2.97,.56],[-1,2.79,2.9,3.68,.78],
    [1,2.87,3.13,4.09,.98],[2,3.06,3.3,4.2,1.12],[3.5,3.21,3.36,3.93,1.19],
    [4.8,2.99,3.04,3.28,1.06],[5.8,2.23,2.26,2.32,.82],[6.32,1.25,1.33,1.46,.51],[6.5,.05,.06,.71,.05]];
  function section(b) {
    let i=1;
    while(i<stations.length-1&&stations[i][0]<b) i++;
    const l=stations[i-1],r=stations[i],t=(b-l[0])/(r[0]-l[0]);
    return l.map((v,k)=>v+(r[k]-v)*t);
  }
  function top(u,b,lift=0) {
    const [,left,right,h,fall]=section(b);
    const hollow=Math.max(0,Math.min(1,-b/3))*.13*Math.sin(Math.PI*u)**2;
    return [u*(u<0?left:right),b,h-fall*(.84*u*u+.16*u**4+.32*u)-hollow+lift];
  }
  const mix=(a,b,t)=>a+(b-a)*t;
  skin(seam,32,64,(i,j)=>top(2*i-1,13*j-6.5));
  // Split triggers sweep back into the palm cap; the centre spine stays recessed.
  function split(u) {return .86-1.54*Math.abs(u)+.32*u;}
  skin(shell,32,32,(i,j)=>{
    const u=2*i-1; return top(u,mix(split(u)+.06,6.5,j),.055);
  });
  for(const sign of [-1,1]) {
    skin(key,16,28,(i,j)=>{
      const u=sign*mix(.17-.065*j,.975,sign<0?1-i:i);
      return top(u,mix(-6.49,split(u)-.055,j),.06);
    });
    // Rolled lip, undercut waist, then a hard lower break above the skates.
    function flank(b,t) {
      const [a,,h]=top(sign,b), waist=Math.exp(-((b+.5)**2)/11);
      return [a*(.91+.09*t)-sign*(sign<0?.4:.12)*waist*Math.sin(Math.PI*t),b,.08+(h-.08)*t];
    }
    skin(rubber,64,12,(i,j)=>flank(sign*(13*i-6.5),j));
    for(const t of [.12,.92,1]) line(seam,t===.92?.065:.04,Array.from({length:35},(_,i)=>flank(13*i/34-6.5,t)));
    for(let k=0;k<18;k++) {
      const b=-3.6+k*.41;
      line('#303139',.027,[.26,.4,.54,.68].map(t=>flank(b+sign*t*.68,t)));
    }
  }
  for(const sign of [-1,1]) skin(seam,32,1,(i,j)=>{
    const [a,b,h]=top(sign*(1-2*i),sign*6.5); return [a*(.91+.09*j),b,.08+(h-.08)*j];
  });
  // Tapered concave wing with a raised outer rim.
  function wing(i,j) {
    const s=Math.sin(Math.PI*j);
    return [-3.03+.79*s-i*(.11+2.02*s**.62),-4.5+8.8*j,.29+.55*(1-i)**3+.19*i*i];
  }
  skin(rubber,10,32,(i,j)=>wing(1-i,j));
  skin(shell,32,3,(j,t)=>{const [a,b,h]=wing(1,1-j);return [a+.16*(1-t),b,h*t];});
  line(edge,.035,Array.from({length:25},(_,i)=>wing(1,i/24)));
  for(const [b,z,len,a] of [[-3.68,1.31,1.3,-3.18],[-2.06,2.03,1.53,-2.94],[-.38,2.41,1.59,-2.79]]) {
    box(seam,a,b,z,.66,len,.56,.21); box(edge,a-.25,b,z,.21,len-.1,.4,.21);
  }
  // Wheel axle runs across X. Two narrow light guides border the rubber tread.
  for(const a of [-.36,.36]) part(new T.CylinderGeometry(.92,.92,.095,32).rotateZ(Math.PI/2),led,a,-3.62,2.53);
  part(new T.CylinderGeometry(.945,.945,.65,32).rotateZ(Math.PI/2),rubber,0,-3.62,2.53);
  for(let i=0;i<32;i++) {
    const t=i*Math.PI/16; box(seam,0,-3.62-.95*Math.sin(t),2.53+.95*Math.cos(t),.62,.083,.08,t);
  }
  for(const b of [-1.87,-.9]) box(edge,0,b,top(0,b)[2]+.08,.66,.82,.22,.3);
  for(let k=0;k<3;k++) {
    const t=k*2*Math.PI/3;
    line(led,.044,[[0,0],[.38,.12],[.58,.49],[.32,.77],[-.05,.63],[.06,.39],[.29,.47]].map(([a,b])=>
      top((a*Math.cos(t)-b*Math.sin(t))/3.2-.05,3.85+b*Math.cos(t)+a*Math.sin(t),.093)));
  }
  // Recessed profile LED and switch face the mat on the wired model.
  box(seam,0,0,.09,4.65,11.4,.12);
  part(new T.CylinderGeometry(.12,.12,.04,12).rotateX(Math.PI/2),led,.8,2,.025);
  part(new T.CylinderGeometry(.29,.29,.05,16).rotateX(Math.PI/2),rubber,0,2,.025);
  line(rubber,.14,[[0,-6.3,.76],[0,-8,.6],[-1,-11,.22],[-4,-13,.2],[-7,-15,-.15],[-8,-21,-.15],[-8,-31,-.15],[-7,-45,-.15],[-7,-47,-.15]]);
  // Dock centre (121,38); rear edge y=34.6, ahead of the interface knobs.
  for(const [z,r,h,color] of [[.14,3.4,.28,seam],[.34,3.38,.12,led],[.61,3.34,.42,rubber]])
    part(new T.CylinderGeometry(r-.05,r,h,32).rotateX(Math.PI/2),color,13,-9,z);
  box(shell,13,-9.95,2.28,3.9,1.52,3.84,.29);
  box(seam,13,-9.47,3.86,4.6,4.1,.6,-.68);
  box(key,13,-9.23,4.16,4.28,3.76,.25,-.68);
  for(const a of [12.45,13.55]) part(new T.CylinderGeometry(.16,.16,.44,12).rotateX(Math.PI/2-.68),'#edbc63',a,-9.04,4.39);
  for(const [color,{points,normals,indices}] of batches) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    g.setIndex(indices); geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.position.set(x+108,y+47,69.35); keep(mesh);
  }
}
