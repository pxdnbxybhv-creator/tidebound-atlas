import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatState, ShipKind } from './contracts.ts';
import { SHIPS } from './world.ts';

/** Original low-poly timber river craft; local +Z is bow, local y=0 is nominal waterline.
 *  Geometry is authored in metres. Static details are batched by material.
 *  No external assets, DOM, or real-time shadow-casting lights are required. */
type Palette = {
  hull: THREE.MeshStandardMaterial; wood: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial; timber: THREE.MeshStandardMaterial;
  bamboo: THREE.MeshStandardMaterial; rope: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial; darkCloth: THREE.MeshStandardMaterial; cargo: THREE.MeshStandardMaterial;
  cargoDark: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial;
};
type Size = { length: number; beam: number; draft: number; sheer: number; kind: ShipKind };
type Visual = { kind: ShipKind; body: THREE.Group; oar?: THREE.Group; sail?: THREE.Group };
const Y = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function rand(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function texture(kind: 'wood' | 'cloth' | 'sack'): THREE.DataTexture {
  const w = kind === 'wood' ? 256 : 128, h = 128;
  const px = new Uint8Array(w * h * 4);
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const u=x/w, v=y/h, i=(y*w+x)*4;
    let shade: number;
    if (kind === 'wood') {
      // Elongated grain, slight undulation and stave seams. No recognisable third-party imagery.
      const knot = Math.sin(u * TAU * 2.0 + v * 12.0);
      const grain = Math.sin(TAU * (v * 41 + Math.sin(u * TAU * 3 + v * 5) * .25 + knot*.15));
      const fine = Math.sin(TAU * (v*91 + Math.sin(u*TAU*4 + v*13)*.40));
      const band = v*8 - Math.floor(v*8);
      const seam = Math.min(band, 1-band) < .045 ? -20 : 0;
      shade = 215 + grain*13 + fine*9 + 12*(rand(x,y)-.5) + seam;
    } else if (kind === 'cloth') {
      const weave = Math.sin(x*TAU/4)*3 + Math.sin(y*TAU/3)*3;
      shade = 229 + weave + 14*(rand(x,y)-.5) + 6*Math.sin(v*TAU*5 + u*3);
    } else {
      shade = 215 + 13*(rand(x,y)-.5) + Math.sin(x*TAU/3)*7 + Math.sin(y*TAU/3)*7;
    }
    px[i]=clamp(Math.round(shade),0,255);
    px[i+1]=px[i]; px[i+2]=px[i]; px[i+3]=255;
  }
  const tex = new THREE.DataTexture(px,w,h,THREE.RGBAFormat);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter; tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true; tex.anisotropy=4; tex.needsUpdate=true;
  return tex;
}
function palette(kind: ShipKind): Palette {
  const grain=texture('wood'), fabric=texture('cloth'), sack=texture('sack');
  const wood = (color: number, roughness=.92) => new THREE.MeshStandardMaterial({color,map:grain,roughness,metalness:0});
  const hull = new THREE.MeshStandardMaterial({
    color:kind==='skiff'?0x99704e:kind==='rice'?0x866447:0x785842,
    map:grain, roughness:.83, metalness:0, vertexColors:true, side:THREE.DoubleSide
  });
  return {hull,wood:wood(0xb2946c),rail:wood(0x6b4834),timber:wood(0x86654a),
    bamboo:wood(0xad9063),rope:new THREE.MeshStandardMaterial({color:0x958064,roughness:1}),
    cloth:new THREE.MeshStandardMaterial({color:0xc29d71,map:fabric,roughness:1,side:THREE.DoubleSide}),
    darkCloth:new THREE.MeshStandardMaterial({color:0x554b41,map:fabric,roughness:1,side:THREE.DoubleSide}),
    cargo:new THREE.MeshStandardMaterial({color:0xc3af85,map:sack,roughness:1}),
    cargoDark:new THREE.MeshStandardMaterial({color:0xa99873,map:sack,roughness:1}),
    metal:new THREE.MeshStandardMaterial({color:0x464440,roughness:.75,metalness:.25})};
}

