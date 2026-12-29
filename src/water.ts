import * as THREE from 'three';
import { sampleHydro } from './world.ts';
import type { Point, Scenario } from './contracts.ts';

/** All textures and geometry are generated locally. No reflection pass or runtime texture requests. */
const makeRng = (initial: number) => {
  let s = initial >>> 0;
  return () => ((s = Math.imul(1664525, s) + 1013904223 >>> 0) / 4294967296);
};

function waterGrain() {
  const n = 128, bytes = new Uint8Array(n*n*4), height = new Float32Array(n*n);
  const random = makeRng(934521);
  const waves = Array.from({length:21}, (_,i) => ({
    kx: 1 + ((i < 8 ? 9 : 19) * random() | 0),
    ky: ((random()-.5) * (i < 8 ? 12 : 22)) | 0,
    a: (0.5+random())/(i<8 ? 3.4 : 6.8),
    b: random()*Math.PI*2,
  }));
  const waveTables=waves.map(w=>Float32Array.from({length:n},(_,k)=>Math.sin(2*Math.PI*k/n+w.b)*w.a));
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    let h = 0;
    for(let k=0;k<waves.length;k++){const w=waves[k]!;h+=waveTables[k]![(w.kx*x+w.ky*y)&(n-1)]!;}
    height[y*n+x] = h;
  }
  const dim=8;
  const stones=Array.from({length:dim*dim},()=>({x:.18+.64*random(),y:.18+.64*random(),r:.16+.3*random(),c:random()}));
  for(let y=0;y<n;y++) for(let x=0;x<n;x++){
    const i = y*n+x;
    const dx=(height[y*n+((x+1)%n)]!-height[y*n+((x+n-1)%n)]!)*.5;
    const dy=(height[((y+1)%n)*n+x]!-height[((y+n-1)%n)*n+x]!)*.5;
    bytes[4*i]=Math.min(255,Math.max(0,128+155*dx));
    bytes[4*i+1]=Math.min(255,Math.max(0,128+155*dy));
    const gx=x/n*dim, gy=y/n*dim, ix=Math.floor(gx), iy=Math.floor(gy);
    let stone=.46+.12*Math.sin(.3*height[i]!)+.095*(random()-.5);
    for(let yy=-1;yy<=1;yy++) for(let xx=-1;xx<=1;xx++) {
      const v=stones[((iy+yy+dim)%dim)*dim+((ix+xx+dim)%dim)]!;
      const ax=gx-(ix+xx+v.x), ay=(gy-(iy+yy+v.y))*1.15;
      const d=Math.hypot(ax,ay)/v.r;
      if(d<1) stone=.38+.18*v.c+.25*Math.sqrt(1-d*d)-.10*ax/v.r+.08*ay/v.r;
      else if(d<1.15) stone-=.06*(1-(d-1)/.15);
    }
    bytes[4*i+2]=Math.round(255*Math.min(1,Math.max(0,stone)));
    bytes[4*i+3]=Math.round(128+92*Math.sin(height[i]!*.9));
  }
  const tex=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
  tex.name='潮面 / 碎浪与河床';tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

const vert=/* glsl */`
attribute vec4 hydro;
uniform float motion;
varying vec4 h;
varying vec3 wp;
varying vec2 warp;
void main() {
  h=hydro;
  vec3 pos=position;
  pos.y=hydro.x + 0.010*sin(pos.x*.88+pos.z*.48+motion*1.2)
                + 0.006*sin(pos.z*1.83-pos.x*.22+motion*1.39);
  wp=(modelMatrix*vec4(pos,1.)).xyz;
  vec2 xy=pos.xz;
  // Vertex-stage meanders break up tiled normals without per-pixel trig.
  warp=vec2(sin(xy.y*.137+xy.x*.048),sin(xy.x*.097-xy.y*.071));
  warp+=.31*vec2(sin(xy.x*.218+xy.y*.077),sin(xy.y*.156-xy.x*.164));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
}`;

