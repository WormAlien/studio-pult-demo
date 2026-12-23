// Detail framing belongs to this preview, not to the owner's five carousel shots.
function look(eye, target, fov) {
  const [x,y,z] = target.map((v,i) => v-eye[i]);
  return {eye, az:Math.atan2(y,x), el:Math.atan2(z,Math.hypot(x,y)), fov};
}

// Vertical field of view accommodating the subject plus some of its illuminated surround.
function fit(width, height, distance, aspect) {
  return 2*Math.atan(Math.max(height,width/aspect)/(2*distance))*180/Math.PI;
}

export function zonePose(world, n, aspect) {
  const {W,L,H} = world.room;
  if (n===1 || n===7) {
    const rear = n===7, distance = Math.min(L*.51,W*.91);
    return look([W/2,rear?L-distance:distance,H*.51], [W/2,rear?L:0,H*.50],
      fit(W*1.18,H*1.17,distance,aspect));
  }
  if (n===8) {
    const {p:[x,y],z,r} = world.lustre;
    return look([x,y-r*4,z-r*3.9], [x,y,z-r*.45], 52);
  }
  const panels = world.panels.filter(p=>p.g===n);
  if (n===3) {
    const x0=Math.min(...panels.map(p=>p.x0)), x1=Math.max(...panels.map(p=>p.x1));
    const y0=Math.min(...panels.map(p=>p.y0)), y1=Math.max(...panels.map(p=>p.y1));
    const x=(x0+x1)/2,y=(y0+y1)/2,z=H-panels[0].gap-panels[0].h;
    const eye=[x,y+(y1-y0)*.54,H*.25];
    return look(eye,[x,y,z],fit((x1-x0)*1.33,(y1-y0)*1.4,Math.hypot(eye[1]-y,z-eye[2]),aspect));
  }
  if (n===6) {
    // This zone spans two perpendicular faces: look along the room from below,
    // keeping the side rails and the ceiling panels visible together.
    const eye=[W*.27,L*.20,H*.32];
    const pose=look(eye,[W*.54,L*.64,H*.76],65);
    const {az,el}=pose, ca=Math.cos(az),sa=Math.sin(az),ce=Math.cos(el),se=Math.sin(el);
    let half=0;
    for (const p of panels) {
      const xs=p.pl==='C'?[p.x0,p.x1]:[W-p.gap];
      const ys=p.pl==='C'?[p.y0,p.y1]:[p.a,p.b];
      const zs=p.pl==='C'?[H-p.gap]:[p.zc-p.h/2,p.zc+p.h/2];
      for (const x of xs) for (const y of ys) for (const z of zs) {
        const dx=x-eye[0],dy=y-eye[1],dz=z-eye[2],along=dx*ca+dy*sa;
        const depth=along*ce+dz*se;
        half=Math.max(half,Math.abs(dy*ca-dx*sa)/(depth*aspect),Math.abs(dz*ce-along*se)/depth);
      }
    }
    return {...pose,fov:2*Math.atan(half*1.18)*180/Math.PI};
  }
  const left=panels[0].pl==='L', wall=left?0:W, direction=left?1:-1;
  const a=Math.min(...panels.map(p=>p.a)), b=Math.max(...panels.map(p=>p.b));
  const low=Math.min(...panels.map(p=>p.zc-p.h/2)), high=Math.max(...panels.map(p=>p.zc+p.h/2));
  const y=(a+b)/2, z=(low+high)/2, distance=W*.66;
  return look([wall+direction*(panels[0].gap+distance),y,z], [wall,y,z],
    fit((b-a)*1.30,(high-low)*1.32,distance,aspect));
}

export function devicePose(d, room, aspect) {
  const along=(d.a+d.b)/2, z=(d.z0+d.z1)/2, {W,L}=room;
  const target={L:[d.wallOffset,along,z],R:[W-d.wallOffset,along,z],B:[along,L-d.wallOffset,z],F:[along,d.wallOffset,z]}[d.face];
  const [x,y]={L:[1,0],R:[-1,0],F:[0,1],B:[0,-1]}[d.face];
  const width=d.b-d.a,height=d.z1-d.z0, distance=Math.min((x?W:L)*.58,Math.max(100,width*1.3));
  return look([target[0]+distance*x,target[1]+distance*y,z-4],target,fit(width*1.49,height*1.7,distance,aspect));
}