class Batch {
  readonly parts=new Map<THREE.Material,THREE.BufferGeometry[]>();
  add(g:THREE.BufferGeometry, mat:THREE.Material, position?:THREE.Vector3, rotation?:THREE.Quaternion) {
    if (rotation) g.applyQuaternion(rotation);
    if (position) g.translate(position.x,position.y,position.z);
    if (g.index) { const unindexed=g.toNonIndexed(); g.dispose(); g=unindexed; }
    const list=this.parts.get(mat) || [];
    list.push(g); this.parts.set(mat,list);
  }
  box(w:number,h:number,l:number, x:number,y:number,z:number, mat:THREE.Material, yaw=0) {
    const q=new THREE.Quaternion().setFromAxisAngle(Y,yaw);
    this.add(new THREE.BoxGeometry(w,h,l),mat,new THREE.Vector3(x,y,z),q);
  }
  ellipsoid(x:number,y:number,z:number,rx:number,ry:number,rz:number,mat:THREE.Material) {
    const g=new THREE.SphereGeometry(1,12,8); g.scale(rx,ry,rz);
    this.add(g,mat,new THREE.Vector3(x,y,z));
  }
  line(a:THREE.Vector3,b:THREE.Vector3,r:number,mat:THREE.Material,r2=r) {
    const d=new THREE.Vector3().subVectors(b,a), len=d.length();
    if (len<1e-4) return;
    const q=new THREE.Quaternion().setFromUnitVectors(Y,d.multiplyScalar(1/len));
    this.add(new THREE.CylinderGeometry(r2,r,len,7,1),mat,new THREE.Vector3().addVectors(a,b).multiplyScalar(.5),q);
  }
  tube(points:THREE.Vector3[],r:number,mat:THREE.Material,segments=16) {
    if(points.length < 2) return;
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),segments,r,6,false),mat);
  }
  finish(parent:THREE.Group) {
    for (const [mat,parts] of this.parts) {
      const g=parts.length===1 ? parts[0] : mergeGeometries(parts, false);
      if(g) {
        const mesh=new THREE.Mesh(g,mat);
        mesh.castShadow=false; mesh.receiveShadow=false; parent.add(mesh);
      }
      if(parts.length>1) parts.forEach(p=>p.dispose());
    }
    this.parts.clear();
  }
}
function point(x:number,y:number,z:number) { return new THREE.Vector3(x,y,z); }
function size(kind:ShipKind):Size {
  const draft=SHIPS[kind].draft;
  if(kind==='skiff') return {kind,length:5.8,beam:1.72,draft,sheer:.27};
  if(kind==='rice') return {kind,length:8.5,beam:2.58,draft,sheer:.48};
  return {kind,length:8.8,beam:2.55,draft,sheer:.58};
}
function profile(s:Size,t:number) {
  // Asymmetric, slightly squarer transom, rounded midships, raised fine stem.
  const control=[.32,.66,.86,.97,1,.985,.91,.73,.46,.18,.018];
  const k=clamp(t,0,1)*(control.length-1), i=Math.min(control.length-2,Math.floor(k));
  const f=k-i;
  const width=s.beam*.5*mix(control[i],control[i+1],f);
  const keel=-s.draft * (.72+.28*Math.sin(Math.PI*t)) + s.draft*(.36*t**6+.20*(1-t)**5);
  const top=s.sheer + (s.kind==='skiff'?.14:.21)*(1-t)**5 + (s.kind==='skiff'?.19:.34)*t**5;
  return {width,keel,top,z:(t-.5)*s.length};
}
function hullPoint(s:Size,t:number,v:number,side:number,inner=false) {
  const p=profile(s,t);
  const a=v*Math.PI*.5;
  const x=side*p.width*Math.pow(Math.sin(a),.82)*(inner?.90:1);
  const keel=p.keel+(inner?.075:0), top=p.top-(inner?.035:0);
  const y=mix(keel,top,1-Math.cos(a));
  return point(x,y,p.z);
}
function makeHull(s:Size,m:THREE.Material) {
  const pos:number[]=[],uv:number[]=[],colors:number[]=[],indices:number[]=[];
  const n=28,bands=8;
  const add=(p:THREE.Vector3,t:number,v:number,inner:boolean)=>{
    const y=p.y;
    const weather=.90+Math.sin(t*32+v*12)*.035+Math.sin(t*71-v*9)*.021;
    const waterStain=y<-.02 ? .70+.20*clamp((y+s.draft)/Math.max(.1,s.draft),0,1): 1;
    const c=(inner?1:.92)*weather*waterStain;
    pos.push(p.x,p.y,p.z); uv.push(t*2.0,v); colors.push(c,c*.95,c*.88);
    return pos.length/3-1;
  };
  const quad=(a:number,b:number,c:number,d:number,flip=false)=>{
    if(flip) indices.push(a,c,b,b,c,d); else indices.push(a,b,c,b,d,c);
  };
  for(const inner of [false,true]) for(const side of [-1,1]) {
    const start=pos.length/3;
    for(let i=0;i<=n;i++) for(let j=0;j<=bands;j++) add(hullPoint(s,i/n,j/bands,side,inner),i/n,j/bands,inner);
    for(let i=0;i<n;i++) for(let j=0;j<bands;j++) {
      const a=start+i*(bands+1)+j;
      quad(a,a+1,a+bands+1,a+bands+2,(side===-1)!==inner);
    }
  }
  // Close the gunwale thickness and fore/aft transoms; leave the interior open.
  for(const side of [-1,1]) for(let i=0;i<n;i++) {
    const a=add(hullPoint(s,i/n,1,side),i/n,1,false);
    const b=add(hullPoint(s,(i+1)/n,1,side),(i+1)/n,1,false);
    const c=add(hullPoint(s,i/n,1,side,true),i/n,1,true);
    const d=add(hullPoint(s,(i+1)/n,1,side,true),(i+1)/n,1,true);
    quad(a,b,c,d,side===1);
  }
  for(const t of [0,1]) for(const inner of [false,true]) for(let j=0;j<bands;j++){
    const v=j/bands,next=(j+1)/bands;
    const a=add(hullPoint(s,t,v,-1,inner),t,v,inner);
    const b=add(hullPoint(s,t,v,+1,inner),t,v,inner);
    const c=add(hullPoint(s,t,next,-1,inner),t,next,inner);
    const d=add(hullPoint(s,t,next,+1,inner),t,next,inner);
    quad(a,b,c,d,(t===0)!==inner);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(pos.length),3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices); g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,m); mesh.name='carvel-timber-hull';
  return mesh;
}