const frag=/* glsl */`
uniform sampler2D grain;
uniform vec3 bankColor, bedColor, deepColor, skyTop, skyLow, glintColor, sun;
uniform float motion;
uniform float storm;
varying vec4 h;
varying vec3 wp;
varying vec2 warp;
void main(){
  vec2 xy=wp.xz;
  vec2 flow=h.zw;
  float phase=fract(motion*.147);
  float phaseB=fract(phase+.5);
  float blend=abs(phase*2.-1.); // discontinuous layer has zero weight at reset
  vec2 wind=vec2(.027,-.016)*motion;
  vec2 coordA=(xy-flow*phase*6.80)*vec2(.102,.143)+wind+warp*.17;
  vec2 coordB=(xy-flow*phaseB*6.80)*vec2(.102,.143)+wind+warp*.17;
  vec2 r=mix(texture2D(grain,coordA).rg,texture2D(grain,coordB).rg,blend)*2.-1.;
  vec2 rot=vec2(xy.x*.83+xy.y*.56,xy.y*.83-xy.x*.56);
  vec2 small=texture2D(grain,rot*vec2(.217,.233)-wind*.73-warp*.113).rg*2.-1.;
  vec2 slope = (r+.34*small) * (.125+.065*storm+.028*min(length(flow),1.5));
  vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 eye=normalize(cameraPosition-wp);
  float ndv=clamp(dot(eye,n),.0,1.);
  vec3 skyRay=reflect(-eye,n);
  vec3 sky=mix(skyLow,skyTop,smoothstep(.05,.89,skyRay.y));
  // Absorption reveals a warmer pebbled bed at shallow depths instead of rendering an extra pass.
  float depth=max(0.,h.y);
  float through=exp(-depth*(.48+.17*storm)/max(.60,ndv));
  vec2 bent=xy*.218+slope*min(depth,2.6)*.32;
  float stone=texture2D(grain,bent).b;
  float broad=texture2D(grain,xy*.029+vec2(.71,.26)).a;
  vec3 bed=mix(bedColor,bankColor,broad*.61)*(0.69+.61*stone);
  float caustic=pow(clamp(.5+.64*(r.x-small.y),0.,1.),5.);
  bed+=glintColor*caustic*.085*(1.-.7*storm);
  vec3 body=mix(deepColor,bed,through);
  float fresnel=.12+.64*pow(1.-ndv,3.);
  vec3 col=mix(body,sky,fresnel);
  vec3 halfway=normalize(eye+sun);
  float shine=pow(max(0.,dot(n,halfway)),140.);
  col+=glintColor*shine*(.46-.19*storm);
  // Small smooth highlights remain visible in the orthographic overview.
  float crest=smoothstep(.13,.73,r.x+.28*r.y);
  col+=skyLow*crest*(.065+.035*storm);
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function leafGeometry(){
  const pos:number[]=[], col:number[]=[], c=new THREE.Color();
  const tri=(a:number[],b:number[],d:number[],hex:number)=>{
    pos.push(...a,...b,...d);c.setHex(hex);for(let k=0;k<3;k++)col.push(c.r,c.g,c.b);
  };
  const tip=[.46,.012,0],tail=[-.34,.016,0],ridge=[-.02,.042,.004];
  const left=[-.045,.007,.144],right=[-.026,.008,-.126];
  tri(tail,left,ridge,0xb2ae61);tri(left,tip,ridge,0xd0bb72);
  tri(ridge,tip,right,0xb09858);tri(ridge,right,tail,0xa39758);
  tri([-.465,.009,-.013],tail,[-.31,.018,.016],0x735439);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));return g;
}
/** Hand-made red-tipped bamboo survey float, rendered as one instanced mesh. */
function floatGeometry(){
  const pos:number[]=[],cols:number[]=[],color=new THREE.Color();
  const add=(g:THREE.BufferGeometry,col:number)=>{
    const geom=g.index?g.toNonIndexed():g;
    const p=geom.getAttribute('position');color.setHex(col);
    for(let i=0;i<p.count;i++){
      pos.push(p.getX(i),p.getY(i),p.getZ(i));cols.push(color.r,color.g,color.b);
    }
    if(geom!==g)geom.dispose();g.dispose();
  };
  const log=(r:number,len:number,x:number,y:number,z:number,col:number)=>{
    const g=new THREE.CylinderGeometry(r*.94,r,len,7,1).rotateZ(Math.PI/2).translate(x,y,z);add(g,col);
  };
  for(const z of [-.14,.14]){
    log(.13,1.67,0,.08,z,0xcfaf70);
    log(.133,.24,.69,.08,z,0xb63f28);
    for(const x of [-.46,.40])log(.145,.055,x,.08,z,0x645441);
  }
  add(new THREE.CylinderGeometry(.026,.034,.53,5).translate(-.28,.43,0),0xc7aa73);
  const pennant=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([-.28,.69,0,-.28,.48,0,-.60,.55,.045],3));
  add(pennant,0xc54830);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));return g;
}

export function createWater(scene: THREE.Scene) {
  // Add only wet grid cells + a small underlap underneath the solid bank. Land walls mask the underlap
  // at the exact coastline with no alpha tests, z-fighting, or full-screen water outside the river.
  const dx=2.5,nx=97,nz=53,nn=nx*nz; // west/east estuary continues behind the playable cut
  const wet=new Uint8Array(nn), p:Point={x:0,z:0};
  for(let iz=0;iz<nz;iz++) for(let ix=0;ix<nx;ix++){
    p.x=Math.max(-99.99,Math.min(99.99,-120+ix*dx));p.z=-65+iz*dx;wet[iz*nx+ix]=sampleHydro(p,0,'neap').water?1:0;
  }
  const ids=new Int32Array(nn).fill(-1),positions:number[]=[],symbols:number[]=[],wetSamples:number[]=[];
  const take=(j:number)=>{
    if(ids[j]>=0)return ids[j];
    const i=positions.length/3,x=-120+(j%nx)*dx,z=-65+Math.floor(j/nx)*dx;
    positions.push(x,0,z);ids[j]=i;if(wet[j]&&Math.abs(x)<99)wetSamples.push(i);return i;
  };
  for(let iz=0;iz<nz-1;iz++) for(let ix=0;ix<nx-1;ix++){
    const a=iz*nx+ix,b=a+1,c=a+nx,d=c+1;
    if(wet[a]||wet[b]||wet[c]||wet[d]) symbols.push(take(a),take(c),take(b),take(b),take(c),take(d));
  }
  const geometry=new THREE.BufferGeometry();
  const coords=new Float32Array(positions);const count=coords.length/3;
  geometry.setAttribute('position',new THREE.BufferAttribute(coords,3));geometry.setIndex(symbols);
  geometry.boundingBox=new THREE.Box3(new THREE.Vector3(-120,-2,-65),new THREE.Vector3(120,2,65));
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),138);
  const hydro=new THREE.BufferAttribute(new Float32Array(count*4),4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('hydro',hydro);
  const palette=(c:number)=>new THREE.Color(c);
  const texture=waterGrain();
  const uniforms={
    grain:{value:texture}, motion:{value:0}, storm:{value:0},
    bankColor:{value:palette(0x9e9c70)},bedColor:{value:palette(0x6f9989)},deepColor:{value:palette(0x316566)},
    skyTop:{value:palette(0x9abec8)},skyLow:{value:palette(0xd5d6be)},glintColor:{value:palette(0xe7dec0)},
    sun:{value:new THREE.Vector3(-.40,.67,-.63).normalize()},
  };
  const material=new THREE.ShaderMaterial({uniforms,vertexShader:vert,fragmentShader:frag,side:THREE.FrontSide,transparent:false,toneMapped:true});
  const surface=new THREE.Mesh(geometry,material);surface.name='河口 / 潮面';surface.userData.water=true;scene.add(surface);
  const leafCount=44,floatCount=4;
  const lgeo=leafGeometry(),fgeo=floatGeometry();
  const particleMaterial=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  const leaves=new THREE.InstancedMesh(lgeo,particleMaterial,leafCount);
  const floats=new THREE.InstancedMesh(fgeo,particleMaterial,floatCount);
  leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);floats.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  leaves.name='河口 / 浮叶';floats.name='测流 / 朱竹流标';
  leaves.frustumCulled=false;floats.frustumCulled=false;scene.add(leaves,floats);
  const scratch=new THREE.Object3D(),zero=new THREE.Matrix4().makeScale(0,0,0),rng=makeRng(35182);
  const particles=Array.from({length:leafCount+floatCount},(_,i)=>({x:0,z:0,y:0,vx:0,vz:0,angle:rng()*Math.PI*2,size:i<leafCount?.62+.47*rng():1,life:0,phase:rng()*Math.PI*2,active:i<leafCount}));
  function sampleParticle(i:number,t:number,sc:Scenario) {
    const f=particles[i]!; p.x=f.x;p.z=f.z;
    const w=sampleHydro(p,t,sc);
    if(!w.water||w.depth<.035||Math.abs(f.x)>99.6||Math.abs(f.z)>64.6) return false;
    f.vx=w.current.x;f.vz=w.current.z;f.y=w.level+.038;return true;
  }
  function spawnLeaf(i:number,t:number,sc:Scenario){
    const f=particles[i]!;
    if(!wetSamples.length){f.active=false;return;}
    for(let k=0;k<7;k++){
      const j=wetSamples[(rng()*wetSamples.length)|0]!*3;
      f.x=coords[j]!+.65*(rng()-.5);f.z=coords[j+2]!+.65*(rng()-.5);
      f.angle=rng()*Math.PI*2;f.life=12+25*rng();f.active=true;
      if(sampleParticle(i,t,sc))return;
    }
    f.active=false;
  }
  for(let i=0;i<leafCount;i++)spawnLeaf(i,0,'neap');
  for(let i=0;i<floatCount;i++)floats.setMatrixAt(i,zero);
  let floatSlot=0;
  let particleDirty=true;
  const releaseFloat=(at:Point,t:number,sc:Scenario)=>{
    const i=leafCount+(floatSlot++%floatCount),f=particles[i]!;
    f.x=at.x+1.30;f.z=at.z+.7;
    if(!sampleParticle(i,t,sc)){f.x=at.x;f.z=at.z;if(!sampleParticle(i,t,sc))return;}
    f.angle=Math.atan2(-f.vz,f.vx);f.life=23;f.active=true;particleDirty=true;
  };
  const readHydro=(start:number,amount:number,t:number,sc:Scenario)=>{
    for(let j=0;j<amount;j++){
      const i=(start+j)%count;p.x=Math.max(-99.99,Math.min(99.99,coords[i*3]!));p.z=coords[i*3+2]!;
      const w=sampleHydro(p,t,sc);hydro.setXYZW(i,w.level,Math.max(0,w.depth),w.current.x,w.current.z);
    }
    hydro.needsUpdate=true;
  };
  readHydro(0,count,0,'neap');
  let cursor=0,lastTime=Number.NaN,lastScenario:Scenario='neap',visualTime=0,sinceParticleRead=0;
  const update=(t:number,sc:Scenario,dt:number)=>{
    const delta=t-lastTime,jump=!Number.isFinite(delta)||Math.abs(delta)>4||sc!==lastScenario;
    const elapsed=Math.min(.12,Math.max(0,dt));
    if(!jump&&!particleDirty&&elapsed===0&&delta===0)return;
    const step=jump?0:elapsed; // metres/real second, as in stepBoat; clock speed only changes the tide phase.
    if(jump){readHydro(0,count,t,sc);cursor=0;}
    else if(step>.000001&&elapsed>0){
      const n=Math.min(count,Math.max(1,Math.ceil(count*Math.min(.5,elapsed)*2.65)));
      readHydro(cursor,n,t,sc);cursor=(cursor+n)%Math.max(1,count);
    }
    // Velocity, ripples and the player-deployed float freeze together when the simulation is paused.
    visualTime=(visualTime+step)%16384;uniforms.motion.value=visualTime;
    uniforms.storm.value=sc==='storm'?1:sc==='spring'?.16:0;
    sinceParticleRead+=elapsed;
    const refresh=jump||sinceParticleRead>.105;
    if(refresh)sinceParticleRead=0;
    for(let i=0;i<particles.length;i++){
      const f=particles[i]!,isLeaf=i<leafCount;
      const batch=isLeaf?leaves:floats,idx=isLeaf?i:i-leafCount;
      if(jump&&!isLeaf&&Number.isFinite(lastTime))f.active=false;
      if(!f.active&&isLeaf&&refresh)spawnLeaf(i,t,sc);
      if(f.active) {
        f.x+=f.vx*step;f.z+=f.vz*step;f.life-=step;
        if(f.life<0 || (refresh&&!sampleParticle(i,t,sc))){
          if(isLeaf)spawnLeaf(i,t,sc);else f.active=false;
        }
      }
      if(!f.active){batch.setMatrixAt(idx,zero);continue;}
      const speed=Math.hypot(f.vx,f.vz);
      if(speed>.05&&step>0){
        const angle=Math.atan2(-f.vz,f.vx)+Math.sin(f.phase+visualTime*.3)*(isLeaf?.3:.075);
        const diff=angle-f.angle; f.angle+=Math.atan2(Math.sin(diff),Math.cos(diff))*Math.min(1,step*.9);
      }
      scratch.position.set(f.x,f.y+.017*Math.sin(f.phase+visualTime*1.6),f.z);
      scratch.rotation.set(0,f.angle,0);scratch.scale.setScalar(f.size);scratch.updateMatrix();batch.setMatrixAt(idx,scratch.matrix);
    }
    leaves.instanceMatrix.needsUpdate=true;floats.instanceMatrix.needsUpdate=true;
    lastTime=t;lastScenario=sc;particleDirty=false;
  };
  update(0,'neap',0);
  return {update,releaseFloat,dispose(){
    scene.remove(surface,leaves,floats);
    geometry.dispose();lgeo.dispose();fgeo.dispose();material.dispose();texture.dispose();particleMaterial.dispose();leaves.dispose();floats.dispose();
  }};
}
