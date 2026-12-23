// Dimensions in room centimetres. Local cloth coordinates follow placement, not the floor.
const zebra = `
  float t = p.x + p.z;
  float v = p.y + 7.*sin(.072*t + .046*p.y) + 3.*sin(.13*t - .09*p.y);
  float f = .61*v + 1.6*sin(.19*v + .08*t) + .4*sin(.32*t + .18*v);
  float stripe = sin(f) + .52*sin(.15*t - .33*v) + .25*cos(.09*v);
  float aa = max(.06, .55*fwidth(stripe));
  float ink = smoothstep(-aa, aa, stripe);
  ink = mix(ink, .5, smoothstep(1.8, 5., fwidth(f)));
  return mix(vec3(.115,.105,.13), vec3(.92,.90,.87), ink);`;

const rug = `
  vec2 q = p.xy;
  float pile = fleck(q*1.6);
  float stain = .43*fleck(q*.047) + .26*fleck(q*.145) + .19*fleck(q*.39) + .12*pile;
  float dye = smoothstep(.53,.69,stain);
  float edge = min(114.-abs(q.x),75.-abs(q.y));
  float binding = mix(.69,1.,smoothstep(.7,1.2,edge));
  return binding * (mix(vec3(.81,.80,.79),vec3(.20,.19,.22),dye) + .095*(pile-.5));`;

const noise = `
  float yarn(vec2 a) {
    vec3 h = fract(a.xyx * vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float fleck(vec2 q) {
    vec2 a=floor(q), b=fract(q);
    b=b*b*(3.-2.*b);
    float n=mix(mix(yarn(a),yarn(a+vec2(1,0)),b.x),mix(yarn(a+vec2(0,1)),yarn(a+1.),b.x),b.y);
    return mix(n,.5,smoothstep(.65,2.,max(fwidth(q.x),fwidth(q.y))));
  }`;

