// Left wall, centimetres. The interior camera mirrors X: smaller Y reads right.
export function tvWall({box,flat,addMesh,geometries,THREE,room}) {
  const ink='#16171e', graphite='#30313a', metal='#90949c', ivory='#eee9dc';
  // pick() intersects even meshes without a hit. Let every ray through to the
  // original baked device/panel (including its exact world-space hit point).
  const passThrough=()=>{};
  function detail(mesh) {
    mesh.raycast=passThrough;
    mesh.userData.mountFaces=['wallL'];
    return mesh;
  }
  function block(x,X,y,Y,z,Z,color=ink) {
    return detail(box([x,X,y,Y,z,Z],flat(color)));
  }
  function custom(geometry,color) {
    geometries.add(geometry);
    return detail(addMesh(geometry,flat(color)));
  }
  function cable(points,r=.48,color=ink) {
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    custom(new THREE.TubeGeometry(curve,20,r,6,false),color);
  }
  // Batch coplanar silhouettes into one draw per ink.
  function relief(x,depth,contours,color) {
    const shapes=contours.map(points=>new THREE.Shape(points.map(([y,z])=>new THREE.Vector2(y,z))));
    const geo=new THREE.ExtrudeGeometry(shapes,{depth,bevelEnabled:false});
    geo.rotateX(Math.PI/2).rotateZ(Math.PI/2).translate(x,0,0);
    return custom(geo,color);
  }

  // room-scene Т1/Т2 + room-baked deviceDepth. Leave the dynamic screen
  // quads at x+0.04 and their full 2 cm inset clear, even when switched off.
  function bezel(x,a,b,lo,hi,trim) {
    const mid=(a+b)/2;
    for(const y of [a,b-1.9]) block(x,x+.24,y,y+1.9,lo,hi);
    block(x,x+.24,a+1.9,b-1.9,hi-1.9,hi);
    block(x,x+.28,a+1.9,b-1.9,lo,lo+1.9,trim);
    block(x+.28,x+.38,a+2,b-2,lo+.1,lo+.32,metal);
    block(x+.28,x+.41,mid-2,mid+2,lo+.8,lo+1.18,'#b6b8bb');
    block(x+.28,x+.43,a+4,a+4.55,lo+.72,lo+1.16,'#af4542');
  }
  bezel(10,336,459,130,202,'#23262e');
  bezel(25,348,448,52,112,graphite);
  block(.2,3,376,419,150,180,graphite);
  cable([[5,390,130],[6,390,125],[11,394,116],[17,395,108],[18,395,104]]);
  cable([[4,393,130],[5,394,122],[10,397,117],[16,399,108],[18,399,104]],.34,graphite);
  cable([[19,409,52],[19,408,49],[17,405,46],[16,401,43]],.55);

  // Paper cone and the red RAW mark above Toshiba.
  const z=room.H-28;
  const cone=custom(new THREE.CylinderGeometry(3.6,10,118,24),'#ceaa76');
  cone.position.set(10,398,z);
  for(const [y,r,len,color] of [[337,10,4,'#9f4532'],[333,9.6,4,graphite],[451,4.1,1,'#9b704a']]) {
    custom(new THREE.CylinderGeometry(r,r,len,20),color).position.set(10,y,z);
  }
  const logo=[[[0,0],[0,9],[6,9],[7,8],[7,5],[5,4],[8,0],[5,0],[2,4],[2,0]],
    [[8,0],[11,9],[14,9],[17,0],[15,0],[14,2],[11,2],[10,0]],
    [[16,9],[18,9],[20,3],[21,8],[23,8],[24,3],[26,9],[28,9],[25,0],[23,0],[22,4],[21,0],[19,0]]];
  const mark=paths=>paths.map(path=>path.map(([u,v])=>[403-u,z-4.5+v]));
  relief(15,3,mark(logo),'#a82d27');
  relief(18,.1,mark([[[2,6],[5,6],[5,7.4],[2,7.4]],[[11.6,4],[13.4,4],[12.5,6.8]]]),'#ceaa76');


  // Soundking cradle, white double cutaway and pointed three-a-side head.
  const cy=228;
  for(const side of [-1,1]) {
    const y=cy+side*12;
    block(8,42,y-1.2,y+1.2,0,2.4);
    cable([[12,cy,21],[20,y,9],[36,y,9],[39,y,15]],1.1);
  }
  block(11,14,226,230,2,84);
  block(14,29,226,230,79,82,graphite);
  const body=new THREE.Shape();
  body.moveTo(0,10);
  // Negative Y is the treble side. The deeper cut reaches the neck pickup.
  body.bezierCurveTo(-11,10,-16.1,13.4,-16.1,21.2);
  body.bezierCurveTo(-16.1,27,-10.5,31,-10.5,36.1);
  body.bezierCurveTo(-10.5,40.8,-15.4,44,-12.3,50.5);
  body.bezierCurveTo(-11.4,52.3,-10.1,52,-10,50.4);
  body.bezierCurveTo(-9.7,43.4,-5.3,41.7,-2.7,45.9);
  body.lineTo(2.7,50.1);
  body.bezierCurveTo(7.2,46.8,9.3,51.1,9.6,57.1);
  body.bezierCurveTo(9.7,59.6,11.4,59.6,12.4,57.6);
  body.bezierCurveTo(16.5,49.4,10.7,44.6,10.7,38.1);
  body.bezierCurveTo(10.7,32,16.1,27.5,16.1,21.4);
  body.bezierCurveTo(16.1,13.2,10.5,10,0,10);
  const shell=new THREE.ExtrudeGeometry(body,{depth:4.24,bevelSize:.36,bevelThickness:.36,bevelSegments:3,curveSegments:12});
  shell.rotateX(Math.PI/2).rotateZ(Math.PI/2).translate(29,cy,0);
  custom(shell,'#faf6e9');
  const edge=body.getPoints(14).slice(0,-1).map(p=>new THREE.Vector3(33.56,cy+p.x,p.y));
  custom(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge,true),220,.19,6,true),'#443c47');
  const black='#101016', pearl='#b0c4ba';
  const outline=[[-2.2,96],[-3.9,98.8],[-3.65,107],[-4.15,114.5],[-1,112.8],[1.9,112],[4.1,112.3],[3.65,107],[3.9,98.8],[2.2,96]];
  const face=k=>[outline.map(([u,h])=>[cy+u*k,105+(h-105)*k])];
  relief(30,3.8,face(1),pearl);
  relief(33.8,.2,face(.94),black).name='headstock';
  function disc(y,h,r,x,depth,color) {
    const g=new THREE.CylinderGeometry(r,r,depth,14).rotateZ(Math.PI/2);
    return custom(g,color).translateX(x+depth/2).translateY(y).translateZ(h);
  }
  const strings=[],frets=[],inlays=[];
  const rect=(u,h,w,t)=>[[u,h],[u+w,h],[u+w,h+t],[u,h+t]];
  const fret=n=>96-64.8*(1-2**(-n/12));
  relief(29,5,[[[cy-2.85,46.8],[cy+2.85,46.8],[cy+2.15,96],[cy-2.15,96]]],'#352427');
  block(34,35,225.6,230.4,95.7,96.2,ivory);
  for(let n=1;n<=24;n++) {
    const z=fret(n), mid=(z+fret(n-1))/2;
    const half=2.15+.7*(96-z)/49.2;
    frets.push(rect(cy-half,z,2*half,.12));
    if([3,5,7,9,12,15,17,19,21,24].includes(n)) {
      const size=Math.min(1,(mid-z)*.81);
      inlays.push([[0,1],[-.2,.42],[-1,.55],[-.8,0],[-.19,.08],[0,-1],[.19,.08],[.8,0],[1,.55],[.2,.42]]
        .map(([a,b])=>[cy+a,mid+b*size]));
    }
  }
  relief(34,.13,frets,metal).name='frets';
  relief(34,.05,inlays,pearl);
  for(const h of [34,41.5]) {
    block(33.6,34.2,223.5,232.5,h,h+4.6,graphite);
    block(34.2,34.6,224,232,h+.35,h+4.25,black);
  }
  block(33.6,34.65,224,232,30.3,32,graphite);
  for(const side of [-1,1]) for(let i=0;i<3;i++) {
    const h=100+i*3.65, post=cy+side*2.42, nut=cy+side*(1.8-i*.72);
    const bridge=cy+side*(2.55-i*1.02), end=26+(bridge-cy)*.19;
    block(31,31.8,Math.min(post,cy+side*6),Math.max(post,cy+side*6),h-.34,h+.34,metal);
    const key=new THREE.SphereGeometry(1,12,8).scale(.86,1.23,1.48);
    custom(key,'#686973').position.set(31.4,cy+side*6.35,h);
    disc(post,h,.76,34,1,metal).name='tuner';
    disc(post,h,.38,35,.24,graphite);
    disc(bridge,end,.48,33.6,.9,ink);
    block(34.65,34.85,bridge-.36,bridge+.36,30.75,31.6,metal);
    strings.push([[bridge-.06,end],[bridge-.06,31],[nut-.06,96],[post-.06,h],
      [post+.06,h],[nut+.06,96],[bridge+.06,31],[bridge+.06,end]]);
  }
  relief(34.86,.06,strings,'#d0c9be').name='strings';
  for(const [u,h] of [[-6.1,32],[-8.6,26.7],[-10.8,21.5]]) {
    disc(cy+u,h,1.19,33.6,1.9,graphite);
    disc(cy+u,h,1.07,35.5,.14,'#c4c5c8');
  }
  disc(cy-9.3,30,.78,33.6,.5,metal);
  disc(cy-9.3,30,.42,34.1,1.6,ink);

  // Low VOX combo with piping, grille, control strip and carrying handle.
  block(5,30,171,207,0,34);
  block(30,30.5,172,206,2,29,'#ba945d');
  block(30.5,31,173,205,3,28,'#433735');
  block(30,31,173,205,30,33,graphite);
  for(let y=176;y<204;y+=5) block(31,31.6,y,y+1.4,30.8,32.2,ivory);
  block(15,18,183,195,34,36,graphite);
  relief(31,.2,[[[201,26],[200,26],[199,23],[198,26],[197,26],[198.5,22],[199.5,22]],
    [[196.6,22],[196.6,26],[193.6,26],[193.6,22]],
    [[193,26],[192,26],[191.5,25],[191,26],[190,26],[191,24],[190,22],[191,22],[191.5,23],[192,22],[193,22],[192,24]]],'#dbbd85');
  block(31.2,31.3,194.4,195.8,22.8,25.2,'#433735');
}