function gunwales(s:Size,p:Palette,b:Batch) {
  for(const side of [-1,1]){
    const rail:THREE.Vector3[]=[],chine:THREE.Vector3[]=[];
    for(let i=0;i<=24;i++){
      rail.push(hullPoint(s,i/24,1,side).add(point(0,.014,0)));
      chine.push(hullPoint(s,i/24,.64,side).add(point(side*.012,0,0)));
    }
    b.tube(rail,.045,p.rail,32); b.tube(chine,.013,p.rail,24);
  }
  const front=profile(s,.985); b.box(.11,.25,.25,0,front.top+.035,front.z-.04,p.rail);
  const back=profile(s,.025); b.box(back.width*1.9,.105,.12,0,back.top-.012,back.z,p.rail);
}
function deck(s:Size,p:Palette,b:Batch) {
  const floor=Math.max(-.10, -s.draft+.15);
  // Narrow floor staves follow the tapering hull; leave bilges and ribs visible.
  for(let j=0;j<11;j++){
    const t=.125+j*.071;
    const pr=profile(s,t);
    const y=Math.max(floor,pr.keel+.12);
    // Measure usable inside width at the underside of each board, so floor
    // staves do not poke through small shallow-draught variants' sides.
    const r=clamp((y-.025-(pr.keel+.075))/(pr.top-.035-(pr.keel+.075)),0,1);
    const w=hullPoint(s,t,Math.acos(1-r)/(Math.PI*.5),1,true).x*1.84;
    b.box(w,.045,s.length*.068,0,y,pr.z,p.wood);
    b.box(w*.99,.012,.012,0,y+.028,pr.z+s.length*.034,p.rail);
  }
  const ribs=s.kind==='skiff'?[.19,.36,.54,.72,.85]:[.15,.26,.37,.48,.59,.70,.81,.88];
  for(const t of ribs){
    for(const side of [-1,1]){
      const ps=[];
      for(let j=2;j<=8;j++){
        const v=j/8;
        const a=hullPoint(s,t,v,side,true); a.x-=side*.018; a.y+=.014;
        ps.push(a);
      }
      b.tube(ps,.032,p.timber,8);
    }
    const pt=profile(s,t);
    if(s.kind==='skiff' && (t===.19||t===.54||t===.85)) {
      b.box(pt.width*1.73,.075,.31,0,pt.top-.11,pt.z,p.wood);
      for(const side of [-1,1]) b.box(.075,.13,.20,side*pt.width*.72,pt.top-.20,pt.z,p.timber);
    }
  }
  // Stern/bow short raised deck platforms, with visible seams.
  for(const t of [.075,.12,.87,.92]) {
    const pt=profile(s,t);
    b.box(pt.width*1.77,.07,.20,0,pt.top-.08,pt.z,p.timber);
  }
}
function coil(b:Batch,p:Palette,x:number,y:number,z:number,r:number) {
  const ps:THREE.Vector3[]=[];
  for(let i=0;i<=52;i++){
    const q=i/52, a=q*TAU*3.0, rr=r*(1-.77*q);
    ps.push(point(x+Math.cos(a)*rr,y+.011*q,z+Math.sin(a)*rr));
  }
  b.tube(ps,.014,p.rope,52);
}
function loaf(g:THREE.SphereGeometry) {
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const f=(x:number)=>Math.sign(x)*Math.pow(Math.abs(x),.73);
    p.setXYZ(i,f(p.getX(i)),f(p.getY(i)),f(p.getZ(i)));
  }
  g.computeVertexNormals();
  return g;
}
function cargo(s:Size,p:Palette,b:Batch) {
  // Stacked jute sacks are distinct geometry, not a single painted cuboid.
  for(let row=0;row<4;row++) for(let col=0;col<2;col++) {
    const z=-.50+row*.64+(col?.06:0), x=(col===0?-.41:.41);
    const y=.11+(row%2)*.026;
    const g=loaf(new THREE.SphereGeometry(1,12,7));
    g.scale(.40,.24,.31);
    const q=new THREE.Quaternion().setFromAxisAngle(Y,(row%2===0?.055:-.065)+(col?.06:0));
    b.add(g,(row+col)%2===0?p.cargo:p.cargoDark,point(x,y,z),q);
    if((row+col)%2===0) b.ellipsoid(x,y+.15,z+.29,.080,.065,.06,p.cargoDark);
  }
  for(let row=0;row<3;row++){
    const g=loaf(new THREE.SphereGeometry(1,12,7)); g.scale(.48,.23,.31);
    b.add(g,row===1?p.cargoDark:p.cargo,point(.035,.47,-.19+row*.59),new THREE.Quaternion().setFromAxisAngle(Y,row%2?.15:-.09));
  }
  for(const z of [-.63,.88]){
    const ps=[point(-s.beam*.44,.39,z),point(-.45,.49,z),point(-.10,.71,z),point(.18,.70,z),point(.52,.48,z),point(s.beam*.44,.40,z)];
    b.tube(ps,.023,p.rope,15);
  }
}
function canopy(s:Size,p:Palette,b:Batch) {
  // Lightweight curved mat cover. The low dark roof gives the skiff its
  // distinctive Jiangnan wupeng silhouette without exceeding bridge limits.
  const little=s.kind==='skiff';
  const z0=-s.length*(little?.20:.32),z1=s.length*(little?.10:-.06),w=s.beam*(little?.35:.40),base=little?.24:.42;
  const limit=Math.max(.15,Math.min(little?.36:.90,SHIPS[s.kind].mast-base-.05));
  const height=limit;
  const vertices:number[]=[],uv:number[]=[],idx:number[]=[];
  const nr=8,nz=6;
  for(let j=0;j<=nz;j++) {
    const z=mix(z0,z1,j/nz);
    for(let i=0;i<=nr;i++){
      const a=i/nr*Math.PI;
      vertices.push(-Math.cos(a)*w,base+Math.sin(a)*height,z);
      uv.push(i/nr,j/nz*2);
    }
  }
  for(let j=0;j<nz;j++)for(let i=0;i<nr;i++){ const a=j*(nr+1)+i;idx.push(a,a+1,a+nr+1,a+1,a+nr+2,a+nr+1); }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();b.add(g,little?p.darkCloth:p.cloth);
  for(let j=0;j<=4;j++){
    const z=mix(z0,z1,j/4), ps=[];
    for(let i=0;i<=12;i++){const a=i/12*Math.PI;ps.push(point(-Math.cos(a)*w,base+Math.sin(a)*(height+.015),z));}
    b.tube(ps,.020,p.bamboo,14);
  }
  for(const side of [-1,1]){
    b.line(point(side*w,base,z0),point(side*w,base,z1),.035,p.bamboo);
    for(const z of [z0,z1]) b.line(point(side*w,.04,z),point(side*w,base,z),.022,p.timber);
  }
}
function makeOar(p:Palette,length:number) {
  const group=new THREE.Group(), b=new Batch();
  group.name='sculling-yuloh';
  b.line(point(0,.05,.43),point(0,-.15,-length+.38),.041,p.bamboo,.027);
  const blade=new THREE.SphereGeometry(1,12,8);
  blade.scale(.132,.026,.41);
  b.add(blade,p.timber,point(0,-.14,-length+.25),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-.10));
  for(const z of [.20,.12]) b.ellipsoid(0,.035,z,.049,.049,.045,p.rope);
  b.finish(group); return group;
}
function makeSail(s:Size,p:Palette,b:Batch):THREE.Group {
  const mastTop=SHIPS.sail.mast;
  const mastZ=.55, footY=.70;
  const top=Math.max(1.25,mastTop-.035);
  const high=top-footY-.18;
  b.line(point(0,.12,mastZ),point(0,top,mastZ),.067,p.timber,.040);
  b.ellipsoid(0,top-.04,mastZ,.067,.043,.067,p.rail);
  b.line(point(0,top-.16,mastZ),point(0,s.sheer+.07,s.length*.46),.013,p.rope);
  b.line(point(0,top-.16,mastZ),point(.16,s.sheer+.08,-s.length*.40),.014,p.rope);
  const group=new THREE.Group(); group.position.set(0,footY,mastZ); group.name='battened-junk-sail';
  const bs=new Batch();
  const clothPoint=(u:number,h:number)=>{
    const lead=.18-.16*h;
    const wide=s.length*.39*(1-.46*h);
    const billow=.23*Math.sin(Math.PI*u)*(.8+.2*Math.sin(Math.PI*h));
    return point(billow,high*h+.08*u*h,lead-u*wide);
  };
  const pArray:number[]=[],uv:number[]=[],idx:number[]=[];
  const nx=14,ny=16;
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const v=clothPoint(i/nx,j/ny);
    pArray.push(v.x,v.y,v.z);uv.push(i/nx*2,j/ny);
  }
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i;idx.push(a,a+1,a+nx+1,a+1,a+nx+2,a+nx+1);}
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pArray,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();
  bs.add(g,p.cloth);
  for(let j=0;j<=5;j++){
    const h=j/5, ps=[];
    for(let i=0;i<=8;i++){const v=clothPoint(i/8,h);v.x+=.025;ps.push(v);}
    bs.tube(ps,j===0?.044:.028,j===0?p.timber:p.bamboo,14);
    const l=clothPoint(0,h);bs.line(point(0,l.y,0),l,.016,p.rope);
  }
  for(const u of [0,1]) {
    const ps=[];
    for(let i=0;i<=8;i++) ps.push(clothPoint(u,i/8));
    bs.tube(ps,.016,p.rope,12);
  }
  bs.finish(group);
  group.rotation.y=-.28;
  return group;
}

