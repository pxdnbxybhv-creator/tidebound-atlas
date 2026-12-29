import type { BoatInput, BoatState, Hydro, Point, Scenario, ShipKind, ShipSpec } from './contracts.ts';

export const START: Point = { x: -82, z: 0 };
export const DEST: Point = { x: 82, z: 0 };
export const SHIPS: Record<ShipKind, ShipSpec> = {
  skiff: { id:'skiff', name:'乌篷小舟', draft:.32, mast:.65, speed:7.2, color:'#633e25' },
  rice: { id:'rice', name:'载米货船', draft:1.06, mast:1.40, speed:5.0, color:'#9a6a38' },
  sail: { id:'sail', name:'高桅客舟', draft:.58, mast:2.35, speed:6.3, color:'#bd8e53' },
};
const main:Point[] = [{x:-95,z:0},{x:-55,z:8},{x:0,z:17},{x:55,z:8},{x:95,z:0}];
const north:Point[] = [{x:-70,z:4},{x:-48,z:-26},{x:0,z:-32},{x:48,z:-25},{x:70,z:4}];
export const WORLD = {
  minX:-100,maxX:100,minZ:-65,maxZ:65, period:120,
  main,north, bridge:{x:10,z:-30.54,minX:5.5,maxX:14.5,deck:2.55},
  start:START,dest:DEST,
} as const;
const TAU=2*Math.PI;
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const smooth=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
interface Hit { d:number; tx:number; tz:number; x:number; z:number; }
interface Segment { x:number; z:number; vx:number; vz:number; len2:number; tx:number; tz:number; }
function segments(line:Point[]):Segment[]{
  return line.slice(1).map((b,i)=>{const a=line[i],vx=b.x-a.x,vz=b.z-a.z,len2=vx*vx+vz*vz,len=Math.sqrt(len2);return {x:a.x,z:a.z,vx,vz,len2,tx:vx/len,tz:vz/len};});
}
const ms=segments(main), ns=segments(north);
function nearest(p:Point,segs:Segment[]):Hit{
  let best=Infinity,x=0,z=0,tx=1,tz=0;
  for(const s of segs){const t=clamp(((p.x-s.x)*s.vx+(p.z-s.z)*s.vz)/s.len2,0,1);const xx=s.x+t*s.vx,zz=s.z+t*s.vz;const d=(p.x-xx)**2+(p.z-zz)**2;
    if(d<best){best=d;x=xx;z=zz;tx=s.tx;tz=s.tz;}}
  return {d:Math.sqrt(best),x,z,tx,tz};
}
function profile(h:Hit,isNorth:boolean){
  const mid=1-Math.min(1,Math.abs(h.x)/100), half=isNorth?7+2*mid:13+4*mid;
  const u=h.d/half;
  const center=isNorth?.88+.10*Math.cos(h.x*.057):2.62+.18*mid;
  const bank=isNorth?-.38:-.48;
  // Permanent mapped river extent includes intertidal exposed shoals.
  const datum=bank+(center-bank)*Math.pow(Math.max(0,1-u*u),.68);
  return { u,datum,half };
}
function tide(p:Point,t:number,scenario:Scenario,northMix:number){
  const phase=TAU*t/WORLD.period;
  // A broad, fictitious estuary: high water travels east; flow is offset
  // independently of the height and has different delay in the narrow arm.
  const lag=.0042*(p.x+100)+.22*northMix;
  const amp=scenario==='neap'?.48:scenario==='spring'?.86:.75;
  const surge=scenario==='storm'?.22+.075*Math.sin(phase+.7):0;
  const level=surge+amp*Math.sin(phase-lag);
  const scale=scenario==='neap'?.66:scenario==='spring'?1.1:1.24;
  const flow=scale*Math.cos(phase-lag-.48-.24*northMix)-.09;
  return {level,flow};
}
export function sampleHydro(p:Point,time:number,scenario:Scenario,ship:ShipKind='skiff'):Hydro{
  const inside=p.x>=WORLD.minX&&p.x<=WORLD.maxX&&p.z>=WORLD.minZ&&p.z<=WORLD.maxZ;
  const m=nearest(p,ms),n=nearest(p,ns),a=profile(m,false),b=profile(n,true);
  const inM=a.u<=1,inN=b.u<=1,water=inside&&(inM||inN);
  const wm=inM?Math.max(.0001,1-a.u*a.u):0,wn=inN?Math.max(.0001,1-b.u*b.u):0;
  const mix=wn/(wm+wn||1);
  const {level,flow}=tide(p,time,scenario,mix);
  if(!water)return {water:false,depth:0,level,current:{x:0,z:0},bridge:null,safe:false};
  const datum=Math.max(inM?a.datum:-99,inN?b.datum:-99);
  const depth=Math.max(0,datum+level);
  // Local shore friction and shallow drying; tangent follows both arms.
  const shore=smooth(Math.max(wm,wn)*1.5)*smooth(depth/.45);
  const force=flow*shore;
  const current={x:force*lerp(m.tx,n.tx,mix),z:force*lerp(m.tz,n.tz,mix)};
  const br=WORLD.bridge;
  const bridge=inN&&!inM&&p.x>=br.minX&&p.x<=br.maxX?br.deck-level:null;
  const spec=SHIPS[ship];
  const safe=depth>=spec.draft && (bridge===null||bridge>=spec.mast);
  return {water,depth,level,current,bridge,safe};
}
export function initialBoat():BoatState{return {position:{...START},heading:Math.PI/2,velocity:{x:0,z:0},grounded:false,collided:false};}
function angleDiff(a:number,b:number){return Math.atan2(Math.sin(a-b),Math.cos(a-b));}
export function stepBoat(boat:BoatState,input:BoatInput,ship:ShipKind,time:number,scenario:Scenario,dt:number):BoatState{
  if(!(dt>0)||!Number.isFinite(dt))return boat;
  const spec=SHIPS[ship];
  let {position,heading,velocity}=boat;
  let grounded=false,collided=false;
  const duration=Math.min(dt,1), count=Math.ceil(duration/.05), h=duration/count;
  for(let j=0;j<count;j++){
    const hydro=sampleHydro(position,time,scenario,ship);
    const dx=input.target?input.target.x-position.x:0,dz=input.target?input.target.z-position.z:0,dist=Math.hypot(dx,dz);
    const throttle=clamp(input.throttle,0,1);
    if(dist>.04){const aim=Math.atan2(dx,dz);heading+=clamp(angleDiff(aim,heading),-h*2.9,h*2.9);}
    const speed=input.target?Math.min(dist*2,spec.speed*throttle):0;
    const stuck=!hydro.water||hydro.depth<spec.draft;
    const driving=stuck?Math.min(.88,speed):speed;
    const relax=1-Math.exp(-h*(speed>.05?2.7:4.5));
    const desired={x:Math.sin(heading)*driving+hydro.current.x,z:Math.cos(heading)*driving+hydro.current.z};
    const v={x:lerp(velocity.x,desired.x,relax),z:lerp(velocity.z,desired.z,relax)};
    const next={x:position.x+v.x*h,z:position.z+v.z*h};
    const nh=sampleHydro(next,time,scenario,ship);
    // Rising tide refloats naturally. During grounding allow slow movement toward
    // measurably deeper water, but not through land or a too-low bridge.
    const bridgeOk=nh.bridge===null||nh.bridge>=spec.mast;
    const recovering=stuck&&input.target!==null&&throttle>0&&nh.water&&bridgeOk&&nh.depth>hydro.depth+.00001;
    if(nh.safe||recovering){position=next;velocity=v;grounded=!nh.safe;}
    else{
      if(!nh.water||!bridgeOk)collided=true;
      if(nh.water&&nh.depth<spec.draft)grounded=true;
      velocity={x:0,z:0};
    }
    if(stuck&&!recovering&&!nh.safe)grounded=true;
  }
  return {position,heading,velocity,grounded,collided};
}

