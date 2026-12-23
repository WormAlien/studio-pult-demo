// Centimetres relative to the lift; the occupant faces -Y. Batch by finish
// so the room's lighting, picking and world-space yaw apply to every detail.
export function chairs({id,x,y,w,d,THREE,geometries,addMesh,flat,keep,hit}) {
  const racing=id==='tesoro', batches=new Map();
  const rubber='#14151b', shell='#22242b', leather='#30313a', alloy='#50535b';
  const piping='#dadce1', thread='#62636d', steel='#868993';
  const sides=[-1,1], tau=Math.PI*2;
  const series=(n,f)=>Array.from({length:n+1},(_,i)=>f(i/n));
  const power=(v,e)=>Math.sign(v)*Math.abs(v)**e;
  function grid(color,rows,loop=false,cap=false) {
    if (!batches.has(color)) batches.set(color,{points:[],indices:[]});
    const {points,indices}=batches.get(color), n=rows[0].length;
    for (let j=0;j<rows.length;j++) {
      const start=points.length/3;
      for (const p of rows[j]) points.push(...p);
      if (j) for (let i=0;i<(loop?n:n-1);i++) {
        const a=start+i,b=start+(i+1)%n;
        indices.push(a-n,b-n,a,b-n,b,a);
      }
      if (cap && (!j || j===rows.length-1)) for (let i=1;i<n-1;i++) {
        if (j) indices.push(start,start+i,start+i+1);
        else indices.push(start,start+i+1,start+i);
      }
    }
  }
  // Each section: station, lateral centre, depth centre, half-width,
  // half-thickness, optional scoop at the wings. Horizontal lofts run back to front.
  function loft(color,sections,horizontal=false,e=.62) {
    const rows=sections.map(([z,c,b,r,h,bow=0])=>series(23,t=>{
      const a=t*tau*23/24,u=power(Math.cos(a),e),v=power(Math.sin(a),e);
      const X=c+r*u,Y=b+h*v+bow*u*u;
      return horizontal?[X,z,Y]:[X,Y,z];
    }));
    grid(color,horizontal?rows.reverse():rows,true,true);
  }
  function cable(color,r,points,steps=points.length*2,closed=false) {
    const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)),closed);
    const g=new THREE.TubeGeometry(path,steps,r,6,closed);
    const rows=series(steps,t=>series(5,u=>{
      const i=Math.round(t*steps)*7+Math.round(u*5);
      return new THREE.Vector3().fromBufferAttribute(g.attributes.position,i).toArray();
    }));
    grid(color,rows,true,!closed);
    g.dispose();
  }
  function spindle(color,x,y,z,r,length,axis='z') {
    grid(color,sides.map(s=>series(19,t=>{
      const a=t*tau*19/20,u=r*Math.cos(a),v=r*Math.sin(a),h=s*length/2;
      if (axis==='x') return [x+h,y+u,z+v];
      if (axis==='y') return [x+v,y+h,z+u];
      return [x+u,y+v,z+h];
    })),true,true);
  }
  // Five swept, tapered legs. Twin tyres turn about a horizontal axle
  // offset from the swivel bearing, not about the vertical mounting pin.
  for (let i=0;i<5;i++) {
    const a=tau*i/5+.24,c=Math.cos(a),s=Math.sin(a);
    const at=(u,v,z)=>[c*u-s*v,s*u+c*v,z];
    grid(shell,[[2,12,3.3,2.6],[10,11.7,2.8,2.15],[24,9.7,2,1.6],[30,9,1.8,1.6],[31,8.8,1.4,1.35]].map(([u,z,b,h])=>
      series(11,t=>at(u,b*power(Math.cos(t*tau*11/12),.52),z+h*power(Math.sin(t*tau*11/12),.52)))),true,true);
    spindle(rubber,...at(29,0,7),1.45,3.6);
    cable(shell,1.35,[at(29,0,6),at(30,0,4),at(31,0,3)]);
    for (const side of sides) {
      for (const [color,profile] of [[rubber,[[.32,2.72],[.55,3],[2.05,3],[2.35,2.7]]],[shell,[[2.33,2],[2.46,1.9]]],[alloy,[[2.45,.78],[2.5,.64]]]]) {
        const rings=profile.map(([v,r])=>series(19,t=>at(31+r*Math.sin(t*tau*19/20),side*v,3+r*Math.cos(t*tau*19/20))));
        grid(color,side<0?rings.reverse():rings,true,true);
      }
    }
  }
  for (const [z,r,h,col] of [[11,5.5,7,rubber],[18,3.8,14,shell],[25,3.4,3,rubber],[31,2.25,10,steel],[36,5,4,shell]]) spindle(col,0,0,z,r,h);
  loft(rubber,[[34,0,1,6,8],[37,0,1,10,13],[41,0,1,12,16],[43,0,1,10,15]]);
  spindle(shell,0,-9,34,3.3,6);
  cable(steel,.52,[[5,1,37],[15,1,36],[20,-5,35]]);
  cable(rubber,1.16,[[19,-4,35],[21,-7,35],[22,-10,35]]);
  for (const s of sides) {
    const a=s*28;
    loft(shell,[[38,15*s,2,6,3],[40,20*s,2,8,3],[44,26*s,2,3.4,3],[48,a,2,2.3,3],[58,a,2,2,2.8]]);
    loft(alloy,[[57,a,2,1.44,2],[65,a,1,1.44,2]]);
    spindle(rubber,a+s*2,2,56,1.3,.8,'x');
    loft(rubber,[[63,a,1,2,4],[65,a,0,3,9],[66,a,-1,4,12],[68,a,-1,4.2,12.5],[69,a,-1,3.5,11.5]],false,.45);
  }
  if (racing) {
    // F710 BW: 50 cm bucket, 36 cm flat seat, 48 cm to the back,
    // 78 cm from the bottom of the shell to the crown.
    loft(shell,[[-27,0,46,19,2],[-25,0,46,23,4],[-21,0,46,24,5],[12,0,45,24,5],[22,0,45,22,4],[25,0,45,19,2]],true);
    loft(leather,[[-26,0,49,16,1],[-23,0,50,18,2],[-16,0,50,18,2.5],[10,0,49,18,2.5],[22,0,49,16,1.8]],true);
    loft(shell,[[47,0,20,17,3],[53,0,21,21,5],[73,0,23,19,5],[86,0,25,18,5],[99,0,27,24,5],[104,0,28,24,5],[112,0,29,17,5],[123,0,30,14,4.5],[126,0,30,12,3],[127,0,30,9,1]]);
    loft(leather,[[52,0,17,14,3],[68,0,17,15,4],[91,0,21,14.5,4],[102,0,23,15,4],[109,0,24,12,3]],false,.42);
    for (const s of sides) {
      loft(rubber,[[-26,20*s,48,2,1],[-20,21*s,50,4,4],[-7,21*s,51,4,6],[14,21*s,51,4,7],[22,20*s,50,3,4]],true);
      cable(piping,.23,[[18*s,-25,49],[18*s,-19,53],[18*s,-7,55.6],[18*s,10,56.6],[18*s,17,55]]);
      spindle(rubber,24*s,17,51,4.7,3,'x');
      spindle(alloy,25.6*s,17,51,2.5,.35,'x');
      spindle(shell,25.9*s,17,51,1.5,.4,'x');
      const wing=[[51,19,15,3,5],[59,19,15,4,9],[74,17.5,17,3.8,9],[85,17,19,3.5,8],[96,20,21,5,7],[102,20,23,5,6],[106,19,25,4,5],[114,15,28,2,3],[121,13,29,1,2]];
      loft(rubber,wing.map(([z,c,b,r,h])=>[z,s*c,b,r,h]));
      cable(piping,.22,wing.map(([z,c,b,r,h])=>[s*(c+r*.75),b-h*.82,z]));
      loft(piping,wing.slice(0,6).map(([z,c,b,r,h],i)=>[z,s*(c-.45),b-h+.35,[.5,2.6,2.5,2.2,1.45,.24][i],.74]));
      cable(thread,.11,[[14*s,14,67],[13*s,16.2,82],[13*s,19.8,101]]);
    }
    // Chevron stitching follows the pitch of the two upholstery inserts.
    for (let i=0;i<7;i++) {
      const z=71+4.4*i, y=-20+4.4*i;
      cable(thread,.105,series(8,t=>{const u=2*t-1,h=z+2.6*Math.abs(u);return [u*12,13+(h-68)*.174+.34*u**4,h];}));
      cable(thread,.105,series(8,t=>{const u=2*t-1,b=y+2.7*Math.abs(u);return [u*14,b,52.55-Math.max(0,b+16)/26-.62*u**3*u];}));
    }
    for (const [z,y,r,h] of [[61,9,18,8],[111,19,14,6]]) {
      loft(leather,[[-1,.72,1],[-.85,.94,3.4],[0,1,5],[.85,.94,3.4],[1,.72,1]].map(([t,k,b])=>[z+h*t,0,y,r*k,b,-1.6]));
      for (const s of sides) {
        loft(piping,[[-.95,.6,.9],[-.82,.68,3.3],[0,.71,5],[.82,.68,3.3],[.95,.6,.9]].map(([t,k,b])=>[z+h*t,s*r*k,y-b-.34,1.55,.51]));
        cable(thread,.13,[[0,y-5.2,z+h*.42],[s*2.3,y-5.15,z+h*.24],[s*1.6,y-5.1,z-h*.18],[0,y-5.05,z-h*.46]]);
      }
    }
  } else {
    // Speeder: open tensioned fabric. Both warp and weft follow the same
    // surface as the bent rim; there is no opaque plane behind the weave.
    function sling(surface,n,m,r) {
      const edge=[...series(14,t=>surface(2*t-1,0)),...series(22,t=>surface(1,t)).slice(1),...series(14,t=>surface(1-2*t,1)).slice(1),...series(22,t=>surface(-1,1-t)).slice(1,-1)];
      cable(shell,r,edge,96,true);
      for (let i=1;i<n;i++) {
        const u=i*2/n-1;
        grid(leather,series(18,v=>[surface(u-.53/n,v),surface(u+.53/n,v)]));
      }
      for (let i=1;i<m;i++) {
        const v=i/m;
        grid('#41434c',series(14,t=>[surface(2*t-1,v+.22/m),surface(2*t-1,v-.22/m)]));
      }
    }
    const end=t=>Math.pow(2*t-1,12);
    sling((u,t)=>[u*(23.8-3.4*end(t)),-26+48*t,48.6+2.2*u*u-2.6*(1-t)**12],72,75,1.9);
    sling((u,t)=>[u*(21+2.6*t-3.2*end(t)-2*Math.sin(tau*t)),21+8*t-5*Math.sin(Math.PI*t)**2*(1-t)-4.2*u*u,52+54*t],72,88,1.75);
    sling((u,t)=>[u*(15-2.2*end(t)),26-3*t-3*u*u,111+13*t],48,22,1.38);
    loft(shell,[[40,0,12,7,4],[44,0,20,7,6],[53,0,26,6,5],[65,0,27,5,4],[78,0,29,5,3],[83,0,30,4,2]]);
    loft(rubber,[[55,0,18,12,1.8,-3],[58,0,18,17,3,-3],[65,0,19,17,3,-3],[69,0,20,13,1.5,-3]]);
    for (const s of sides) {
      cable(shell,1.6,[[s*8,0,41],[s*18,3,44],[s*23,5,50]]);
      cable(alloy,2.05,[[s*16,19,53],[s*13,25,59],[s*8,29,73],[0,30,81],[-s*12,30,93],[-s*20,26,103]],24);
      cable(shell,1.32,[[s*15,16,62],[s*11,23,62],[s*4,26,62]]);
      cable(steel,.85,[[s*12,6,42],[s*12,-14,41],[s*12,-21,41]]);
    }
    spindle(shell,0,30,81,5.4,5,'y');
    spindle(alloy,0,32.7,81,3.65,.7,'y');
    spindle(rubber,0,33.2,81,2.8,.6,'y');
    cable(shell,2.6,[[0,29,102],[0,31,108],[0,30,117],[0,26,117]]);
    spindle(alloy,0,30,116,2.9,7,'x');
    loft(shell,[[-27,0,40,14,1],[-25,0,40,17,2],[-18,0,40,17,2],[-15,0,40,14,1]],true);
  }
  for (const [color,{points,indices}] of batches) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    geometries.add(g);
    const mesh=addMesh(g,flat(color),hit);
    mesh.position.set(x+w/2,y+d/2,0);
    keep(mesh);
  }
}
