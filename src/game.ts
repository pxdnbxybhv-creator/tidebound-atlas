import type { Chart, GameAction, GameState, Mission, Point, Reading, Scenario, ShipKind } from './contracts.ts';
import { START, DEST, initialBoat, sampleHydro, stepBoat, SHIPS } from './world.ts';

const STORAGE='tidebound-atlas/v1';
const missions:Mission[]=[
 {id:'first', title:'初试潮路',description:'给东湾送信。先记一笔浮标流向、一笔竹篙水深，再绘图派小舟验证。',ship:'skiff',destination:DEST,reward:30},
 {id:'rice', title:'米舟入港',description:'为北岸村镇送米，须经北汊抵达东湾。用竹篙测北汊水深，选择足够水位的潮窗。',ship:'rice',destination:DEST,reward:60},
 {id:'sail', title:'归帆过桥',description:'北岸有客舟候渡，须经北汊过低桥。在北汊读取水尺并测水深，寻找吃水和净空兼顾的潮窗。',ship:'sail',destination:DEST,reward:90},
 {id:'storm', title:'风雨续航',description:'切换风雨潮况，重新记录浮标和竹篙，再安排米舟安全归港；可自行择路。',ship:'rice',destination:DEST,reward:120},
];
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
function blankChart(ship:ShipKind='skiff'):Chart{return{waypoints:[],depart:0,ship,notes:'',validated:false}}
function phase(t:number){return ((t%120)+120)%120}
function findMission(s:GameState){return s.missions[s.missionIndex%s.missions.length]}
function routeFor(c:Chart){return [...c.waypoints.filter(p=>dist(p,START)>3&&dist(p,DEST)>3),{...DEST}]}
function invalidPoint(p:Point){return !Number.isFinite(p.x)||!Number.isFinite(p.z)||Math.abs(p.x)>100||Math.abs(p.z)>65}
function notice(s:GameState,notice:string){return {...s,notice}}
function invalidate(c:Chart){return {...c,validated:false}}
export function createGame():GameState{return {
 time:0,scenario:'neap',ship:'skiff',boat:initialBoat(),readings:[],chart:blankChart(),missions:missions.map(m=>({...m,destination:{...m.destination}})),
 missionIndex:0,coins:0,fulfilled:[],notice:'欢迎来到望潮湾。先划向水尺或浅滩，抛浮标、探水深，再在手记中绘制航线。',speed:1,paused:false,npc:null,trialActive:false,trialIndex:0,trialOffRoute:false,voyages:[],
}}
function changeChart(s:GameState, chart:Chart, msg:string):GameState{
 if(s.npc?.active)return notice(s,'请等正在试航的船抵达，或重置船只后修改航图。');
 return {...s,chart:invalidate(chart),trialActive:false,notice:msg}
}
function takeReading(s:GameState,method:Reading['method']):GameState{
 const p=s.boat.position,h=sampleHydro(p,s.time,s.scenario,s.ship);
 if(!h.water)return notice(s,'这里是岸上。进入水域后才能观测。');
 const r:Reading={id:`${Math.round(s.time*10)}-${s.readings.length}-${method}`,point:{...p},time:s.time,scenario:s.scenario,depth:Math.max(0,h.depth),current:{...h.current},level:h.level,method};
 const readings=[...s.readings.slice(-199),r];
 const direction=Math.abs(h.current.x)>=Math.abs(h.current.z)?(h.current.x>=0?'东':'西'):(h.current.z>=0?'南':'北');
 const result=method==='pole'?`竹篙探得水深 ${r.depth.toFixed(2)} 米`:method==='gauge'?`水尺读数 ${r.level>=0?'+':''}${r.level.toFixed(2)} 米`:`浮标向${direction}漂移 · 流速 ${Math.hypot(r.current.x,r.current.z).toFixed(2)} 米/秒`;
 return {...s,readings,notice:`${result}；已记入手记。`};
}
function getStartProblem(s:GameState){
 if(routeFor(s.chart).length<2)return '请先进入绘图模式，至少标记一个中途航点（终点自动为东湾）。';
 if(s.npc?.active)return '已有船在航行，等它归港或重置后再试。';
 return null;
}
function setClock(t:number){return Number.isFinite(t)?Math.max(0,Math.min(119.99,phase(t))):0}
export function reduceGame(s:GameState,a:GameAction):GameState{
 switch(a.type){
  case 'setTarget': return s; // integration owns the transient steering target
  case 'measure':return takeReading(s,a.method);
  case 'mark': {
   if(invalidPoint(a.point))return notice(s,'航点超出湾区范围。');
   if(!sampleHydro(a.point,s.chart.depart,s.scenario,s.chart.ship).water)return notice(s,'此处为陆地，航点必须在水中。');
   if(s.chart.waypoints.length>=16)return notice(s,'最多16个航点，请删去多余航点。');
   if(dist(a.point,s.chart.waypoints.at(-1)??START)<2)return notice(s,'这一处已经有航点。');
   return changeChart(s,{...s.chart,waypoints:[...s.chart.waypoints,{...a.point}]},`记下第 ${s.chart.waypoints.length+1} 处航点；下一艘船将依序航行。`);
  }
  case 'undoMark':return changeChart(s,{...s.chart,waypoints:s.chart.waypoints.slice(0,-1)},'已撤回最后一个航点。');
  case 'clearChart':return changeChart(s,{...s.chart,waypoints:[]},'已清除航线，测量记录仍保留。');
  case 'depart':return changeChart(s,{...s.chart,depart:setClock(a.time)},'已调整航图出发时辰。可试航验证。');
  case 'notes':return {...s,chart:{...s.chart,notes:a.notes.slice(0,500)}};
  case 'ship':{
   if(s.npc?.active)return notice(s,'等正在通航的商船完成后再换船。');
   if(!SHIPS[a.ship])return s;
   return {...s,ship:a.ship,boat:initialBoat(),chart:invalidate({...s.chart,ship:a.ship}),trialActive:false,notice:`已换乘${SHIPS[a.ship].name}。留意吃水与桅杆高度。`};
  }
  case 'scenario':{
   if(s.npc?.active)return notice(s,'请等船抵达后再更改潮况。');
   if(!['neap','spring','storm'].includes(a.scenario))return s;
   return {...s,scenario:a.scenario,chart:invalidate(s.chart),trialActive:false,notice:'潮况已改变。旧潮图值得重新测量，记录仍然保留。'};
  }
  case 'startTrial':{
   const msg=getStartProblem(s);if(msg)return notice(s,msg);
   return {...s,boat:initialBoat(),time:s.chart.depart,speed:1,ship:s.chart.ship,trialActive:true,trialIndex:0,trialOffRoute:false,paused:false,npc:null,notice:'试航开始。参照自己画的航点，亲手操舟到东湾。'};
  }
  case 'dispatch':{
   const msg=getStartProblem(s);if(msg)return notice(s,msg);
   return {...s,time:s.chart.depart,speed:1,paused:false,trialActive:false,npc:{boat:initialBoat(),ship:s.chart.ship,active:true,arrived:false,routeIndex:0,elapsed:0,stalled:0,contact:0,groundTime:0,route:routeFor(s.chart)},notice:`已派出${SHIPS[s.chart.ship].name}。它会严格按你的航图行驶，不会自动绕开错误航点。`};
  }
  case 'speed':if(s.npc?.active||s.trialActive)return notice(s,'试航期间潮汐按固定时速变化，以确保测绘结果可复现。');return {...s,speed:[0.5,1,2,4].includes(a.speed)?a.speed:1};
  case 'pause':return {...s,paused:!s.paused};
  case 'resetBoat':return {...s,boat:initialBoat(),npc:null,trialActive:false,trialIndex:0,notice:'船已返回西湾。潮图与测量记录仍保留。'};
  case 'resetAll':return createGame();
  default:return s;
 }
}
function hasEvidence(s:GameState,method:Reading['method'],north=false){
 return s.readings.some(r=>r.scenario===s.scenario&&r.method===method&&(!north||r.point.z<-17))
}
function northRoute(s:GameState){
 return s.chart.waypoints.some(p=>p.x<-5&&p.z<-16)&&s.chart.waypoints.some(p=>p.x>15&&p.z<-16);
}
function missionProblem(s:GameState,mission:Mission):string|null{
 if(mission.id==='first'&&(!hasEvidence(s,'float')||!hasEvidence(s,'pole')))return '还需用浮标与竹篙各测量一次，才能交付委托。';
 if(mission.id==='rice'&&(!northRoute(s)||!hasEvidence(s,'pole',true)))return '米舟委托要求走北汊，并保留一条北汊水深记录。';
 if(mission.id==='sail'&&(!northRoute(s)||!hasEvidence(s,'gauge',true)||!hasEvidence(s,'pole',true)))return '客舟委托要求北汊过桥，并记录北汊潮高与水深。';
 if(mission.id==='storm'&&(s.scenario!=='storm'||!hasEvidence(s,'float')||!hasEvidence(s,'pole')))return '风雨委托要求切换风雨潮况，重新实测流向与水深。';
 return null
}
function recordVoyage(s:GameState,arrived:boolean,reason:string):GameState{
 const position=s.npc?.boat.position??s.boat.position;
 return {...s,voyages:[...(s.voyages??[]).slice(-19),{ship:s.chart.ship,scenario:s.scenario,depart:s.chart.depart,position:{...position},arrived,reason,waypoints:s.chart.waypoints.map(p=>({...p}))}]};
}
function segmentDistance(p:Point,a:Point,b:Point){const dx=b.x-a.x,dz=b.z-a.z;const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/Math.max(0.001,dx*dx+dz*dz)));return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t)}
function success(s:GameState):GameState{
 if((s.npc?.contact??0)>.06){
  const msg='商船抵达东湾，但途中触碰桥梁或岸线，不能认证为安全航路。请调整航点。';
  return recordVoyage({...s,chart:{...s.chart,validated:false},notice:msg},true,msg);
 }
 if((s.npc?.groundTime??0)>.15){
  const msg='商船抵达东湾，但曾在浅滩滞留。请重新预测潮窗后复航，方可领取委托报酬。';
  return recordVoyage({...s,chart:{...s.chart,validated:false},notice:msg},true,msg);
 }
 const mission=findMission(s);
 let {coins,missionIndex,fulfilled}=s;
 let msg='商船顺利归港！你绘制的潮图已经过实际验证。';
 if(mission&&s.chart.ship===mission.ship&&!fulfilled.includes(mission.id)){
   const problem=missionProblem(s,mission);if(problem)msg+=' '+problem;
   else{
    coins+=mission.reward; fulfilled=[...fulfilled,mission.id]; missionIndex++;
    msg+=` 完成「${mission.title}」，获得 ${mission.reward} 文。`;
    if(missionIndex>=s.missions.length)msg+=' 所有四项初始委托已完成，仍可自由探索、换潮、试验新航线。';
   }
 }else if(mission&&!fulfilled.includes(mission.id))msg+=` 当前委托需要${SHIPS[mission.ship].name}。`;
 return recordVoyage({...s,coins,fulfilled,missionIndex,chart:{...s.chart,validated:true},notice:msg},true,msg)
}
export function tickGame(s:GameState,target:Point|null,dtSec:number):GameState{
 if(s.paused||!Number.isFinite(dtSec)||dtSec<=0)return s;
 const dt=Math.min(dtSec,0.1),time=s.time+dt*s.speed;
 const boat=stepBoat(s.boat,{target,throttle:target?1:0},s.ship,time,s.scenario,dt);
 let next:GameState={...s,time,boat};
 if(boat.grounded&&!s.boat.grounded)next.notice='触及浅滩！收桨等待水位上升，或重置船只，修订航图。';
 if(boat.collided&&!s.boat.collided)next.notice='船身遇到岸边或桥下阻碍，请改变航向。';
 if(s.trialActive){
   let index=s.trialIndex??0,route=routeFor(s.chart),wp=route[index];
   const from=index>0?route[index-1]:START;
   next.trialOffRoute=Boolean(s.trialOffRoute)||(wp!==undefined&&segmentDistance(boat.position,from,wp)>7);
   if(wp&&dist(boat.position,wp)<4)index++;
   next.trialIndex=index;
   if(dist(boat.position,DEST)<6&&index>=route.length-1){
     const msg=next.trialOffRoute?'已亲自抵达东湾，但实际航迹偏离了手记，航图尚未验证。请补充航点，再派船核验。':'亲自抵达东湾，航迹大致吻合。派商船按图复航，成功后方可盖验证印。';
     next=recordVoyage({...next,trialActive:false,notice:msg},true,msg);
   }
 }
 const n=s.npc;
 if(n?.active){
  let routeIndex=n.routeIndex,route=n.route??routeFor(s.chart);
  const wp=route[routeIndex];
  const nb=stepBoat(n.boat,{target:wp??DEST,throttle:1},n.ship,time,s.scenario,dt);
  if(wp&&dist(nb.position,wp)<4)routeIndex++;
  const stalled=(nb.grounded||nb.collided||dist(nb.position,n.boat.position)<0.0001)?(n.stalled??0)+dt:Math.max(0,(n.stalled??0)-dt*2);
  const elapsed=(n.elapsed??0)+dt;
  next.npc={...n,boat:nb,routeIndex,stalled,elapsed,contact:(n.contact??0)+(nb.collided?dt:0),groundTime:(n.groundTime??0)+(nb.grounded?dt:0)};
  if(routeIndex>=route.length&&dist(nb.position,DEST)<7){
    next.npc={...next.npc,active:false,arrived:true};next=success(next)
  }else if(stalled>4||elapsed>240){
    next.npc={...next.npc,active:false,arrived:false};next.chart={...next.chart,validated:false};next.notice=nb.grounded?'商船搁浅！根据该位置的水尺与船只吃水，修改出发时辰或绕路。':'商船受阻。请检查桥下净空、岸线与航点，再修改航图。'; next=recordVoyage(next,false,next.notice);
  }
 }
 return next;
}
export function loadGame():GameState{
 try{
 const raw=localStorage.getItem(STORAGE);if(!raw)return createGame();
 const parsed=JSON.parse(raw);const base=createGame();
 if(typeof parsed!=='object'||parsed===null)return base;
 const saved=parsed as Partial<GameState>;
 const ship=saved.ship&&SHIPS[saved.ship]?saved.ship:'skiff';
 const scenario=saved.scenario&&['neap','spring','storm'].includes(saved.scenario)?saved.scenario:'neap';
 const chart=saved.chart&&Array.isArray(saved.chart.waypoints)?{...blankChart(ship),...saved.chart,waypoints:saved.chart.waypoints.filter(p=>p&&!invalidPoint(p)).slice(0,16)}:blankChart(ship);
 return {...base,ship,scenario,time:Number.isFinite(saved.time)?Math.max(0,saved.time!):0,readings:Array.isArray(saved.readings)?saved.readings.slice(-200):[],chart,coins:Number.isFinite(saved.coins)?Math.max(0,saved.coins!):0,fulfilled:Array.isArray(saved.fulfilled)?saved.fulfilled.filter(x=>typeof x==='string'):[],voyages:Array.isArray(saved.voyages)?saved.voyages.slice(-20):[],missionIndex:Number.isInteger(saved.missionIndex)?Math.max(0,Math.min(missions.length,saved.missionIndex!)):0,notice:'手记已恢复。欢迎归来，潮水仍在。'};
 }catch{return createGame()}
}
export function saveGame(s:GameState){try{localStorage.setItem(STORAGE,JSON.stringify({time:s.time,ship:s.ship,scenario:s.scenario,readings:s.readings,chart:s.chart,coins:s.coins,fulfilled:s.fulfilled,missionIndex:s.missionIndex,voyages:s.voyages??[]}))}catch{}}
