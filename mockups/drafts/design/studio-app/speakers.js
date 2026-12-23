// One relief mesh per stand. Front is +Y; winding faces the listener.
export function foamVertices() {
  const vertices=[];
  for(let x=0;x<21;x+=3) for(let z=0;z<90;z+=3) {
    const corners=[[x,z],[x,z+3],[x+3,z+3],[x+3,z]];
    corners.forEach(([a,b],i)=>{
      const [c,d]=corners[(i+1)%4];
      vertices.push(a,0,b,c,0,d,x+1.5,3,z+1.5);
    });
  }
  return vertices;
}

export function speaker({ava,block,round,black,flat,addMesh,keep,THREE,geometries,hit,x,y,w=36,d=34}) {
  function detail(geometry,color,a,b,z) {
    geometries.add(geometry);
    const mesh=addMesh(geometry,flat(color),hit);
    mesh.position.set(x+a,y+b,z);
    keep(mesh);
    return mesh;
  }
  if(ava) {
    block(6,12.5,1.5,21,16,92,'#845842');
    block(6,28.4,2.5,21,.6,90,black);
    const foam=new THREE.BufferGeometry();
    foam.setAttribute('position',new THREE.Float32BufferAttribute(foamVertices(),3));
    foam.computeVertexNormals();
    detail(foam,'#1c1c20',6,29,2.5);
    block(7.5,6.5,93.5,18,28,1.5);
    cabinet(16.5,34.5);
    return;
  }
  // DB039B (cm). Frame and braces follow the product photo; tubing is estimated.
  const cx=w/2, cy=d/2, radius=45/Math.sqrt(3);
  const corners=[[radius,0],[-radius/2,22.5],[-radius/2,-22.5]];
  const frame=new THREE.Shape();
  frame.moveTo(...corners[0]);
  frame.lineTo(...corners[1]); frame.lineTo(...corners[2]); frame.closePath();
  for(const [a,b] of corners) {
    const hole=new THREE.Path();
    // One opening per side. Leave a solid hub and three radial braces.
    const u=-(radius/2-2.5), v=(-u-2.6)*Math.sqrt(3);
    hole.moveTo(-2.6*a/radius,-2.6*b/radius);
    for(const offset of [-v,v]) {
      hole.lineTo((a*u-b*offset)/radius,(b*u+a*offset)/radius);
    }
    hole.closePath();
    frame.holes.push(hole);
    round(cx+a*.8,cy+b*.8,.5,1.35,1,black);
  }
  detail(new THREE.ExtrudeGeometry(frame,{depth:1.6,bevelEnabled:false}),black,cx,cy,1);
  round(cx,cy,3,3.2,1.6,black);
  round(cx,cy,31,1.9,56,black);
  round(cx,cy,59,2.35,4,'#29292e');
  round(cx,cy-3,59,1.35,2.5,black,true).rotation.z=0;
  round(cx,cy,77,1.45,34,'#29292e');
  block(cx-11.5,cy-11.5,94,23,23,.4,black);
  for(const side of [-9,9]) block(cx-11,cy+side-1.5,94.4,22,3,.6,'#343439');

  cabinet(cx+14.95,cy);

  // Local axes: viewer's right, up, out. Bake the basis before keep() applies yaw.
  function cabinet(a,b) {
    const [width,height,depth]=ava?[21,34,28]:[27.5,39.4,29.9];
    // Opti17 drawing: 75 mm from top, 130 mm pitch. G2 layout estimated from RP8G2 photo.
    const hf=ava?26.5:32.85, lf=ava?13.5:16.05;
    const finish=ava?'#d3373e':'#3b3c42', rubber='#303036', voidColor='#060609';
    function put(g,color,u=0,v=0,out=0) {
      // Interior projection reverses screen X in room-baked.js.
      g.translate(u,v,out).scale(-1,1,1).rotateX(Math.PI/2).rotateZ(ava?Math.PI:Math.PI/2);
      detail(g,color,a,b,95);
    }
    function rect(w,h,r,v=0) {
      const path=new THREE.Shape(), l=-w/2, q=w/2, t=v+h;
      path.moveTo(l+r,v);path.lineTo(q-r,v);path.quadraticCurveTo(q,v,q,v+r);
      path.lineTo(q,t-r);path.quadraticCurveTo(q,t,q-r,t);path.lineTo(l+r,t);
      path.quadraticCurveTo(l,t,l,t-r);path.lineTo(l,v+r);path.quadraticCurveTo(l,v,l+r,v);
      return path;
    }
    function slab(shape,start,end,color) {
      const g=new THREE.ExtrudeGeometry(shape,{depth:end-start,bevelEnabled:false,curveSegments:40});
      // Keep the perforated face planar: bending its long triangles casts diagonal seams.
      put(g,color,0,0,start);
    }
    const outline=()=>rect(width,height,ava?.35:2);
    const face=outline(), rear=outline();
    for(const [v,r] of [[hf,ava?3.55:5.1],[lf,ava?8.95:11.3]]) {
      const hole=new THREE.Path();hole.absarc(0,v,r,0,2*Math.PI,true);face.holes.push(hole);
    }
    // Separate end plates and inset dark core; no back wall across the cones.
    const port=ava?rect(17.8,2.5,.12,29.9):rect(22.2,2.65,1.05,1.45);
    (ava?rear:face).holes.push(port);
    slab(rear,-depth,-depth+6,ava?finish:'#202025');
    slab(outline(),-depth+6,-5,ava?finish:'#202025');
    slab(face,-5,0,finish);
    put(new THREE.ShapeGeometry(port),voidColor,0,0,ava?-depth+5.8:-4.8);
    // Each lathe ends where its neighbour starts. Profiles run centre to rim.
    function turn(v,color,points,u=0,n=80) {
      const profile=points.map(([r,z])=>new THREE.Vector2(r,z));
      put(new THREE.LatheGeometry(profile,n).rotateX(Math.PI/2),color,u,v);
    }
    function screws(v,r,count,phase) {
      for(let i=0;i<count;i++) {
        const angle=phase+i*2*Math.PI/count;
        const u=r*Math.cos(angle), z=v+r*Math.sin(angle);
        turn(z,voidColor,[[0,.17],[.14,.17],[.14,.23],[.31,.23],[.36,.1]],u,12);
      }
    }
    const cap=ava?2.65:3.6, edge=ava?6.15:8.25, roll=ava?7.85:10.25;
    turn(lf,'#25252a',[[0,-.75],[cap*.35,-.84],[cap*.65,-1.14],[cap*.9,-1.68],[cap,-2.2]]);
    turn(lf,ava?'#545257':'#ffec33',[[cap,-2.2],[cap+.2,-2.3],[edge-.45,-.65],[edge-.18,-.47],[edge,-.5]]);
    turn(lf,rubber,Array.from({length:17},(_,i)=>{
      const t=i*Math.PI/16;
      return [edge+(roll-edge)*(1-Math.cos(t))/2,-.5+.82*Math.sin(t)];
    }));
    const rim=ava?8.95:11.3;
    turn(lf,'#141418',[[roll,-.5],[roll+.18,-.5],[roll+.26,-.12],[rim-.65,.09],[rim-.12,.09],[rim,0]]);
    turn(hf,'#15151a',[[0,0],[.48,-.09],[.93,-.36],[1.2,-.67],[1.3,-.96]]);
    turn(hf,'#08080b',[[1.3,-.96],[1.43,-.84],[1.58,-.98]]);
    turn(hf,'#414147',ava?[[1.58,-.98],[1.8,-.52],[2.1,-.22],[2.45,0]]:
      [[1.58,-.98],[2,-.88],[3.6,-.35],[4.25,-.18],[4.65,-.04],[4.85,0]]);
    turn(hf,'#1a1a1f',ava?[[2.45,0],[2.6,.1],[3.4,.1],[3.55,0]]:[[4.85,0],[4.98,.07],[5.1,0]]);
    screws(lf,ava?8.42:10.83,4,Math.PI/4);
    if(ava) screws(hf,3,3,Math.PI/2);
    else {
      // Geometry lettering, no texture loading or transparent decal ordering.
      const font={K:'04 02 02 00 02 24 02 20',R:'00 04 24 22 02 20',O:'00 04 24 20 00',I:'10 14',T:'04 24 14 10',8:'02 22 24 04 00 20 22'};
      function word(text,left,bottom,size,color) {
        const strokes=[];
        [...text].forEach((letter,i)=>{
          const path=font[letter].split(' ');
          path.slice(1).forEach((to,j)=>{
            const from=path[j], dx=to[0]-from[0],dy=to[1]-from[1];
            if(!dx&&!dy)return;
            const len=Math.hypot(dx,dy), nx=-dy*.24/len,ny=dx*.24/len;
            for(const [pt,side] of [[from,1],[from,-1],[to,1],[to,1],[from,-1],[to,-1]])
              strokes.push((i*3.3+Number(pt[0])+side*nx)*size,(Number(pt[1])+side*ny)*size,0);
          });
        });
        const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(strokes,3));g.computeVertexNormals();
        put(g,color,left,bottom,.19);
      }
      put(new THREE.BoxGeometry(4.9,1.9,.12),black,-9,32,.06);
      turn(32,'#ffce14',[[0,.17],[.57,.17]],-10.55,24);
      word('KRK',-9.55,31.49,.26,'#ffffff');
      word('ROKIT',6.55,31.5,.25,'#eeeeee');word('8',10.8,31.5,.25,'#ffce14');
    }
  }
}
