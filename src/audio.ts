/** Original procedural environmental sound. No music, recordings or network. */
import type { GameState } from './contracts.ts'
import { sampleHydro } from './world.ts'
export function createSoundscape(){
 let ctx:AudioContext|null=null, master:GainNode|null=null, water:GainNode|null=null, wind:GainNode|null=null, filter:BiquadFilterNode|null=null;
 let enabled=true, started=false, lastStroke=-100;
 let visible=true;
 function start(){
  if(!enabled||!visible||started)return;
  try{
   ctx=new AudioContext();master=ctx.createGain();master.gain.value=.19;master.connect(ctx.destination);
   const buffer=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate);
   const data=buffer.getChannelData(0);let last=0;for(let i=0;i<data.length;i++){last=last*.975+(Math.random()*2-1)*.025;data[i]=last*4}
   const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
   filter=ctx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=1200;
   water=ctx.createGain();water.gain.value=.55;source.connect(filter).connect(water).connect(master);source.start();
   const air=ctx.createBufferSource();air.buffer=buffer;air.loop=true;
   const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=250;const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=650;
   wind=ctx.createGain();wind.gain.value=.08;air.connect(hp).connect(lp).connect(wind).connect(master);air.start();
   started=true;void ctx.resume();
  }catch{ctx=null}
 }
 function plop(level=.16){
  if(!ctx||!master||!enabled)return;
  const n=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.28),ctx.sampleRate),d=n.getChannelData(0);let a=0;
  for(let i=0;i<d.length;i++){a=a*.85+(Math.random()*2-1)*.15;d[i]=a*Math.exp(-i/(ctx.sampleRate*.07))}
  const src=ctx.createBufferSource();src.buffer=n;
  const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.setValueAtTime(1900,ctx.currentTime);lp.frequency.exponentialRampToValueAtTime(280,ctx.currentTime+.25);
  const g=ctx.createGain();g.gain.value=level;src.connect(lp).connect(g).connect(master);src.start()
 }
 function update(s:GameState){
  if(!ctx||!master||!water||!filter||!wind)return;
  const h=sampleHydro(s.boat.position,s.time,s.scenario,s.ship),v=Math.hypot(h.current.x,h.current.z),speed=Math.hypot(s.boat.velocity.x,s.boat.velocity.z);
  const t=ctx.currentTime;
  master.gain.setTargetAtTime(enabled && !s.paused ? .19 : 0,t,.4);
  water.gain.setTargetAtTime(.28+Math.min(.7,v*.15+speed*.04),t,.35);
  filter.frequency.setTargetAtTime(550+Math.min(1800,v*380+speed*100),t,.4);
  wind.gain.setTargetAtTime(s.scenario==='storm'?.38:.08,t,.5);
  if(speed>.8&&t-lastStroke>Math.max(.7,1.7-speed*.13)){plop(.1+Math.min(.2,speed*.015));lastStroke=t;}
 }
 return {start,update,plop,setEnabled(value:boolean){enabled=value;if(value&&visible){start();void ctx?.resume()}else if(ctx)void ctx.suspend()},setVisible(value:boolean){visible=value;if(ctx){if(visible&&enabled)void ctx.resume();else void ctx.suspend()}},dispose(){void ctx?.close();ctx=null;started=false}}
}
