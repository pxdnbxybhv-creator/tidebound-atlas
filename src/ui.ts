import type { GameAction, GameState, Point, Reading, Scenario, ShipKind } from './contracts';
import { SHIPS, START, DEST, WORLD, sampleHydro } from './world';
import './ui.css';

type Mode = 'navigate' | 'chart';
const SVG = 'http://www.w3.org/2000/svg';
const scenarios: Record<Scenario, string> = {neap:'小潮',spring:'大潮',storm:'风暴'};
const methods: Record<Reading['method'],string> = {float:'浮标',pole:'测深',gauge:'验潮'};
const kinds: ShipKind[] = ['skiff','rice','sail'];
const esc = (s:unknown) => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] ?? c));
const n = (v:number, digits=1) => Number.isFinite(v) ? v.toFixed(digits) : '—';
const distance = (a:Point,b:Point)=> Math.hypot(a.x-b.x,a.z-b.z);
const pointAttr = (p:Point)=>n(p.x,2)+','+n(p.z,2);
const minute = (t:number)=>((Math.floor(t)%120)+120)%120;
const icon = (inner:string)=>'<svg aria-hidden="true" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">'+inner+'</svg>';
const icons = {
 float:icon('<path d="M3 20c4-4 7 4 11 0s7 4 11 0M3 24c4-4 7 4 11 0s7 4 11 0"/><path d="M14 3v15M14 4l7 7h-7M10 18l4-3 4 3-1 3h-6z"/>'),
 pole:icon('<path d="M9 4l10 20M7 20c4-4 7 4 14 0M8 3l3 1M12 9l2-1M15 14l2-1M18 20l2-1"/>'),
 gauge:icon('<path d="M8 5h12v19H8zM11 9h4M11 13h6M11 17h4M11 21h6M2 16c2-2 4-2 6 0m12 0c2-2 4-2 6 0"/>'),
 chart:icon('<path d="M3 6l7-3 8 3 7-3v19l-7 3-8-3-7 3zM10 3v19M18 6v19"/><path d="M6 12c6 3 7-4 12-1l3 2" stroke-dasharray="2 3"/>'),
 boat:icon('<path d="M3 19h22l-4 5H8zM14 3v16M13 4L5 16h8M16 7l6 9h-6"/>'),
 eye:icon('<path d="M3 14s5-7 11-7 11 7 11 7-5 7-11 7S3 14 3 14Z"/><circle cx="14" cy="14" r="3"/><path d="M4 25 24 3"/>'),
 close:icon('<path d="m8 8 12 12M20 8 8 20"/>'),
 reset:icon('<path d="M6 10a9 9 0 1 1-1 8M6 10H2m4 0V5"/><path d="M14 7v7l4 2"/>')
};

function waterPath():string {
 // A hand-charted silhouette; show shore only, never reveal hidden bathymetry.
 const step = 2.5;
 const paths: string[] = [];
 for(let z=-65; z<65; z+=step) {
  let run:number|null=null;
  for(let x=-100; x<=100; x+=step) {
   const water=x<100 && sampleHydro({x:x+step/2,z:z+step/2},0,'neap').water;
   if(water && run===null) run=x;
   if(!water && run!==null) {
    paths.push('M'+run+' '+z+'h'+(x-run)+'v'+step+'H'+run+'z');
    run=null;
   }
  }
 }
 return paths.join('');
}

