import * as THREE from 'three';
import { sampleHydro } from './world';
import type { Point, Scenario } from './contracts';

// A real, continuous heightfield, cut against the same hydrography that drives boats.
// This is an invented lower-Yangtze tributary, not a reconstruction of a particular town.
export function createScenery(scene: THREE.Scene) {
  const root = new THREE.Group(); root.name='Estuary banks & settlements'; scene.add(root);
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let seed=691037;
  const random=()=>{seed=Math.imul(seed,1664525)+1013904223|0;return (seed>>>0)/4294967296;};
  const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
  const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
  const gaussian=(x:number,z:number,cx:number,cz:number,sx:number,sz:number)=>Math.exp(-(((x-cx)/sx)**2+((z-cz)/sz)**2));
  // World-space value noise, not periodic stripes. The same field spans the whole landscape.
  function hash(x:number,z:number){let h=Math.imul(x,374761393)+Math.imul(z,668265263)|0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/2147483648-1;}
  function noise(x:number,z:number,s:number){x/=s;z/=s;const a=Math.floor(x),b=Math.floor(z),tx=x-a,tz=z-b,u=tx*tx*(3-2*tx),v=tz*tz*(3-2*tz);return mix(mix(hash(a,b),hash(a+1,b),u),mix(hash(a,b+1),hash(a+1,b+1),u),v);}
  const n=(x:number,z:number)=>noise(x,z,19)*.56+noise(x+17,z-29,7)*.32+noise(x-43,z+31,2.2)*.12;
  const water=(x:number,z:number)=>sampleHydro({x:clamp(x,-100,100),z},0,'neap').water;
  function own<T extends THREE.BufferGeometry>(g:T){geometries.add(g);return g;}
  function mat(props:THREE.MeshStandardMaterialParameters){const m=new THREE.MeshStandardMaterial(props);materials.add(m);return m;}
  function grain(mode:'ground'|'plaster'|'roof'|'wood'|'stone'){
    const size=128, data=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      const a=x/size*Math.PI*2,b=y/size*Math.PI*2;
      const rnd=random()-.5;
      let v=238+rnd*14; // a fine random grain; low-frequency vegetation patterns come from real vertex colours.
      if(mode==='plaster') v=235+5*noise(x,y,19)+3*noise(x+5,y,6)+rnd*11;
      if(mode==='roof') {const row=y%16,col=(x+((y>>4)%2)*8)%16;v=200+22*Math.sin(col/16*Math.PI)+rnd*10; if(row<2)v-=43;if(col===0)v-=35;}
      if(mode==='wood')v=222+12*Math.sin(a*9+Math.sin(b*3)*.8)+rnd*16-(x%32<2?12:0);
      if(mode==='stone')v=231+7*noise(x,y,18)+5*noise(x+11,y-23,5)+rnd*18;
      const j=(y*size+x)*4;data[j]=data[j+1]=data[j+2]=clamp(v,0,255);data[j+3]=255;
    }
    const t=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);t.colorSpace=THREE.SRGBColorSpace;
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;textures.add(t);return t;
  }
  const groundTex=grain('ground'), stoneTex=grain('stone'), roofTex=grain('roof');
  roofTex.repeat.set(2,1);
  const terrainMat=mat({vertexColors:true,roughness:.99,map:groundTex});
  const shoreMat=mat({vertexColors:true,roughness:.93,map:stoneTex,side:THREE.DoubleSide});
  const plasterMat=mat({roughness:.94,map:grain('plaster')});
  const masonry=mat({roughness:.95,map:stoneTex});
  const timber=mat({roughness:.83,map:grain('wood')});
  const ceramic=mat({roughness:.77,map:roofTex,side:THREE.DoubleSide});
  const foliage=mat({roughness:1});
  const reeds=mat({roughness:1,side:THREE.DoubleSide});
  const iron=mat({roughness:.5,metalness:.35});

  const x0=-156,x1=156,z0=-145,z1=99,step=2;
  const nx=Math.round((x1-x0)/step)+1,nz=Math.round((z1-z0)/step)+1;
  const dry=new Uint8Array(nx*nz), d=new Float32Array(nx*nz);
  const at=(i:number,j:number)=>j*nx+i;
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const k=at(i,j);dry[k]=water(x0+i*step,z0+j*step)?0:1;d[k]=dry[k]?1000:0;}
  // Chamfer distance from the permanent water footprint: smooth, gently raised inland banks.
  const pass=(back:boolean)=>{for(let a=0;a<nz;a++)for(let b=0;b<nx;b++){
    const i=back?nx-1-b:b,j=back?nz-1-a:a,k=at(i,j),s=back?1:-1;
    if(i+s>=0&&i+s<nx)d[k]=Math.min(d[k],d[at(i+s,j)]+step);
    if(j+s>=0&&j+s<nz){d[k]=Math.min(d[k],d[at(i,j+s)]+step); for(const di of [-1,1])if(i+di>=0&&i+di<nx)d[k]=Math.min(d[k],d[at(i+di,j+s)]+step*Math.SQRT2);}
  }};pass(false);pass(true);
  function bankDistance(x:number,z:number){
    const a=clamp((x-x0)/step,0,nx-1.00001),b=clamp((z-z0)/step,0,nz-1.00001);const i=Math.floor(a),j=Math.floor(b);
    return mix(mix(d[at(i,j)],d[at(i+1,j)],a-i),mix(d[at(i,j+1)],d[at(i+1,j+1)],a-i),b-j);
  }
  function height(x:number,z:number,edge=false){
    const distance=edge?0:Math.max(0,bankDistance(x,z)-step*.5);
    const lip=1.14+n(x,z)*.10; // above peak spring/storm tide; submerged banks continue below low water.
    const blend=Math.min(1,distance/14),northWeight=clamp((-z-38)/16,0,1),southWeight=clamp((z-37)/23,0,1);
    const hills=8.6*gaussian(x,z,-99,-67,27,21)+14.5*gaussian(x,z,-43,-76,35,22)+8.5*gaussian(x,z,13,-57,25,19)+16*gaussian(x,z,61,-76,32,26)+11*gaussian(x,z,123,-66,33,24)+23*gaussian(x,z,28,-117,61,37)+18*gaussian(x,z,-110,-120,37,28);
    const foreground=southWeight*(2.0*gaussian(x,z,-76,69,30,27)+3.4*gaussian(x,z,27,85,46,29)+2.5*gaussian(x,z,107,75,32,24));
    return lip+Math.min(distance,10)*.097+Math.min(Math.max(0,distance-10),42)*.042+blend*(northWeight*hills+foreground+n(x,z)*1.0);
  }
  const soil=new THREE.Color(0xa39b75), grass=new THREE.Color(0x6d835d), moss=new THREE.Color(0x88976a), deep=new THREE.Color(0x4c6453), wet=new THREE.Color(0x657067), rock=new THREE.Color(0x969888);
  function terrainColor(x:number,z:number,h:number,edge=false){
    const shore=edge?0:Math.max(0,bankDistance(x,z)-1),v=n(x,z),c=soil.clone().lerp(grass,clamp(shore/6.5,0,1));
    // Broad, irregular patches of sandy silt, olive grasses and darker hill scrub.
    c.lerp(moss,clamp(.29+v*.71,0,.65)); if(z<-42)c.lerp(deep,clamp((h-3)/19,0,.74));
    c.lerp(rock,clamp((noise(x+12,z-6,11)-.55)*.32,0,.13));
    return c.multiplyScalar(1+v*.19);
  }
  type V={x:number;z:number;land:boolean;edge?:boolean};
  const pos:number[]=[], cols:number[]=[], uv:number[]=[], ind:number[]=[], vertexIds=new Map<string,number>();
  const bankPos:number[]=[],bankCols:number[]=[],bankUv:number[]=[];
  const coast:Point[]=[];
  function vertex(p:V){const key=`${p.x.toFixed(4)},${p.z.toFixed(4)}`;const prev=vertexIds.get(key);if(prev!==undefined)return prev;
    const idx=pos.length/3,h=height(p.x,p.z,p.edge),c=terrainColor(p.x,p.z,h,p.edge);
    pos.push(p.x,h,p.z);cols.push(c.r,c.g,c.b);uv.push(p.x*.28,p.z*.28);vertexIds.set(key,idx);return idx;}
  function intersection(a:V,b:V):V{let land=a.land?a:b,sea=a.land?b:a;for(let k=0;k<9;k++){
    const x=(land.x+sea.x)/2,z=(land.z+sea.z)/2,p={x,z,land:!water(x,z)};if(p.land)land=p;else sea=p;
  }return {x:(land.x+sea.x)/2,z:(land.z+sea.z)/2,land:true,edge:true};}
  function bank(a:V,b:V){
    coast.push({x:(a.x+b.x)*.5,z:(a.z+b.z)*.5});
    const ha=height(a.x,a.z,true),hb=height(b.x,b.z,true),len=Math.hypot(a.x-b.x,a.z-b.z);
    const pts=[[a.x,ha,a.z],[b.x,hb,b.z],[b.x,-2.1,b.z],[a.x,-2.1,a.z]];
    for(const i of [0,1,2,0,2,3]){const p=pts[i],c=wet.clone().lerp(rock,clamp((p[1]+.15)/1.25,0,1));bankPos.push(...p);bankCols.push(c.r,c.g,c.b);bankUv.push((a.x+a.z)*.29+(i===1||i===2?len*.29:0),p[1]*.45);}
  }
  function tri(v:V[]){const poly:V[]=[],edges:V[]=[];for(let k=0;k<3;k++){const a=v[k],b=v[(k+1)%3];if(a.land)poly.push(a);if(a.land!==b.land){const p=intersection(a,b);poly.push(p);edges.push(p);}}
    for(let i=1;i+1<poly.length;i++)ind.push(vertex(poly[0]),vertex(poly[i]),vertex(poly[i+1]));if(edges.length===2)bank(edges[0],edges[1]);}
  for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){
    const v=(a:number,b:number):V=>({x:x0+a*step,z:z0+b*step,land:!!dry[at(a,b)]});
    const a=v(i,j),b=v(i+1,j),c=v(i,j+1),e=v(i+1,j+1);tri([a,c,e]);tri([a,e,b]);}
  function mesh(name:string,p:number[],c:number[],u:number[],material:THREE.Material,indices?:number[]){
    const g=own(new THREE.BufferGeometry());g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));if(indices)g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();const m=new THREE.Mesh(g,material);m.name=name;root.add(m);return m;
  }
  mesh('Continuous land',pos,cols,uv,terrainMat,ind);mesh('Exposed submerged banks',bankPos,bankCols,bankUv,shoreMat);
  // Hills and outskirts are part of the very same heightfield; no hard seam at map boundaries.

  // All architecture and vegetation use instancing: a handful of draw calls even for hundreds of details.
  type Batch={geometry:THREE.BufferGeometry;material:THREE.Material;items:{m:THREE.Matrix4;c:THREE.Color}[]};
  const batches=new Map<string,Batch>();
  const box=own(new THREE.BoxGeometry(1,1,1)), cylinder=own(new THREE.CylinderGeometry(.38,.5,1,9)), beamCylinder=own(new THREE.CylinderGeometry(.5,.5,1,8));
  function foliageVolume(detail:number){const g=own(new THREE.IcosahedronGeometry(1,detail)),a=g.getAttribute('position');
    for(let i=0;i<a.count;i++){const x=a.getX(i),y=a.getY(i),z=a.getZ(i);const r=1+.12*Math.sin(x*10+y*8)*Math.cos(z*9-y*4)+.06*Math.cos(x*21-z*18);a.setXYZ(i,x*r,y*r,z*r);}a.needsUpdate=true;g.computeBoundingSphere();return g;}
  const sphere=foliageVolume(2), sphereLow=foliageVolume(1), sphereFar=foliageVolume(0);
  const roof=own(new THREE.BufferGeometry());{
    const p:number[]=[],u:number[]=[],ix:number[]=[];const N=12,M=10;
    for(let j=0;j<=M;j++)for(let i=0;i<=N;i++){const x=i/N-.5,z=j/M-.5,t=1-Math.abs(z)*2;const y=Math.pow(t,1.42)+Math.pow(Math.abs(x)*2,5)*Math.pow(1-t,3)*.14;p.push(x,y,z);u.push(i/N,j/M);if(i<N&&j<M){const k=j*(N+1)+i;ix.push(k,k+N+1,k+N+2,k,k+N+2,k+1);}}
    roof.setAttribute('position',new THREE.Float32BufferAttribute(p,3));roof.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));roof.setIndex(ix);roof.computeVertexNormals();}
  const gable=own(new THREE.BufferGeometry());gable.setAttribute('position',new THREE.Float32BufferAttribute([-.5,0,-.5,-.5,0,.5,-.5,1,0,.5,0,.5,.5,0,-.5,.5,1,0],3));gable.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,.5,1,0,0,1,0,.5,1],2));gable.computeVertexNormals();
  const blade=own(new THREE.BufferGeometry());{const p:number[]=[],ix:number[]=[];for(let i=0;i<6;i++){const t=i/5,w=.5*(1-t)*(.8+.2*Math.sin(t*2));p.push(-w,t,.36*t*t,w,t,.36*t*t);if(i<5){const j=i*2;ix.push(j,j+1,j+3,j,j+3,j+2);}}blade.setAttribute('position',new THREE.Float32BufferAttribute(p,3));blade.computeVertexNormals();}
  const q=new THREE.Quaternion(), v1=new THREE.Vector3(),v2=new THREE.Vector3(),scale=new THREE.Vector3(),axis=new THREE.Vector3(0,1,0);
  function instance(id:string,g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,color:number|THREE.Color,yaw=0,rx=0,rz=0){
    let b=batches.get(id);if(!b){b={geometry:g,material:m,items:[]};batches.set(id,b);}q.setFromEuler(new THREE.Euler(rx,yaw,rz,'YXZ'));b.items.push({m:new THREE.Matrix4().compose(v1.set(x,y,z),q,scale.set(sx,sy,sz)),c:new THREE.Color(color)});}
  function cub(id:string,m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,color:number|THREE.Color,yaw=0,rx=0,rz=0){instance(id,box,m,x,y,z,sx,sy,sz,color,yaw,rx,rz);}
  function rod(id:string,m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r:number,color:number|THREE.Color,taper=false){let bt=batches.get(id);if(!bt){bt={geometry:taper?cylinder:beamCylinder,material:m,items:[]};batches.set(id,bt);}v2.subVectors(b,a);const h=v2.length();if(h<.001)return;q.setFromUnitVectors(axis,v2.multiplyScalar(1/h));const mid=v1.copy(a).add(b).multiplyScalar(.5);bt.items.push({m:new THREE.Matrix4().compose(mid,q,scale.set(r*2,h,r*2)),c:new THREE.Color(color)});}
  const isDry=(x:number,z:number,w=1,l=1)=>[[0,0],[-.52,-.52],[-.52,.52],[.52,-.52],[.52,.52]].every(([a,b])=>!water(x+a*w,z+b*l));
  function shore(x:number,side:number){for(let z=side*64;Math.abs(z)<66;z-=side*.5){if(water(x,z)){let a=z,b=z+side*.5;for(let k=0;k<6;k++){const c=(a+b)*.5;if(water(x,c))a=c;else b=c;}return b;}if(side*z< -64)break;}return null;}
  const occupied:{x:number;z:number;r:number}[]=[];
  const pathPos:number[]=[],pathCols:number[]=[],pathUv:number[]=[],pathIx:number[]=[];
  const shadowPos:number[]=[],shadowCols:number[]=[];
  function surfaceY(x:number,z:number){const fx=clamp((x-x0)/step,0,nx-1.001),fz=clamp((z-z0)/step,0,nz-1.001),i=Math.floor(fx),j=Math.floor(fz),a=fx-i,b=fz-j;
    if(!dry[at(i,j)]||!dry[at(i+1,j)]||!dry[at(i,j+1)]||!dry[at(i+1,j+1)])return height(x,z);
    const y00=height(x0+i*step,z0+j*step),y11=height(x0+(i+1)*step,z0+(j+1)*step);
    return b>=a?y00*(1-b)+height(x0+i*step,z0+(j+1)*step)*(b-a)+y11*a:y00*(1-a)+height(x0+(i+1)*step,z0+j*step)*(a-b)+y11*b;
  }
  function footpath(points:Point[],width=.9){const clay=new THREE.Color(0xa69a7b);let last=-1;
    for(let k=1;k<points.length;k++){const a=points[k-1],b=points[k],length=Math.hypot(b.x-a.x,b.z-a.z);if(length<.05)continue;const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length,segments=Math.ceil(length/.72);
      for(let j=k===1?0:1;j<=segments;j++){const t=j/segments,x=mix(a.x,b.x,t),z=mix(a.z,b.z,t),w=width*(.82+.14*noise(x,z,3));
        if(water(x,z)||water(x-dz*w,z+dx*w)||water(x+dz*w,z-dx*w)){last=-1;continue;}const id=pathPos.length/3;
        for(const s of [-1,0,1]){const px=x-dz*s*w*.5,pz=z+dx*s*w*.5,y=surfaceY(px,pz)+.045,c=terrainColor(px,pz,y).lerp(clay,s===0?.87:.18);pathPos.push(px,y,pz);pathCols.push(c.r,c.g,c.b);pathUv.push(px*.32,pz*.32);}
        if(last>=0)for(let s=0;s<2;s++)pathIx.push(last+s,id+s,last+s+1,last+s+1,id+s,id+s+1);last=id;
      }
    }
  }
  function shadow(x:number,z:number,rx:number,rz:number,amount:number){if(!isDry(x,z,rx*2,rz*2))return;const c=new THREE.Color(0x243d2c);const center=[x,surfaceY(x,z)+.065,z];const ring=(a:number)=>{const px=x+Math.cos(a)*rx,pz=z+Math.sin(a)*rz;return [px,surfaceY(px,pz)+.065,pz];};for(let i=0;i<10;i++){shadowPos.push(...center,...ring((i+1)*Math.PI/5),...ring(i*Math.PI/5));shadowCols.push(c.r,c.g,c.b,amount,c.r,c.g,c.b,0,c.r,c.g,c.b,0);}}
  function house(x:number,z:number,yaw:number,w:number,l:number,h:number,warehouse=false){if(!isDry(x,z,w+2,l+2))return false;
    if(occupied.some(o=>Math.hypot(o.x-x,o.z-z)<o.r+Math.max(w,l)*.48))return false;
    occupied.push({x,z,r:Math.max(w,l)*.54});shadow(x+.55,z-.32,w*.73,l*.70,.29);
    const floor=height(x,z)+.20,ct=Math.cos(yaw),st=Math.sin(yaw),rise=l*.29,roofY=floor+h;
    const local=(lx:number,lz:number)=>({x:x+lx*ct+lz*st,z:z-lx*st+lz*ct});
    const cb=(id:string,m:THREE.Material,lx:number,y:number,lz:number,sx:number,sy:number,sz:number,color:number,extra=0)=>{const p=local(lx,lz);cub(id,m,p.x,y,p.z,sx,sy,sz,color,yaw+extra);};
    const paint=[0xe6dfcb,0xd4d4c5,0xcecbb7,0xf0e7d6,0xc9c8b9][Math.floor(random()*5)], dark=[0x514438,0x4b4039,0x413c35][Math.floor(random()*3)], tile=[0x414a4b,0x555c58,0x616664,0x414849,0x635a50][Math.floor(random()*5)];
    cb('foundations',masonry,0,floor-.36,0,w+.34,.78,l+.34,0x81887d);
    cb('plaster',plasterMat,0,floor+h/2,0,w,h,l,paint);
    instance('gables',gable,plasterMat,x,roofY,z,w,rise,l,paint,yaw);
    cb('base timber',timber,0,floor+.12,0,w+.06,.18,l+.06,dark);
    for(const a of [-1,1])for(const b of [-1,1])cb('columns',timber,a*w*.49,floor+h*.50,b*l*.50,.16,h+.07,.18,dark);
    cb('front lintel',timber,0,roofY-.05,l*.51,w+.16,.20,.22,dark);cb('front lintel',timber,0,roofY-.05,-l*.51,w+.16,.20,.22,dark);
    instance('tile roof',roof,ceramic,x,roofY+.03,z,w+.72,rise,l+.84,tile,yaw);
    cb('ridge',masonry,0,roofY+rise+.08,0,w+.88,.19,.20,tile);
    for(const s of [-1,1]){cb('eaves',timber,0,roofY-.02,s*(l*.5+.35),w+.78,.14,.18,dark);cb('ridge ends',masonry,s*(w*.5+.40),roofY+rise+.19,0,.22,.34,.27,tile);}
    const face=l*.5+.021,doorW=warehouse?1.62:.84;
    cb('door panel',timber,0,floor+.82,face,doorW,1.64,.065,0x392f29);cb('door frames',timber,0,floor+1.69,face+.05,doorW+.18,.10,.13,dark);
    for(const sign of [-1,1])cb('door frames',timber,sign*(doorW*.5+.05),floor+.84,face+.05,.11,1.66,.12,dark);
    for(const side of [-1,1]){const lx=side*(w*.30);cb('windows',timber,lx,floor+1.46,face+.035,Math.min(w*.20,.99),.91,.08,0x3d4740);
      const ww=Math.min(.99,w*.20);cb('window wood',timber,lx,floor+1.46,face+.09,ww+.13,.08,.12,dark);for(const a of [-1,0,1])cb('window lattice',timber,lx+a*ww*.37,floor+1.46,face+.09,.055,.86,.11,dark);}
    // The end wall occasionally rises as a stepped horse-head fire wall above the tiles.
    if(!warehouse&&random()>.37){for(const s of [-1,1])for(let k=0;k<3;k++){const dz=l*(.48-k*.17),y=roofY+rise*(.18+k*.37);for(const face of [-1,1]){
      cb('fire walls',plasterMat,s*(w*.5+.04),y-.08,face*dz,.22,.48,l*.19,paint);cb('fire wall caps',masonry,s*(w*.5+.04),y+.18,face*dz,.36,.12,l*.23,tile);}}}
    return true;
  }
  function village(center:number,side:number){
    const lane=(x:number,offset:number)=>({x,z:(shore(x,side)??(side*18))+side*offset});
    // Organic harbor hamlets: open market landing, irregular lanes and houses oriented to the bank.
    const spine:Point[]=[];for(let i=0;i<9;i++)spine.push(lane(center-17+i*4.25,3.0+.45*noise(center+i*4,side*7,3)));footpath(spine,1.65);
    const inland:Point[]=[];for(let i=0;i<6;i++)inland.push(lane(center-14+i*5.3,9.1+.61*noise(center+i*6,side*8,4)));footpath(inland,.95);
    footpath([lane(center-14,3),lane(center-14.7,6),lane(center-14,9.1)],1.1);footpath([lane(center+12.5,3),lane(center+13.5,6.6),lane(center+12.5,9.1)],1.05);
    const plans=[[-12.3,6.1,4.5,3.3,2.7],[-5.6,6.3,3.4,4.4,2.4],[4.4,6.3,5.9,4.2,3.1],[12.5,5.7,3.5,3.9,2.55],[-9.9,13.1,4.6,4,3.0],[-1.0,12.7,3.8,3.4,2.4],[7.9,13.5,5.4,4.6,3.36]];
    for(let i=0;i<plans.length;i++){const [dx,set,w,l,h]=plans[i];if(i>=5&&random()<.28)continue;const x=center+dx+(random()-.5)*1.7,s=shore(x,side);if(s===null)continue;
      const z=s+side*(set+(random()-.5)*1.3),tangent=Math.atan2((shore(x+2,side)??s)-(shore(x-2,side)??s),4),yaw=(side<0?0:Math.PI)-tangent+(random()-.5)*(i<4?.31:.79);
      if(house(x,z,yaw,w*(.88+random()*.23),l*(.9+random()*.23),h*(.90+random()*.24),i===2)){
        const door={x:x+Math.sin(yaw)*(l*.5+.45),z:z+Math.cos(yaw)*(l*.5+.45)};const offset=i<4?3.0:9.1;footpath([door,lane(door.x+.4,offset)],.8);
      }
    }
  }
  village(-82,-1);village(80,-1);village(-76,1);village(82,1);
  // A few isolated waterside houses at the estuary's center, on the dry divide only.
  for(const x of [-36,-29,34,41])for(let z=-9;z<-1;z+=2){if(isDry(x,z,6.3,5.6)&&house(x,z,Math.PI,4.2,3.8,2.6)){break;}}
  function dock(x:number,side:number){const s=shore(x,side);if(s===null)return;
    const z=s+side*1.6,base=height(x,z)+.13;occupied.push({x,z:z+side*.9,r:3.8});
    for(let i=0;i<9;i++)cub('dock stone',masonry,x+(i-4)*.71,base-.52,z,.68,.95,2.85,i%2?0x8a8b80:0x767e74);
    // Closely spaced board planks above the high waterline; no pier blocks the mapped channel.
    for(let i=0;i<15;i++)cub('dock plank',timber,x+(i-7)*.43,base+.02,z,.41,.14,3.65,i%3===0?0x786a4e:0x695b44);
    for(const dx of [-2.7,0,2.7]){const zz=z-side*1.52;cub('bollards',timber,x+dx,base+.33,zz,.20,.83,.21,0x4c4132);cub('bollard caps',iron,x+dx,base+.81,zz,.26,.09,.26,0x65695d);}
    for(const dx of [-1.5,1.5]){cub('barrels',timber,x+dx,base+.35,z+side*.82,.58,.65,.56,0x8e7952);cub('crates',timber,x+dx*.43,base+.33,z+side*.78,.56,.62,.54,0x635641);}
    for(let i=0;i<8;i++){const zz=z+side*(1.95+i*.61);if(!water(x,zz))cub('stone path',masonry,x,height(x,zz)+.05,zz,1.8,.12,.54,0x9a9986);}
  }dock(-82,-1);dock(82,-1);dock(-81,1);dock(81,1);

  // North-branch stone bridge. Water clearance is at least the hydro model's 2.55 m
  // underside, with abutments outside navigable water and a genuine open span.
  const bridgeX=10;let near=-31,far=-31;while(near>-59&&water(bridgeX,near))near-=.25;while(far<-4&&water(bridgeX,far))far+=.25;
  if(far-near>2){const middle=(near+far)*.5,half=(far-near)*.5,start=near-3.8,end=far+3.8,W=7.8;
    const deckY=(z:number)=>{if(z<near)return mix(height(bridgeX,start)+.18,3.13,(z-start)/(near-start));if(z>far)return mix(3.13,height(bridgeX,end)+.18,(z-far)/(end-far));return 3.13+1.05*Math.cos((z-middle)/half*Math.PI/2);};
    const underY=(z:number)=>z<near||z>far?.45:2.55+.22*Math.cos((z-middle)/half*Math.PI/2);
    const p:number[]=[],c:number[]=[],u:number[]=[],ix:number[]=[];const segments=42;
    for(let i=0;i<=segments;i++){const z=mix(start,end,i/segments),top=deckY(z),bottom=underY(z),cc=new THREE.Color(0x929588).multiplyScalar(1+n(bridgeX,z)*.08);
      for(const [x,y] of [[bridgeX-W/2,bottom],[bridgeX+W/2,bottom],[bridgeX-W/2,top],[bridgeX+W/2,top]]){p.push(x,y,z);c.push(cc.r,cc.g,cc.b);u.push(x*.32+z*.3,y*.42);}
      if(i<segments){const k=i*4,j=k+4;for(const [a,b] of [[0,1],[1,3],[3,2],[2,0]])ix.push(k+a,k+b,j+b,k+a,j+b,j+a);}}
    ix.push(0,2,3,0,3,1);const k=segments*4;ix.push(k,k+1,k+3,k,k+3,k+2);
    const bridgeM=mat({vertexColors:true,roughness:.9,map:stoneTex,side:THREE.DoubleSide});mesh('North branch stone arch',p,c,u,bridgeM,ix);
    for(const side of [-1,1]){const bx=bridgeX+side*(W/2-.19);for(let j=0;j<=12;j++){
      const z=mix(start,end,j/12),y=deckY(z);cub('bridge posts',masonry,bx,y+.39,z,.32,.79,.32,0x838a83);cub('bridge caps',masonry,bx,y+.83,z,.44,.12,.44,0xa6a696);
      if(j<12){const b=mix(start,end,(j+1)/12),y2=deckY(b),len=Math.hypot(y2-y,b-z);cub('bridge rails',masonry,bx,(y+y2)*.5+.50,(z+b)*.5,.24,.20,len+.06,0x92968a,0,-Math.atan2(y2-y,b-z));}}}
    occupied.push({x:bridgeX,z:start,r:5},{x:bridgeX,z:end,r:5});
  }

  const treeColors=[0x547349,0x607c48,0x6e8851,0x557747,0x7a9258,0x476a4a,0x4f6c51];
  function tree(x:number,z:number,s:number,willow=false){if(!isDry(x,z,1.6,1.6)||occupied.some(o=>Math.hypot(o.x-x,o.z-z)<o.r+1.5))return;
    const base=height(x,z),h=(willow?4.15:4.65)*s,dark=willow?0x77674b:0x615c47;
    rod('trunks',timber,new THREE.Vector3(x,base,z),new THREE.Vector3(x+.22*s,base+h*.71,z-.13*s),.18*s,dark,true);
    const k=willow?6:5,angle=random()*6.28,close=willow||bankDistance(x,z)<7,far=bankDistance(x,z)>12;
    const crownGeo=close?sphere:far?sphereFar:sphereLow,crownId=close?'tree canopies near':far?'tree canopies distant':'tree canopies middle';
    if(close||z>-64)shadow(x+.38*s,z-.30*s,1.5*s,1.0*s,.19);
    for(let i=0;i<k;i++){const a=angle+i*Math.PI*2/k,r=(.73+random()*.48)*s,cx=x+Math.cos(a)*r,cz=z+Math.sin(a)*r,cy=base+h*(.73+random()*.17);
      if(close||i%2===0)rod('branches',timber,new THREE.Vector3(x,base+h*.45,z),new THREE.Vector3(cx,cy,cz),.058*s,dark,true);
      const color=new THREE.Color(treeColors[Math.floor(random()*treeColors.length)]).multiplyScalar(.87+random()*.25);
      instance(crownId,crownGeo,foliage,cx,cy+(willow?-.32:.12)*s,cz,(.90+random()*.28)*s,(willow?1.52:1.12)*s,(.93+random()*.28)*s,color,a);
    }
    if(!willow)instance(crownId,crownGeo,foliage,x,base+h*.93,z,1.16*s,1.18*s,1.15*s,treeColors[1]);
  }
  for(let i=0;i<210;i++){const x=-112+random()*224,z=(random()<.74?-1:1)*(38+random()*41);if(random()<.79&&z>0&&Math.abs(x)<58)continue;tree(x,z,.65+random()*.56);}
  for(let i=0;i<125;i++){const x=-145+random()*290,z=-67-random()*72;if(noise(x,z,14)<-.25)continue;const s=1.1+random()*.8;for(let j=0;j<3;j++){const px=x+(random()-.5)*2.2,pz=z+(random()-.5)*2.2;instance('distant slope scrub',sphereFar,foliage,px,height(px,pz)+1.5*s,pz,1.18*s,1.32*s,s,0x526e53,random()*6.28);}}
  for(let i=0;i<coast.length;i+=6){const c=coast[i];if(Math.abs(c.x)>105||Math.abs(c.x-10)<6&&c.z<-17)continue;
    let px=c.x,pz=c.z;const a=random()*Math.PI*2;let okay=false;
    for(let k=0;k<8;k++){const xx=c.x+Math.cos(a+k*Math.PI/4)*1.8,zz=c.z+Math.sin(a+k*Math.PI/4)*1.8;if(!water(xx,zz)){px=xx;pz=zz;okay=true;break;}}
    if(!okay||occupied.some(o=>Math.hypot(o.x-px,o.z-pz)<o.r+.8))continue;
    if(i%24===0)tree(px,pz,.82+random()*.20,true);
    const y=height(px,pz);for(let k=0;k<6;k++){const dx=(random()-.5)*1.3,dz=(random()-.5)*1.3,x=px+dx,z=pz+dz;if(water(x,z))continue;instance('reed blades',blade,reeds,x,height(x,z)-.02,z,.055+random()*.08,.42+random()*.87,1,[0x8b9a58,0xa8a276,0x72854f][k%3],random()*6.28,0,(random()-.5)*.14);}
    if(i%6===0)instance('shore rocks',sphereLow,masonry,px,y+.03,pz,.32+random()*.61,.13+random()*.28,.37+random()*.59,0x868b79,random()*6.28);
  }
  // Actual geometry for sparse garden shrubs and vegetated hill slopes. No billboards.
  for(let i=0;i<150;i++){const x=-110+random()*220,z=-59+random()*116;if(water(x,z)||bankDistance(x,z)<3||occupied.some(o=>Math.hypot(o.x-x,o.z-z)<o.r+.5))continue;
    const s=.35+random()*.54;instance('shrub masses',sphereLow,foliage,x,height(x,z)+.25*s,z,s,.48*s,s*.77,treeColors[Math.floor(random()*treeColors.length)],random()*6.28);}
  if(pathIx.length)mesh('Worn meandering village paths',pathPos,pathCols,pathUv,mat({vertexColors:true,roughness:.98,side:THREE.DoubleSide}),pathIx);
  if(shadowPos.length){const g=own(new THREE.BufferGeometry());g.setAttribute('position',new THREE.Float32BufferAttribute(shadowPos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(shadowCols,4));const m=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide});materials.add(m);const sm=new THREE.Mesh(g,m);sm.name='Soft static contact shade';sm.renderOrder=1;root.add(sm);}
  for(const [name,b] of batches){const m=new THREE.InstancedMesh(b.geometry,b.material,b.items.length);m.name=name;b.items.forEach((p,i)=>{m.setMatrixAt(i,p.m);m.setColorAt(i,p.c);});m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;m.computeBoundingSphere();root.add(m);}
  let last:Scenario|undefined;
  function update(_time:number,scenario:Scenario){if(last===scenario)return;last=scenario;const rain=scenario==='storm';shoreMat.roughness=rain?.66:.93;timber.roughness=rain?.64:.83;terrainMat.roughness=rain?.86:.99;ceramic.roughness=rain?.54:.77;}
  return {update,dispose(){scene.remove(root);for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();}};
}