export function lounge({id,block,round,w,d,black,dark,keep,bakedBox,box,flat,THREE,geometries,hit,x,y}) {
  // Preserve the room's display-space output and live light uniforms. Never edit the cached flat.
  function part(g,a,b,z,color,pattern='return vec3(1.);',table=false) {
    const base=flat(color), m=base.clone();
    m.uniforms={...base.uniforms};
    const mapped=g.hasAttribute('surface');
    const vary='varying vec3 clothPos; varying vec3 shade;\n';
    m.vertexShader=vary+(mapped?'attribute vec3 surface;\n':'')+(table?'attribute vec3 finish;\n':'')+m.vertexShader.replace('void main(){',`void main(){
      clothPos=${mapped?'surface':'position'};
      shade=${table?'finish':'vec3(1.)'}*(.81+.17*normal.z-.075*normal.x+.04*normal.y);`);
    m.fragmentShader=vary+(mapped||id.startsWith('rug')?noise:'')+`vec3 printColor(vec3 p){${pattern}}\n`+
      m.fragmentShader.replace('(uColor)','(uColor * shade * printColor(clothPos))');
    geometries.add(g);
    g.addEventListener('dispose',()=>m.dispose());
    const mesh=box([x,x+w,y,y+d,0,1],m,hit);
    mesh.geometry=g;
    mesh.scale.setScalar(1);
    mesh.position.set(x+a,y+b,z);
    keep(mesh);
    return mesh;
  }

  if (id==='rugDesk'||id==='rugSofa') {
    const g=new THREE.BoxGeometry(228,150,.54);
    if (id==='rugSofa') {
      // Rotate only the silhouette; swap the print axes back into the same loom space.
      g.rotateZ(Math.PI/2);
      part(g,w/2,d/2,.37,'#ffffff',rug.replace('p.xy','vec2(p.y,-p.x)'));
    } else part(g,w/2,d/2,.37,'#ffffff',rug);
    return;
  }

  if (id==='mattram'||id==='valbjorgA'||id==='valbjorgB') {
    const checked=id==='mattram', left=id==='valbjorgA';
    // Keep the nominal arrangement footprint; compress only the visible filled cover.
    const size=(checked?40:50)*2/3, phase=checked?2:left?0:4;
    const g=new THREE.BoxGeometry(2,2,2,4,36,36), pos=g.attributes.position;
    const cloth=[];
    for (let i=0;i<pos.count;i++) {
      const u=pos.getX(i), v=pos.getY(i), t=pos.getZ(i);
      const loft=Math.sqrt(Math.max(0,(1-v*v)*(1-t*t)));
      const gather=Math.sin(14*v+4*t+phase)*t**6+.65*Math.sin(16*t+5*v+phase)*v**6;
      const fill=size*loft*(.182-.028*t+.034*gather);
      pos.setXYZ(i,u*(.32+fill)+.38*gather,
        v*(size/2-1.1*(1-t*t)),t*(size/2-1.25*(1-v*v)));
      cloth.push(v*size/2,t*size/2,Math.max(Math.abs(v),Math.abs(t)));
    }
    g.setAttribute('surface',new THREE.Float32BufferAttribute(cloth,3));
    g.rotateX(checked?-.13:left?.11:-.055).rotateY(checked?.51:left?.44:.39);
    g.computeBoundingBox();
    // Flatten the contact patch instead of balancing on a single corner.
    const floor=g.boundingBox.min.z+size*.085;
    for(let i=0;i<pos.count;i++) {
      const z=pos.getZ(i)-floor;
      pos.setZ(i,.5*(z+Math.sqrt(z*z+1)));
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    const textile=`vec2 q=p.xy;
      float nap=.13*(fleck(q*3.)-.5)+.075*(fleck(q*.87)-.5);
      float threads=sin(23.*q.x)*cos(21.*q.y);
      float weave=.09*threads*(1.-smoothstep(.06,.24,max(fwidth(q.x),fwidth(q.y))));
      float hem=1.-.24*smoothstep(.94,1.,p.z);
      float fabric=(1.+nap+weave)*hem;`;
    const checks=`vec2 wave=sin(q*1.256637);
      vec2 aa=max(vec2(.02),fwidth(q)*.65);
      vec2 cell=smoothstep(-aa,aa,wave);
      float ink=mix(cell.x,1.-cell.x,cell.y);
      float fade=smoothstep(.9,2.5,max(fwidth(q.x),fwidth(q.y)));
      return vec3(fabric*mix(mix(.095,.98,ink),.54,fade));`;
    part(g,w/2,d/2,44.4,checked?'#f4eee1':'#ae2636',textile+(checked?checks:'return vec3(fabric);'));
    return;
  }
  if (id==='sofa') {
    // Project a subdivided cube onto a rounded shell. The front hem hangs below the seat.
    function soft(width,depth,height,r,hem=false) {
      const g=new THREE.BoxGeometry(2,2,2,10,hem?40:16,10);
      const pos=g.attributes.position, v=new THREE.Vector3();
      for (let i=0;i<pos.count;i++) {
        v.fromBufferAttribute(pos,i);
        const {x:u,y:t,z:s}=v;
        v.normalize().multiplyScalar(r);
        v.x+=u*(width/2-r); v.y+=t*(depth/2-r); v.z+=s*(height/2-r);
        if (hem) {
          const drop=Math.max(0,-s)*Math.max(0,-u)**3;
          v.z-=drop*(21+1.6*Math.sin(t*17));
          v.x+=drop*(1+Math.cos(36*t));
        }
        pos.setXYZ(i,v.x,v.y,v.z);
      }
      g.computeVertexNormals();
      return g;
    }
    block(1,10,6,w-2,d-20,19,dark);
    part(soft(80,d,20,8,true),40,d/2,35,'#ffffff',zebra);
    part(soft(24,d,60,9),w-12,d/2,55,'#ffffff',zebra);
    // Same sleeping pose twice. Local origin is the crown of the backrest.
    const cat=sleepingCat(THREE);
    for(const [b,scale] of [[121,1],[74,.72]]) {
      const mesh=part(cat,w-12,b,85,'#ffffff',undefined,true);
      mesh.name='white-cat';
      mesh.scale.setScalar(scale);
    }
    return;
  }

  if (id!=='lack') return;
  // Black LACK with an empty shelf, selectable as one mesh.
  const points=[], normals=[], colors=[], grain=[], indices=[];
  const unit=new THREE.BoxGeometry();
  function board(a,b,z,width,depth,height,color,axis=0) {
    const start=points.length/3, p=unit.attributes.position;
    const c=new THREE.Color(color).convertLinearToSRGB();
    for (let i=0;i<p.count;i++) {
      points.push(a+(p.getX(i)+.5)*width-w/2,b+(p.getY(i)+.5)*depth-d/2,z+(p.getZ(i)+.5)*height);
      const [px,py,pz]=points.slice(-3);
      grain.push(axis===2?pz:py,axis===2?px+py:px+pz,axis?1:0);
      colors.push(c.r,c.g,c.b);
    }
    normals.push(...unit.attributes.normal.array);
    for (const i of unit.index.array) indices.push(i+start);
  }
  const wood='#141415';
  board(0,0,40,w,d,5,wood,1);
  for (const a of [1,w-6]) for (const b of [1,d-6]) board(a,b,0,5,5,40,wood,2);
  board(2,6,10,w-4,d-12,1.6,wood,1);

  unit.dispose();
  const g=new THREE.BufferGeometry();
  for (const [key,data] of [['position',points],['normal',normals],['finish',colors],['surface',grain]])
    g.setAttribute(key,new THREE.Float32BufferAttribute(data,3));
  g.setIndex(indices);
  const veneer=`
    float crossGrain=p.y+.44*fleck(p.xy*vec2(.046,.15));
    vec2 uv=vec2(p.x,crossGrain);
    float rings=fleck(uv*vec2(.038,.86))-.5;
    float pores=fleck(uv*vec2(.26,4.1))-.5;
    return vec3(1.)+p.z*vec3(1.,.89,.72)*(.42*rings+.36*pores);`;
  part(g,w/2,d/2,0,'#ffffff',veneer,true);
}

// Bake fur and facial accents into one indexed mesh, using the furniture shader.
function sleepingCat(T) {
  const position=[],normal=[],finish=[],index=[];
  const fur=[1,.987,.96],pink=[.89,.54,.55],ink=[.21,.17,.2];
  function append(g,color) {
    const offset=position.length/3;
    position.push(...g.attributes.position.array);
    normal.push(...g.attributes.normal.array);
    for(let i=0;i<g.attributes.position.count;i++) finish.push(...color);
    for(const i of g.index.array) index.push(i+offset);
    g.dispose();
  }
  function oval(x,y,z,a,b,c,color=fur,tilt=0) {
    append(new T.SphereGeometry(1,16,12).scale(a,b,c).rotateY(tilt).translate(x,y,z),color);
  }
  function curve(points,r,color) {
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    append(new T.TubeGeometry(path,16,r,8,false),color);
  }
  oval(0,3,7.1,10,17,8.3);
  oval(-1,11,7,9,9,8);
  curve([[3,15,6],[-2,20,5],[-9,16,4],[-10,8,3],[-10,2,3]],2.3,[.91,.90,.89]);
  oval(-10,2,3,2.3,2.8,2.3);
  oval(-8,-14,2,6,2.6,2.4);
  oval(-12,-6,-.8,2.5,2.6,6.8,fur,.38);
  oval(-14.3,-6,-6.5,2.4,2.7,2.2);
  oval(-6,-10,8,7.2,8,6.8);
  for(const s of [-1,1]) {
    const y=-10+s*5;
    for(const [x,r,h,color] of [[-5,3.8,8,fur],[-6.6,2.4,5.7,pink]])
      append(new T.ConeGeometry(r,h,8).rotateX(Math.PI/2).scale(.68,1,1)
        .rotateX(-s*.33).translate(x,y,13.8),color);
    curve([[-12.1,-10+s*4.3,8.6],[-12.85,-10+s*3,8.1],[-13.1,-10+s*1.8,8.55]],.23,ink);
    oval(-12,-10+s*1.3,6,1.9,2,1.75);
  }
  oval(-13.94,-10,6.75,.48,.93,.54,pink);
  const g=new T.BufferGeometry();
  for(const [key,data] of Object.entries({position,normal,finish}))
    g.setAttribute(key,new T.Float32BufferAttribute(data,3));
  g.setIndex(index);
  return g;
}