export function mountUI(root:HTMLElement, dispatch:(a:GameAction)=>void): {
 update(state:GameState):void; destroy():void; getMode():Mode; getImmersive():boolean
} {
 root.classList.add('tide-ui');
 root.innerHTML = `
 <header class="ta-masthead" aria-label="潮汐手记">
  <span class="ta-seal" aria-hidden="true">潮</span>
  <div><h1>潮汐手记</h1><p>江海图志 · 初卷</p></div>
 </header>
 <section class="ta-conditions ta-glass" aria-label="水文与时间">
  <div class="ta-clock"><span>潮周</span><strong data-ui="cycle">一</strong><i></i><span data-ui="clock">00 分</span></div>
  <div class="ta-controls">
   <label class="ta-select" title="水文情境"><span>潮势</span><select data-ui="scenario" aria-label="潮势"><option value="neap">小潮</option><option value="spring">大潮</option><option value="storm">风暴</option></select></label>
   <button type="button" class="ta-time-btn" data-action="pause" aria-label="暂停潮汐时间" aria-pressed="false">Ⅱ</button>
   <label class="ta-select ta-speed" title="潮时速度"><select data-ui="speed" aria-label="潮时速度"><option value="0.5">½×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
   <button class="ta-icon-btn" data-action="immerse" type="button" aria-label="沉浸模式" title="沉浸模式 (H)">${icons.eye}</button>
  </div>
 </section>
 <section class="ta-mission ta-glass" aria-label="今日行舟">
  <div class="ta-kicker"><span>行舟札记</span><span class="ta-count" data-ui="coins">〇 文</span></div>
  <h2 data-ui="mission-title">初到江口</h2>
  <p data-ui="mission-text" class="ta-mission-text">循水而行，察潮作图。</p>
  <div class="ta-mission-meta"><span data-ui="mission-progress"></span><span data-ui="mission-reward"></span></div>
  <div class="ta-ship-line">
   <span class="ta-ship-icon" aria-hidden="true">${icons.boat}</span>
   <label class="ta-select"><select data-ui="ship" aria-label="选择船只">${kinds.map(k=>'<option value="'+k+'">'+esc(SHIPS[k].name)+'</option>').join('')}</select></label>
   <span class="ta-ship-spec" data-ui="ship-spec"></span>
  </div>
  <div class="ta-boat-status" data-ui="boat-status">轻舟待发</div>
 </section>
 <div class="ta-notice" data-ui="notice" role="status" aria-live="polite"></div>
 <nav class="ta-toolbar" aria-label="观测与航图">
  <div class="ta-tool-pair">
   <button type="button" data-action="float" class="ta-tool" title="投浮标，观水流">${icons.float}<span>投浮标<small>辨水流</small></span></button>
   <button type="button" data-action="pole" class="ta-tool" title="以测深杆量水深">${icons.pole}<span>测水深<small>探浅滩</small></span></button>
   <button type="button" data-action="gauge" class="ta-tool" title="验潮尺测水位">${icons.gauge}<span>验潮尺<small>记水位</small></span></button>
  </div>
  <div class="ta-tool-pair">
   <button type="button" data-action="chart" class="ta-tool ta-atlas-tool" aria-expanded="false">${icons.chart}<span>翻航图<small data-ui="chart-count">尚未落点</small></span></button>
   <button type="button" data-action="resetBoat" class="ta-tool ta-quiet" title="将船送回起港">${icons.reset}<span>归港<small>回起点</small></span></button>
  </div>
 </nav>
 <aside class="ta-atlas" data-ui="atlas" aria-label="纸本航图" hidden>
  <div class="ta-atlas-scroll">
   <header class="ta-atlas-head">
    <div><span class="ta-kicker">卷一 · 江口图</span><h2>潮汐航图</h2></div>
    <button type="button" class="ta-close" data-action="chart" aria-label="合上航图">${icons.close}</button>
   </header>
   <div class="ta-map-wrap">
    <svg data-ui="map" viewBox="-100 -65 200 130" xmlns="${SVG}" tabindex="0" role="img" aria-label="江口岸线图。点按落点；键盘方向键移动十字，回车落点。">
     <defs>
      <pattern id="ta-paper-lines" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0v10" stroke="#645e4c" stroke-width=".19" fill="none" opacity=".23"/></pattern>
      <pattern id="ta-water-lines" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2Q2 1 4 2T8 2" stroke="#426e69" stroke-width=".23" fill="none" opacity=".22"/></pattern>
      <clipPath id="ta-water-clip"><path data-ui="water-clip"/></clipPath>
     </defs>
     <rect x="-100" y="-65" width="200" height="130" rx="1" fill="#dbd0b6"/>
     <rect x="-100" y="-65" width="200" height="130" fill="url(#ta-paper-lines)"/>
     <path data-ui="water-path" fill="#9bb6ac" stroke="#6e9187" stroke-width=".18"/>
     <rect x="-100" y="-65" width="200" height="130" fill="url(#ta-water-lines)" clip-path="url(#ta-water-clip)"/>
     <g font-family="serif" font-size="5.2" fill="#665e4a"><path d="M87 -46l3.5-11 3.5 11-3.5-3.8Z" fill="#626653"/><text x="90.5" y="-39.5" text-anchor="middle">北</text><path d="M-93 53h20m-20-2v4m20-4v4" stroke="#665e4a" stroke-width=".5"/><text x="-83" y="60" text-anchor="middle" font-size="4.5">20 m</text></g>
     <g data-ui="bridge"></g>
     <g data-ui="obs"></g>
     <polyline data-ui="course" fill="none" stroke="#a55235" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 1.8"/>
     <g data-ui="marks"></g>
     <g data-ui="voyage-marks"></g>
     <g data-ui="port" font-family="serif" font-size="5.5" text-anchor="middle" fill="#344b45"></g>
     <g data-ui="boat-marker"><circle r="4.1" fill="#eee4c8" opacity=".83"/><path d="M0 3.7-2.7-3.7 0-2.3 2.7-3.7Z" stroke="#294e4b" stroke-width=".5" fill="#294e4b"/></g>
     <circle data-ui="npc-marker" r="2.4" fill="#a55235" stroke="#fff6d9" stroke-width=".65" visibility="hidden"/>
     <g data-ui="cursor" style="display:none" stroke="#714335" stroke-width=".8" fill="none"><circle r="3"/><path d="M-5 0h10M0-5v10"/></g>
    </svg>
    <div class="ta-map-caption"><span>岸线略图 · 水深以实测为准</span><span><i></i> 测点 <b></b> 航线 <em data-ui="failure-key" hidden>× 受阻</em></span></div>
   </div>
   <div class="ta-map-actions">
    <button type="button" data-action="markMode" class="ta-paper-button ta-mark-mode" aria-pressed="false">在江面落点</button>
    <button type="button" data-action="undoMark" class="ta-paper-button">撤点</button>
    <button type="button" data-action="clearChart" class="ta-text-btn">清图</button>
   </div>
   <p class="ta-guidance" data-ui="guidance">点按航图，依次落下中途航标；终点自动衔接东埠。</p>
   <div class="ta-course-status"><span data-ui="route-length">航标 0</span><span data-ui="validated" class="ta-stamp-note">未盖验印</span></div>
   <div class="ta-field"><label for="ta-depart">启航潮分</label><div class="ta-depart"><input id="ta-depart" data-ui="depart" type="range" min="0" max="119" step="1" aria-label="启航潮分"><output data-ui="depart-value" for="ta-depart">00</output><button type="button" class="ta-text-btn" data-action="departNow">取此刻</button></div></div>
   <div class="ta-launch">
    <button type="button" data-action="startTrial" class="ta-primary">亲自试航</button>
    <button type="button" data-action="dispatch" class="ta-paper-button">交船照图</button>
   </div>
   <p class="ta-guidance" data-ui="trial-note">亲自试航可探路；舟人照图抵达，航图才可盖验印。</p>
   <details class="ta-journal ta-voyage-journal" data-ui="voyage-journal" hidden open><summary>行舟录 <span data-ui="voyage-count">0 趟</span></summary><ol data-ui="voyages" class="ta-voyages"></ol></details>
   <details class="ta-journal"><summary>测潮录 <span data-ui="read-count">0 笔</span></summary><ul data-ui="readings" class="ta-readings"></ul></details>
   <details class="ta-journal"><summary>手记与案卷</summary><label class="ta-note-label" for="ta-notes">随手记下航道、潮候或危险处</label><textarea id="ta-notes" data-ui="notes" rows="3" maxlength="500" placeholder="例如：北汊桥下潮高不宜行帆…"></textarea><p class="ta-history" data-ui="history"></p><button class="ta-text-btn ta-restart" type="button" data-action="resetAll">另启新卷</button></details>
  </div>
 </aside>
 <button type="button" class="ta-reveal" data-action="immerse" title="恢复操作界面 (H)" aria-label="恢复操作界面">返<span>图</span></button>
 `;

 const domCache=new Map<string,Element>();
 const lookup=<T extends Element>(selector:string)=>{let el=domCache.get(selector);if(!el){el=root.querySelector(selector)!;domCache.set(selector,el)}return el as T};
 const $=<T extends Element=HTMLElement>(name:string)=>lookup<T>('[data-ui="'+name+'"]');
 const btn=(name:string)=>lookup<HTMLButtonElement>('button[data-action="'+name+'"]');
 const write=(name:string,value:string)=>{const el=$(name);if(el.textContent!==value) el.textContent=value;};
 const map=$<SVGSVGElement>('map');
 const modeButton=btn('markMode');
 const atlas=$<HTMLElement>('atlas');
 const notes=$<HTMLTextAreaElement>('notes');
 const depart=$<HTMLInputElement>('depart');
 const scenarioEl=$<HTMLSelectElement>('scenario');
 const shipEl=$<HTMLSelectElement>('ship');
 const speedEl=$<HTMLSelectElement>('speed');
 const cleanups: (()=>void)[]=[];
 let state:GameState|null=null, mode:Mode='navigate', immersive=false, chartOpen=false;
 let chartSignature='', readingsSignature='', historySignature='';
 let previousVoyages:GameState['voyages'], previousVoyageScenario:Scenario|undefined;
 let cursor:Point={x:0,z:0};
 const bind=<K extends keyof HTMLElementEventMap>(el:EventTarget,key:K,listener:(event:HTMLElementEventMap[K])=>void)=>{
  const handler=listener as EventListener; el.addEventListener(key,handler); cleanups.push(()=>el.removeEventListener(key,handler));
 };
 function setChart(open:boolean){
  chartOpen=open;
  atlas.hidden=!open;
  root.classList.toggle('ta-open',open);
  btn('chart').setAttribute('aria-expanded',String(open));
  if(!open) setMode('navigate');
 }
 function setMode(next:Mode){
  mode=next;
  root.classList.toggle('ta-marking',mode==='chart');
  modeButton.setAttribute('aria-pressed',String(mode==='chart'));
  modeButton.textContent=mode==='chart'?'落点中 · 返回行舟':'在江面落点';
  write('guidance',mode==='chart'?'点按江面，落下新航标；完成后切回行舟。':'点按航图，依次落下中途航标；终点自动衔接东埠。');
 }
 function setImmersive(on:boolean){
  immersive=on;
  root.classList.toggle('ta-immersed',on);
  if(on) setMode('navigate');
 }
 const act=(action:GameAction)=>dispatch(action);
 bind(root,'click', e=>{
  const el=(e.target as Element|null)?.closest<HTMLButtonElement>('button[data-action]');
  if(!el || !root.contains(el) || el.disabled) return;
  switch(el.dataset.action){
   case 'float':case 'pole':case 'gauge': act({type:'measure',method:el.dataset.action});break;
   case 'chart':setChart(!chartOpen);break;
   case 'markMode':setMode(mode==='chart'?'navigate':'chart');break;
   case 'immerse':setImmersive(!immersive);break;
   case 'undoMark':act({type:'undoMark'});break;
   case 'clearChart':act({type:'clearChart'});break;
   case 'startTrial':setMode('navigate');setChart(false);act({type:'startTrial'});break;
   case 'dispatch':setMode('navigate');setChart(false);act({type:'dispatch'});break;
   case 'resetBoat':setMode('navigate');act({type:'resetBoat'});break;
   case 'pause':act({type:'pause'});break;
   case 'departNow':if(state)act({type:'depart',time:minute(state.time)});break;
   case 'resetAll':if(window.confirm('重新开始？这会清空此卷中的航图、观测与行舟记录。')) {setMode('navigate');act({type:'resetAll'});}break;
  }
 });
 bind(scenarioEl,'change',()=>act({type:'scenario',scenario:scenarioEl.value as Scenario}));
 bind(shipEl,'change',()=>act({type:'ship',ship:shipEl.value as ShipKind}));
 bind(speedEl,'change',()=>act({type:'speed',speed:Number(speedEl.value)}));
 bind(depart,'input',()=>act({type:'depart',time:Number(depart.value)}));
 bind(notes,'input',()=>act({type:'notes',notes:notes.value}));
 const moveCursor=()=>{
  const g=$<SVGGElement>('cursor');
  g.style.display='';
  g.setAttribute('transform','translate('+cursor.x+' '+cursor.z+')');
 };
 function markPoint(p:Point){
  cursor={x:Math.max(-100,Math.min(100,p.x)),z:Math.max(-65,Math.min(65,p.z))};
  act({type:'mark',point:{...cursor}});
 }
 bind(map,'click',e=>{
  const mat=map.getScreenCTM();
  if(!mat) return;
  const p=map.createSVGPoint();p.x=e.clientX;p.y=e.clientY;
  const local=p.matrixTransform(mat.inverse());
  if(local.x>=-100&&local.x<=100&&local.y>=-65&&local.y<=65) markPoint({x:Math.round(local.x*10)/10,z:Math.round(local.y*10)/10});
 });
 bind(map,'keydown',e=>{
  const step=e.shiftKey?10:3;
  if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();markPoint(cursor);moveCursor();return;}
  if(e.key==='ArrowLeft')cursor.x-=step;
  else if(e.key==='ArrowRight')cursor.x+=step;
  else if(e.key==='ArrowUp')cursor.z-=step;
  else if(e.key==='ArrowDown')cursor.z+=step;
  else return;
  e.preventDefault();e.stopPropagation();
  cursor.x=Math.max(-100,Math.min(100,cursor.x));cursor.z=Math.max(-65,Math.min(65,cursor.z));
  moveCursor();
 });
 bind(map,'focus',()=>moveCursor());
 bind(map,'blur',()=>{$<SVGGElement>('cursor').style.display='none';});
 bind(window,'keydown',e=>{
  const t=e.target as HTMLElement|null;
  if(t?.matches('input,select,textarea,[contenteditable]')||e.ctrlKey||e.metaKey||e.altKey) return;
  if(e.key==='Escape'){if(immersive)setImmersive(false);else if(chartOpen)setChart(false);else setMode('navigate');}
  if(e.key.toLowerCase()==='h')setImmersive(!immersive);
 });
 const water=waterPath();
 $<SVGPathElement>('water-path').setAttribute('d',water);
 $<SVGPathElement>('water-clip').setAttribute('d',water);
 const port=(p:Point,label:string)=>'<circle cx="'+p.x+'" cy="'+p.z+'" r="3.4" fill="#eee3c9" stroke="#40564d" stroke-width=".7"/><circle cx="'+p.x+'" cy="'+p.z+'" r="1.5" fill="#40564d"/><text x="'+p.x+'" y="'+(p.z+8)+'">'+label+'</text>';
 $<SVGGElement>('port').innerHTML=port(START,'西港')+port(DEST,'东埠');
 const br=WORLD.bridge;
 $<SVGGElement>('bridge').innerHTML='<g transform="translate('+br.x+' '+br.z+')"><path d="M-3.6-10h7.2v20h-7.2Z" fill="#b49c78" stroke="#695e49" stroke-width=".55"/><path d="M-1.8-10v20M1.8-10v20" stroke="#e1d4b4" stroke-width=".55"/><text x="0" y="-12" text-anchor="middle" font-family="serif" font-size="5.2" fill="#665e4a">石桥</text></g>';

 function update(s:GameState){
  state=s;
  write('cycle',String(Math.floor(Math.max(0,s.time)/120)+1));
  write('clock',String(minute(s.time)).padStart(2,'0')+' 分');
  if(scenarioEl.value!==s.scenario) scenarioEl.value=s.scenario;
  if(shipEl.value!==s.ship) shipEl.value=s.ship;
  if(speedEl.value!==String(s.speed)) speedEl.value=String(s.speed);
  speedEl.disabled=Boolean(s.trialActive||s.npc?.active);
  speedEl.title=speedEl.disabled?'试航及复航期间固定潮时，保障检验可复现':'潮时速度';
  const pause=btn('pause');
  const pauseText=s.paused?'▶':'Ⅱ';
  if(pause.textContent!==pauseText)pause.textContent=pauseText;
  pause.setAttribute('aria-pressed',String(s.paused));pause.setAttribute('aria-label',s.paused?'恢复潮汐时间':'暂停潮汐时间');
  const mission=s.missions[s.missionIndex];
  write('mission-title',mission?.title??'行舟札记 · 已成');
  write('mission-text',mission?.description??'所托皆成。潮涨潮落，且依自己的心意，继续试探新的航路。');
  write('mission-progress','已成 '+s.fulfilled.length+' / '+s.missions.length+' 札');
  write('mission-reward',mission&&!s.fulfilled.includes(mission.id)?'酬 '+mission.reward+' 文':'');
  write('coins',String(s.coins)+' 文');
  const spec=SHIPS[s.ship];
  write('ship-spec','吃水 '+n(spec.draft)+' · 桅 '+n(spec.mast)+' m');
  const b=s.boat;
  const status=b.grounded?'搁浅 · 候潮或返港':b.collided?'遇阻 · 另择航道':s.npc?.active?'舟人照图 · 第 '+(s.npc.routeIndex+1)+' 航段':s.trialActive?'亲自试航 · 第 '+((s.trialIndex??0)+1)+' 航段':distance(b.position,START)<4?'西港 · 待发':'循水而行';
  write('boat-status',status);
  root.classList.toggle('ta-danger',b.grounded||b.collided);
  write('notice',s.notice||'点按水面掌舵，或翻航图记下你所见。');
  const points=s.chart.waypoints;
  const chartKey=points.map(pointAttr).join(';')+'|'+s.chart.validated;
  if(chartKey!==chartSignature){
   chartSignature=chartKey;
   const route=points.filter(p=>distance(p,START)>3&&distance(p,DEST)>3);
   $<SVGPolylineElement>('course').setAttribute('points',points.length?[START,...route,DEST].map(pointAttr).join(' '):'');
   $<SVGGElement>('marks').innerHTML=points.map((p,i)=>'<g transform="translate('+n(p.x,2)+' '+n(p.z,2)+')"><circle r="3" fill="#a55235" stroke="#f5e8ce" stroke-width=".5"/><text text-anchor="middle" y="1.65" fill="#fff7e5" font-size="4.35" font-family="serif">'+(i+1)+'</text></g>').join('');
   let length=0,prev=START;for(const p of (points.length?[...route,DEST]:[])){length+=distance(prev,p);prev=p;}
   write('route-length','航标 '+points.length+' · '+Math.round(length)+' m');
   write('validated',s.chart.validated?'复航验讫':'未盖验印');
   $('validated').classList.toggle('ta-valid',s.chart.validated);
   write('chart-count',points.length?points.length+' 枚航标':'尚未落点');
  }
  btn('undoMark').disabled=points.length===0;
  btn('clearChart').disabled=points.length===0;
  btn('startTrial').disabled=points.length===0 || Boolean(s.npc?.active);
  btn('dispatch').disabled=points.length===0 || Boolean(s.npc?.active);
  write('trial-note',s.npc?.active?'舟人正在按你所记航标行驶；潮时固定。':s.trialActive?(s.trialOffRoute?'亲航已偏离航图，仍可探路并记下补充航标。':'亲航中：沿所记航标行舟，潮时固定。'):s.chart.validated?'舟人已按图抵达东埠，航图盖验印。':'亲自试航可探路；舟人照图抵达，航图才可盖验印。');
  const departure=String(minute(s.chart.depart));
  if(depart.value!==departure && document.activeElement!==depart)depart.value=departure;
  write('depart-value',departure.padStart(2,'0')+'分');
  if(notes.value!==s.chart.notes&&document.activeElement!==notes) notes.value=s.chart.notes;
  $<SVGGElement>('boat-marker').setAttribute('transform','translate('+n(b.position.x,2)+' '+n(b.position.z,2)+') rotate('+n(-b.heading*180/Math.PI,2)+')');
  const npcMark=$<SVGCircleElement>('npc-marker');
  if(s.npc?.active||s.npc?.arrived){
   npcMark.setAttribute('visibility','visible');npcMark.setAttribute('cx',n(s.npc.boat.position.x,2));npcMark.setAttribute('cy',n(s.npc.boat.position.z,2));
  }else npcMark.setAttribute('visibility','hidden');
  if(s.voyages!==previousVoyages||s.scenario!==previousVoyageScenario){
   previousVoyages=s.voyages;previousVoyageScenario=s.scenario;
   const voyages=s.voyages??[];
   const failures=voyages.filter(v=>!v.arrived&&Number.isFinite(v.position?.x)&&Number.isFinite(v.position?.z));
   $<HTMLElement>('voyage-journal').hidden=voyages.length===0;
   $<HTMLElement>('failure-key').hidden=failures.length===0;
   write('voyage-count',voyages.length+' 趟');
   $<SVGGElement>('voyage-marks').innerHTML=failures.slice(-12).map(v=>'<g opacity="'+(v.scenario===s.scenario?'1':'.45')+'" transform="translate('+n(v.position.x,2)+' '+n(v.position.z,2)+')"><title>'+esc((scenarios[v.scenario]??'')+' · '+minute(v.depart)+'分 · '+v.reason)+'</title><circle r="3.7" fill="#ebd6b7" stroke="#a14f36" stroke-width=".72" stroke-dasharray="1.5 1"/><path d="M-1.9-1.9 1.9 1.9M1.9-1.9-1.9 1.9" stroke="#a14f36" stroke-width=".95" stroke-linecap="round"/></g>').join('');
   $<HTMLOListElement>('voyages').innerHTML=voyages.slice(-6).reverse().map(v=>'<li><div class="ta-voyage-heading"><strong class="'+(v.arrived?'ta-voyage-arrived':'ta-voyage-failed')+'">'+(v.arrived?'抵埠':String(v.reason).includes('搁浅')?'搁浅':'受阻')+'</strong><span>'+esc(SHIPS[v.ship]?.name??'舟')+' · '+esc(scenarios[v.scenario]??'潮候')+' '+minute(v.depart)+'分</span></div><p>'+esc(v.reason)+'</p><small>停于 '+n(v.position?.x,0)+', '+n(v.position?.z,0)+' · 航标 '+(v.waypoints?.length??0)+' 枚</small></li>').join('');
  }
  const Readings=s.readings;
  const readsKey=Readings.map(r=>r.id).join('|');
  if(readsKey!==readingsSignature){
   readingsSignature=readsKey;
   write('read-count',Readings.length+' 笔');
   $<SVGGElement>('obs').innerHTML=Readings.slice(-100).map((r,i,visible)=>{
    const value=r.method==='pole'?'水深 '+n(r.depth,2)+' m':r.method==='gauge'?'水位 '+n(r.level,2)+' m':'流速 '+n(Math.hypot(r.current.x,r.current.z),2)+' m/s';
    const color=r.method==='float'?'#52706e':r.method==='pole'?'#a1844c':'#685e87';
    const mag=Math.hypot(r.current.x,r.current.z),arrowLen=Math.min(8,mag*7);
    const arrow=r.method==='float'&&mag>.04?'<path d="M0 0l'+n(r.current.x/mag*arrowLen,2)+' '+n(r.current.z/mag*arrowLen,2)+'" stroke="'+color+'" stroke-width=".7"/>':'';
    const label=i===visible.length-1?'<text x="3" y="-2" stroke="#e5deca" stroke-width=".6" paint-order="stroke" font-family="serif" font-size="4" fill="'+color+'">'+value+'</text>':'';
    return '<g transform="translate('+n(r.point.x,2)+' '+n(r.point.z,2)+')"><title>'+methods[r.method]+' · '+minute(r.time)+'分 · '+value+'</title>'+arrow+'<circle r="1.65" fill="'+color+'" stroke="#fbefd2" stroke-width=".4"/>'+label+'</g>';
   }).join('');
   $<HTMLUListElement>('readings').innerHTML=Readings.length?Readings.slice(-10).reverse().map(r=>{
    const value=r.method==='pole'?'水深 '+n(r.depth,2)+' m':r.method==='gauge'?'水位 '+n(r.level,2)+' m':'流速 '+n(Math.hypot(r.current.x,r.current.z),2)+' m/s';
    const flow=r.method==='float'?' · '+(Math.hypot(r.current.x,r.current.z)<.02?'近乎静水':Math.abs(r.current.x)>Math.abs(r.current.z)?r.current.x>=0?'向东':'向西':r.current.z>=0?'向南':'向北'):'';
    return '<li><strong>'+methods[r.method]+'</strong><span>'+value+flow+'</span><small>'+scenarios[r.scenario]+' '+String(minute(r.time)).padStart(2,'0')+'分 · '+n(r.point.x,0)+', '+n(r.point.z,0)+'</small></li>';
   }).join(''):'<li class="ta-empty">尚无实测。行舟途中，用浮标、测深杆或潮尺记下一笔。</li>';
   if(!Readings.length)write('read-count','0 笔');
  } else if(!Readings.length && !$<HTMLUListElement>('readings').textContent) {
   $<HTMLUListElement>('readings').innerHTML='<li class="ta-empty">尚无实测。行舟途中，用浮标、测深杆或潮尺记下一笔。</li>';
  }
  const hKey=s.fulfilled.join('|')+'|'+s.coins;
  if(hKey!==historySignature){
   historySignature=hKey;
   write('history',s.fulfilled.length?s.missions.filter(m=>s.fulfilled.includes(m.id)).map(m=>'已成 · '+m.title).join('　')+'　｜　共 '+s.coins+' 文':'此卷尚无已成之札。');
  }
 }
 return {update,destroy(){for(const cleanup of cleanups)cleanup();root.classList.remove('tide-ui','ta-open','ta-immersed','ta-marking','ta-danger');root.replaceChildren();},getMode(){return mode;},getImmersive(){return immersive;}};
}

