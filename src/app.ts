import * as THREE from 'three';
import type { GameAction, GameState, Point, ShipKind } from './contracts.ts';
import { START, DEST, sampleHydro } from './world.ts';
import { createGame, loadGame, reduceGame, saveGame, tickGame } from './game.ts';
import { createScenery } from './scene.ts';
import { createWater } from './water.ts';
import { createBoatMesh, updateBoatMesh } from './boats.ts';
import { mountUI } from './ui.ts';
import { createSoundscape } from './audio.ts';
import './app.css';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function start(): void {
  const app = document.querySelector<HTMLElement>('#app');
  if (!app) throw new Error('Missing Tidebound Atlas app root');
  app.innerHTML = `<div id="tide-viewport"></div><div id="tide-interface"></div>
    <div class="tide-camera-controls" role="group" aria-label="视野与声音">
      <button type="button" class="tide-zoom" data-view="out" aria-label="缩小画面" title="缩小画面">−</button>
      <button type="button" class="tide-home" data-view="home" aria-label="回到全湾" title="回到全湾">归图</button>
      <button type="button" class="tide-zoom" data-view="in" aria-label="放大画面" title="放大画面">+</button>
      <button type="button" data-view="sound" aria-label="关闭环境音" title="关闭环境音" aria-pressed="true"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h3l5-4v12l-5-4H3z"/><path data-wave d="M14 7q3 3 0 6M17 5q5 5 0 10"/></svg></button>
    </div><div class="tide-feedback" role="status" aria-live="polite"></div><div class="tide-loading" role="status">正在绘制望潮湾</div>`;
  const viewport = app.querySelector<HTMLElement>('#tide-viewport')!;
  const overlay = app.querySelector<HTMLElement>('#tide-interface')!;
  const controls = app.querySelector<HTMLElement>('.tide-camera-controls')!;
  const feedback = app.querySelector<HTMLElement>('.tide-feedback')!;
  const loading = app.querySelector<HTMLElement>('.tide-loading')!;
  let state: GameState = loadGame() ?? createGame();
  let target: Point | null = null;
  let soundEnabled = true;
  const sound = createSoundscape();

  const scene = new THREE.Scene();
  const mist = new THREE.Color('#b8c9c5');
  const clearMist = new THREE.Color('#b8c9c5');
  const springMist = new THREE.Color('#b8c8c3');
  const stormMist = new THREE.Color('#899b9d');
  scene.background = mist;
  const fog = new THREE.Fog(mist, 190, 395);
  scene.fog = fog;
  const sky = new THREE.HemisphereLight('#e7f0ed', '#797761', 1.55);
  scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff1d3', 2.05);
  sun.position.set(-55, 95, 32);
  scene.add(sun);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    console.error('Cannot initialize WebGL', err);
    loading.textContent = '当前浏览器无法开启图形渲染。请在 Safari 或支持 WebGL 2 的浏览器中打开。';
    loading.dataset.error = 'true';
    return;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  // All geometry has local contact shading/ambient occlusion. No costly shadow/reflection render passes.
  renderer.shadowMap.enabled = false;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '望潮湾。点击水域操舟，拖动平移视野，双指缩放；绘图模式点击标记航点。');
  viewport.appendChild(canvas);

  const scenery = createScenery(scene);
  const water = createWater(scene);
  const camera = new THREE.OrthographicCamera(-110,110,80,-80,0.5,600);
  // Fixed heading, 42° elevation; the opening view presents the west harbor at a
  // larger, inviting scale rather than showing the entire bay as a tiny map.
  // 归图 restores a complete overview; north is always up.
  let center: Point = { x: -48, z: -3 }, zoom = 1.5;
  let width = 1, height = 1, dpr = 1, maxDpr = 1, hasSized=false;
  const coarse = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frameCamera(): void {
    const aspect = width / height;
    const v = Math.max(116, 220 / Math.max(.1, aspect)) / zoom;
    camera.left = -v * aspect / 2;
    camera.right = v * aspect / 2;
    camera.top = v / 2;
    camera.bottom = -v / 2;
    camera.position.set(center.x, 148, center.z + 164);
    camera.lookAt(center.x, 0, center.z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function resize(): void {
    width = Math.max(1, viewport.clientWidth);
    height = Math.max(1, viewport.clientHeight);
    const device = window.devicePixelRatio || 1;
    maxDpr = Math.min(device, coarse ? 1.5 : 1.8, Math.sqrt((coarse ? 1_800_000 : 3_000_000) / (width * height)));
    const min = Math.min(.75, maxDpr);
    dpr = clamp(!hasSized ? maxDpr : dpr, min, maxDpr); hasSized=true;
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    frameCamera();
  }
  resize();
  new ResizeObserver(resize).observe(viewport);

  const boats = new Map<string, THREE.Group>();
  function boatMesh(kind: ShipKind, role: 'player'|'npc'): THREE.Group {
    const key = `${role}:${kind}`;
    let mesh = boats.get(key);
    if (!mesh) {
      mesh = createBoatMesh(kind);
      scene.add(mesh);
      boats.set(key, mesh);
    }
    return mesh;
  }

  // Route and observations are a diegetic chart overlay, never a second rendering pass.
  const marks = new THREE.Group();
  scene.add(marks);
  const routeMaterial = new THREE.LineDashedMaterial({color:'#f7d890',transparent:true,opacity:.91,dashSize:2.5,gapSize:1.45,depthTest:false,depthWrite:false});
  const routeGeometry = new THREE.BufferGeometry();
  const routeVertices = new Float32Array(18 * 3);
  const routeDistances = new Float32Array(18);
  const routePosition = new THREE.BufferAttribute(routeVertices,3).setUsage(THREE.DynamicDrawUsage);
  const routeDistance = new THREE.BufferAttribute(routeDistances,1).setUsage(THREE.DynamicDrawUsage);
  routeGeometry.setAttribute('position',routePosition);
  routeGeometry.setAttribute('lineDistance',routeDistance);
  routeGeometry.setDrawRange(0,0);
  const route = new THREE.Line(routeGeometry,routeMaterial);
  route.renderOrder = 11;
  route.frustumCulled = false;
  marks.add(route);
  const waypointGeometry = new THREE.RingGeometry(1.11,1.43,24).rotateX(-Math.PI/2);
  const waypointMaterial = new THREE.MeshBasicMaterial({color:'#fff0a7',transparent:true,opacity:.95,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
  const readingGeometry = new THREE.CircleGeometry(.58,14).rotateX(-Math.PI/2);
  const readingMaterial = new THREE.MeshBasicMaterial({color:'#8de1e4',transparent:true,opacity:.86,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
  // Markers use just two instanced draw calls regardless of how much is charted.
  const waypointMarks = new THREE.InstancedMesh(waypointGeometry,waypointMaterial,16);
  const readingMarks = new THREE.InstancedMesh(readingGeometry,readingMaterial,48);
  for(const batch of [waypointMarks,readingMarks]){
    batch.count=0;batch.renderOrder=12;batch.frustumCulled=false;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);marks.add(batch);
  }
  const markMatrix = new THREE.Matrix4();
  const vizHeight = 2.3;
  let previousWaypoints: Point[] | undefined;
  let previousReadings: GameState['readings'] | undefined;
  let previousScenario: GameState['scenario'] | undefined;
  function refreshMarks(): void {
    if (previousWaypoints !== state.chart.waypoints) {
      previousWaypoints = state.chart.waypoints;
      const waypoints = state.chart.waypoints;
      const points = waypoints.length ? [START,...waypoints.filter(p=>distance(p,START)>3&&distance(p,DEST)>3),DEST] : [];
      let covered=0;
      points.forEach((p,i)=>{
        if(i)covered+=distance(p,points[i-1]);
        routeVertices.set([p.x,vizHeight,p.z],i*3);routeDistances[i]=covered;
      });
      routeGeometry.setDrawRange(0,points.length);routePosition.needsUpdate=true;routeDistance.needsUpdate=true;
      route.visible = points.length > 1;
      const icons=points.slice(1,-1);waypointMarks.count=icons.length;
      icons.forEach((p,i)=>waypointMarks.setMatrixAt(i,markMatrix.makeTranslation(p.x,vizHeight+.03,p.z)));
      waypointMarks.instanceMatrix.needsUpdate=true;
    }
    if (previousReadings !== state.readings || previousScenario !== state.scenario) {
      previousReadings=state.readings; previousScenario=state.scenario;
      const readings=state.readings.filter(r=>r.scenario===state.scenario).slice(-48);
      readingMarks.count=readings.length;
      readings.forEach((r,i)=>readingMarks.setMatrixAt(i,markMatrix.makeTranslation(r.point.x,vizHeight+.06,r.point.z)));
      readingMarks.instanceMatrix.needsUpdate=true;
    }
  }
  const targetGeometry = new THREE.RingGeometry(1.25,1.51,32).rotateX(-Math.PI/2);
  const targetMaterial = new THREE.MeshBasicMaterial({color:'#fff5d4',opacity:.88,transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
  const targetMark = new THREE.Mesh(targetGeometry,targetMaterial);
  targetMark.renderOrder=13;targetMark.visible=false;marks.add(targetMark);

  let ui: ReturnType<typeof mountUI>;
  let feedbackTimer: number | undefined;
  let saveTimer: number | undefined;
  function flash(message: string): void {
    feedback.textContent = message;
    feedback.dataset.show='true';
    window.clearTimeout(feedbackTimer);
    feedbackTimer=window.setTimeout(()=>{feedback.dataset.show='false';},1800);
  }
  function dispatch(action: GameAction): void {
    if (action.type==='setTarget') {
      const p=action.point;
      if (!Number.isFinite(p.x)||!Number.isFinite(p.z)||Math.abs(p.x)>100||Math.abs(p.z)>65||!sampleHydro(p,state.time,state.scenario,state.ship).water) {
        flash('此处无水路。请在水面上点选航向。');
        return;
      }
      target = distance(p,state.boat.position)<.9 ? null : {...p};
      return;
    }
    const old=state;
    state=reduceGame(state,action);
    if (['startTrial','dispatch','resetBoat','resetAll','ship','scenario'].includes(action.type)) target=null;
    if (action.type==='measure'&&state.readings!==old.readings) {
      const last=state.readings.at(-1);
      if(action.method==='float'&&last) {
        water.releaseFloat?.(last.point,last.time,last.scenario);
        sound.plop();
      }
    }
    refreshMarks();
    ui?.update(state);
    if(action.type==='notes'||action.type==='depart'){
      // Sliders and text can dispatch dozens of input events per second; save once after the gesture.
      window.clearTimeout(saveTimer);saveTimer=window.setTimeout(()=>saveGame(state),450);
    }else if(action.type!=='pause'&&action.type!=='speed')saveGame(state);
  }
  ui=mountUI(overlay,dispatch);
  ui.update(state);
  refreshMarks();

  // Convert pointer pixels to the estuary. The second projection accounts for the tide height.
  const pointerNdc=new THREE.Vector2(),raycaster=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0),hit=new THREE.Vector3();
  function worldAt(x:number,y:number,tide=false):Point|null {
    const rect=canvas.getBoundingClientRect();
    pointerNdc.set(2*(x-rect.left)/Math.max(1,rect.width)-1,1-2*(y-rect.top)/Math.max(1,rect.height));
    raycaster.setFromCamera(pointerNdc,camera);plane.constant=0;
    if(!raycaster.ray.intersectPlane(plane,hit))return null;
    if(tide){
      plane.constant=-sampleHydro({x:hit.x,z:hit.z},state.time,state.scenario,state.ship).level;
      raycaster.ray.intersectPlane(plane,hit);
      plane.constant=0;
    }
    return {x:hit.x,z:hit.z};
  }
  function setCenter(p:Point):void {
    center={x:clamp(p.x,-88,88),z:clamp(p.z,-58,58)};
    frameCamera();
  }
  function pan(oldX:number,oldY:number,newX:number,newY:number):void{
    const a=worldAt(oldX,oldY),b=worldAt(newX,newY);
    if(a&&b)setCenter({x:center.x+a.x-b.x,z:center.z+a.z-b.z});
  }
  function zoomAt(z:number,x?:number,y?:number):void {
    const before=x!==undefined&&y!==undefined?worldAt(x,y):null;
    zoom=clamp(z,.84,3.2);frameCamera();
    if(before&&x!==undefined&&y!==undefined){const after=worldAt(x,y);if(after)setCenter({x:center.x+before.x-after.x,z:center.z+before.z-after.z});}
  }
  function homeView():void{center={x:0,z:-3};zoom=1;frameCamera();}
  function selectWorld(x:number,y:number):void{
    const p=worldAt(x,y,true);if(!p)return;
    if(ui.getMode()==='chart'){
      dispatch({type:'mark',point:p});
    } else {
      dispatch({type:'setTarget',point:p});
    }
  }

  type Pixel={x:number;y:number};
  const pointers=new Map<number,Pixel>();
  let down:Pixel|null=null,moved=false,multiple=false;
  const mid=(a:Pixel,b:Pixel):Pixel=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const span=(a:Pixel,b:Pixel)=>Math.max(4,Math.hypot(a.x-b.x,a.y-b.y));
  canvas.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(pointers.size===0){down={x:e.clientX,y:e.clientY};moved=false;multiple=false;}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size>1){multiple=true;moved=true;}
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove',e=>{
    const previous=pointers.get(e.pointerId);if(!previous)return;
    const next={x:e.clientX,y:e.clientY};
    if(pointers.size>=2){
      const pair=[...pointers.values()].slice(0,2);
      pointers.set(e.pointerId,next);
      const newer=[...pointers.values()].slice(0,2);
      const a=mid(pair[0],pair[1]),b=mid(newer[0],newer[1]);
      zoomAt(zoom*span(newer[0],newer[1])/span(pair[0],pair[1]),a.x,a.y);
      pan(a.x,a.y,b.x,b.y);moved=true;
    }else{
      pointers.set(e.pointerId,next);
      if(moved||!down||Math.hypot(next.x-down.x,next.y-down.y)>7){
        pan(moved?previous.x:down!.x,moved?previous.y:down!.y,next.x,next.y);moved=true;
      }
    }
    e.preventDefault();
  });
  function finishPointer(e:PointerEvent,cancel:boolean):void{
    if(!pointers.has(e.pointerId))return;
    const tap=!cancel&&pointers.size===1&&!multiple&&!moved&&down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<=7;
    pointers.delete(e.pointerId);
    if(pointers.size===0){if(tap)selectWorld(e.clientX,e.clientY);down=null;moved=false;multiple=false;}
    try{if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);}catch{}
  }
  canvas.addEventListener('pointerup',e=>finishPointer(e,false));
  canvas.addEventListener('pointercancel',e=>finishPointer(e,true));
  canvas.addEventListener('lostpointercapture',e=>finishPointer(e,true));
  canvas.addEventListener('wheel',e=>{
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
    zoomAt(zoom*Math.exp(-clamp(delta,-280,280)*.002),e.clientX,e.clientY);e.preventDefault();
  },{passive:false});
  canvas.addEventListener('contextmenu',e=>e.preventDefault());

  controls.addEventListener('click',e=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('button[data-view]');if(!button)return;
    switch(button.dataset.view){
      case 'out':zoomAt(zoom/1.24);break;
      case 'in':zoomAt(zoom*1.24);break;
      case 'home':homeView();break;
      case 'sound':
        soundEnabled=!soundEnabled;sound.setEnabled(soundEnabled);
        button.setAttribute('aria-pressed',String(soundEnabled));
        button.title=soundEnabled?'关闭环境音':'开启环境音';button.setAttribute('aria-label',button.title);
        button.querySelector('[data-wave]')?.setAttribute('visibility',soundEnabled?'visible':'hidden');
        break;
    }
  });
  app.addEventListener('pointerdown',()=>sound.start(),{capture:true,once:true});

  const keys=new Set<string>();
  const movement=new Set(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright']);
  let usingKeys=false;
  function editFocus(e:KeyboardEvent):boolean{
    const el=e.target instanceof HTMLElement?e.target:null;
    return !!(el?.closest('input,select,textarea,button,[contenteditable=true]'));
  }
  window.addEventListener('keydown',e=>{
    if(editFocus(e)||e.metaKey||e.ctrlKey||e.altKey)return;
    const k=e.key.toLowerCase();
    if(movement.has(k)){
      if(ui.getMode()!=='navigate')return;
      keys.add(k);e.preventDefault();sound.start();
    }else if(k==='escape'){target=null;keys.clear();}
    else if(k===' '&&!e.repeat){e.preventDefault();dispatch({type:'pause'});}
    else if(k==='home'){e.preventDefault();homeView();}
    else if(k==='+'||k==='='){e.preventDefault();zoomAt(zoom*1.2);}
    else if(k==='-'){e.preventDefault();zoomAt(zoom/1.2);}
  });
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur',()=>{keys.clear();});

  let lastTime=0,previousRender=0,nextFrame=0,accumulator=0,lastUI=0,lastSave=0;
  let meanFrame=16.67,slowFor=0,fastFor=0,lastQualityChange=0;
  let contextLost=false,ready=false;
  const fixed=1/60,frameInterval=1000/60;
  function adjustQuality(deltaMs:number,now:number):void{
    if(deltaMs<6||deltaMs>4000||!ready)return;
    deltaMs=Math.min(deltaMs,250);
    meanFrame=meanFrame*.94+deltaMs*.06;
    slowFor=meanFrame>24?slowFor+deltaMs:0;
    fastFor=meanFrame<18.5?fastFor+deltaMs:0;
    if(now-lastQualityChange<2200)return;
    const low=Math.min(.7,maxDpr);
    let next=dpr;
    if(slowFor>900){next=Math.max(low,dpr*.85);}
    else if(fastFor>6500){next=Math.min(maxDpr,dpr+.08);}
    if(Math.abs(next-dpr)>.035){dpr=next;renderer.setPixelRatio(dpr);lastQualityChange=now;slowFor=0;fastFor=0;}
  }
  function syncBoats():void{
    const player=boatMesh(state.ship,'player');
    const npc=state.npc?boatMesh(state.npc.ship,'npc'):null;
    for(const mesh of boats.values())mesh.visible=false;
    const together=state.npc?.active&&distance(state.boat.position,state.npc.boat.position)<2.6;
    player.visible=!together;
    updateBoatMesh(player,state.boat,state.time);
    player.position.y=sampleHydro(state.boat.position,state.time,state.scenario,state.ship).level;
    if(npc&&state.npc){
      npc.visible=true;updateBoatMesh(npc,state.npc.boat,state.time);
      npc.position.y=sampleHydro(state.npc.boat.position,state.time,state.scenario,state.npc.ship).level;
    }
  }
  function steering():void{
    if(ui.getMode()!=='navigate')keys.clear();
    let x=0,z=0;
    if(keys.has('a')||keys.has('arrowleft'))x--;
    if(keys.has('d')||keys.has('arrowright'))x++;
    if(keys.has('w')||keys.has('arrowup'))z--;
    if(keys.has('s')||keys.has('arrowdown'))z++;
    if(x||z){const l=Math.hypot(x,z),p=state.boat.position;target={x:clamp(p.x+x/l*11,-100,100),z:clamp(p.z+z/l*11,-65,65)};usingKeys=true;}
    else if(usingKeys){usingKeys=false;target=null;}
  }
  function animate(now:number):void{
    requestAnimationFrame(animate);
    if(document.hidden||contextLost){lastTime=0;previousRender=0;nextFrame=0;accumulator=0;return;}
    // Never render twice for a display frame; cap high refresh iPad/desktop at 60 Hz.
    if(nextFrame&&now<nextFrame-.75)return;
    const interval=state.paused?1000/15:frameInterval;
    nextFrame=nextFrame?nextFrame+interval:now+interval;
    if(nextFrame<now)nextFrame=now+interval;
    if(previousRender&&!state.paused)adjustQuality(now-previousRender,now);
    previousRender=now;
    const elapsed=lastTime?clamp((now-lastTime)/1000,0,.12):0;
    lastTime=now;
    accumulator+=elapsed;
    steering();
    let steps=0;
    while(accumulator>=fixed&&steps<7){
      if(target&&!usingKeys&&distance(target,state.boat.position)<1)target=null;
      state=tickGame(state,target,fixed);
      accumulator-=fixed;steps++;
    }
    if(steps===7)accumulator=Math.min(accumulator,fixed);
    const k=1-Math.exp(-elapsed*2.6);
    const isStorm=state.scenario==='storm';
    mist.lerp(isStorm?stormMist:state.scenario==='spring'?springMist:clearMist,k);
    fog.color.copy(mist);
    sun.intensity+=( (isStorm?.94:2.05)-sun.intensity)*k;
    sky.intensity+=((isStorm?1.68:1.55)-sky.intensity)*k;
    scenery.update(state.time,state.scenario);
    water.update(state.time,state.scenario,state.paused?0:elapsed);
    syncBoats();
    targetMark.visible=target!==null&&ui.getMode()==='navigate'&&!ui.getImmersive();
    if(target){targetMark.position.set(target.x,sampleHydro(target,state.time,state.scenario,state.ship).level+.08,target.z);targetMaterial.opacity=prefersReduced?.9:.75+Math.sin(now*.003)*.15;}
    if(now-lastUI>115){
      ui.update(state);refreshMarks();
      controls.hidden=ui.getImmersive();viewport.dataset.mode=ui.getMode();
      marks.visible=!ui.getImmersive();sound.update(state);lastUI=now;
    }
    if(now-lastSave>7500){saveGame(state);lastSave=now;}
    renderer.render(scene,camera);
    if(!ready){ready=true;loading.hidden=true;}
  }
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();contextLost=true;loading.hidden=false;loading.textContent='图形连接暂时中断，正在等待恢复';
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    contextLost=false;ready=false;lastTime=0;previousRender=0;nextFrame=0;accumulator=0;
  });
  document.addEventListener('visibilitychange',()=>{sound.setVisible(!document.hidden);if(document.hidden){keys.clear();saveGame(state);}});
  window.addEventListener('pagehide',()=>saveGame(state));
  syncBoats();
  scenery.update(state.time,state.scenario);water.update(state.time,state.scenario,0);
  // Nonblocking shader warm-up during the initial scene loading, not during navigation.
  void renderer.compileAsync(scene,camera).catch(err=>console.warn('Shader warmup',err)).finally(()=>requestAnimationFrame(animate));

  // Read-only diagnostics for visual and performance QA; no gameplay or personal data leaves the device.
  Object.defineProperty(window,'__tideDebug',{configurable:true,value:Object.freeze({
    get state(){return structuredClone(state);},
    get target(){return target?{...target}:null;},
    get metrics(){return {dpr,frameMs:meanFrame,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,zoom,width,height,contextLost};},
    project(p:Point){const h=sampleHydro(p,state.time,state.scenario,state.ship);const v=new THREE.Vector3(p.x,h.level,p.z).project(camera),r=canvas.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};}
  })});
}

start();