export function createBoatMesh(kind:ShipKind):THREE.Group {
  const root=new THREE.Group();root.name='boat-'+kind;
  const body=new THREE.Group(); root.add(body);
  const s=size(kind), p=palette(kind), b=new Batch();
  body.add(makeHull(s,p.hull)); gunwales(s,p,b); deck(s,p,b);
  // Small bronze-black cleats + coiled hemp line at the foredeck.
  for(const z of [-s.length*.42,s.length*.40]){
    const t=z/s.length+.5, y=profile(s,t).top-.04;
    b.box(.10,.12,.10,0,y,z,p.rail);
    b.box(.24,.044,.055,0,y+.07,z,p.metal);
  }
  coil(b,p,0,profile(s,.86).top-.03,s.length*.30,.16);
  let sail:THREE.Group|undefined, oar:THREE.Group|undefined;
  if(kind==='skiff') {
    canopy(s,p,b);
    oar=makeOar(p,1.88);oar.position.set(s.beam*.19,profile(s,.07).top+.025,-s.length*.42);oar.rotation.y=.38;
    body.add(oar);
    // A quiet little timber bailer on the middle bench.
    b.ellipsoid(-.25,.12,.35,.16,.12,.11,p.timber);
  } else if(kind==='rice') {
    cargo(s,p,b); canopy(s,p,b);
    const stowed=makeOar(p,2.55);stowed.position.set(-s.beam*.39,.42,-.18);stowed.rotation.y=-.03;
    body.add(stowed);
  } else {
    // Low hand-operated tiller behind the mast and open deck, no modern steering wheel.
    b.box(.105,.20,.11,0,.20,-s.length*.36,p.timber);
    b.line(point(0,.30,-s.length*.40),point(0,.37,-s.length*.26),.045,p.rail);
    b.box(s.beam*.95,.085,.38,0,.21,-s.length*.27,p.wood);
    sail=makeSail(s,p,b);body.add(sail);
  }
  b.finish(body);
  root.userData.boatVisual={kind,body,oar,sail} satisfies Visual;
  return root;
}

/** Root y is preserved for the caller's actual tide sample; only the child bobs. */
export function updateBoatMesh(mesh:THREE.Group, boat:BoatState, time:number):void {
  mesh.position.x=boat.position.x;
  mesh.position.z=boat.position.z;
  mesh.rotation.y=boat.heading;
  const v=mesh.userData.boatVisual as Visual|undefined;
  if(!v) return;
  const speed=Math.hypot(boat.velocity.x,boat.velocity.z);
  const moving=clamp(speed/Math.max(.5,SHIPS[v.kind].speed),0,1);
  const t=time;
  const swell=boat.grounded ? .06 : 1;
  v.body.position.y = Math.sin(t*.51)*.027*swell;
  v.body.rotation.x = (Math.sin(t*.73+.5)*.013 - moving*.016)*swell;
  v.body.rotation.z = (Math.sin(t*.66)*.025 + Math.sin(t*.19+.3)*.012)*swell;
  if(v.oar) v.oar.rotation.y=.38 + Math.sin(t*1.14)*(.035 + moving*.38);
  if(v.sail) v.sail.rotation.y=-.28 + Math.sin(t*.42)*.055*(.5+.5*moving);
}
