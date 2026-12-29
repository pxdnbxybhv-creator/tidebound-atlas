import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIPS, START, DEST, WORLD, sampleHydro, initialBoat, stepBoat } from '../src/world.ts';
import type { Point, BoatState, ShipKind, Scenario } from '../src/contracts.ts';
const n={x:0,z:-32}, m={x:0,z:17}, b={x:10,z:-30.54};
test('one source geometry identifies channels, island and world limits',()=>{
  for(const p of [START,DEST,...WORLD.main,...WORLD.north])assert.equal(sampleHydro(p,0,'neap').water,true,JSON.stringify(p));
  for(const p of [{x:0,z:-4},{x:0,z:55},{x:110,z:0}])assert.equal(sampleHydro(p,0,'spring').water,false);
  assert.equal(sampleHydro(m,0,'spring').bridge,null);
  assert.ok(sampleHydro(b,0,'spring').bridge!==null);
});
test('main is deeper; north shoal opens to rice at high tide, dries at low spring tide',()=>{
  assert.ok(sampleHydro(m,102,'spring','rice').safe);
  assert.ok(sampleHydro(n,42,'spring','rice').safe);
  assert.equal(sampleHydro(n,102,'spring','skiff').safe,false);
  assert.ok(sampleHydro(n,42,'spring').depth>sampleHydro(n,102,'spring').depth);
  assert.equal(sampleHydro(n,102,'spring').water,true);
});
test('bridge clearance is distinct from draft; high mast has a narrower window',()=>{
  const high=sampleHydro(b,43,'spring','sail');
  assert.ok(high.depth>SHIPS.sail.draft);assert.ok((high.bridge??99)<SHIPS.sail.mast);assert.equal(high.safe,false);
  assert.equal(sampleHydro(b,43,'spring','rice').safe,true);
  assert.equal(sampleHydro(b,9,'spring','sail').safe,true);
});
test('tide and local flow obey distinct phase, deterministic 120-minute repeat',()=>{
  const p={x:10,z:-30.54};
  assert.ok(Math.sign(sampleHydro(p,13,'spring').current.x)!==Math.sign(sampleHydro(p,73,'spring').current.x));
  assert.ok(Math.abs(sampleHydro(p,13,'spring').level-sampleHydro(p,73,'spring').level)<.06);
  assert.ok(Math.abs(sampleHydro({x:-48,z:-26},30,'spring').level-sampleHydro({x:48,z:-25},30,'spring').level)>.05);
  for(const scenario of ['neap','spring','storm'] as const){
    const h=sampleHydro(m,23,scenario),repeat=sampleHydro(m,143,scenario);
    assert.ok(Math.abs(h.level-repeat.level)<1e-10);assert.ok(Math.abs(h.current.x-repeat.current.x)<1e-10);
  }
});
test('boat starts at true harbor, steers with finite inertia and remains deterministic',()=>{
  const start=initialBoat();assert.deepEqual(start.position,START);
  const input={target:{x:-54,z:8},throttle:1};
  const first=stepBoat(start,input,'skiff',0,'neap',.1);
  assert.deepEqual(first,stepBoat(start,input,'skiff',0,'neap',.1));
  assert.ok(first.position.x>START.x);assert.ok(Math.hypot(first.velocity.x,first.velocity.z)<SHIPS.skiff.speed);
  assert.deepEqual(start.position,START);
  assert.equal(stepBoat(first,input,'skiff',0,'neap',0),first);
});
test('all hulls navigate deep main route',()=>{
  const path:Point[]=[{x:-55,z:8},{x:0,z:17},{x:55,z:8},DEST];
  for(const ship of ['skiff','rice','sail'] as const){
    let boat=initialBoat(),i=0;
    for(let j=0;j<1800&&i<path.length;j++){
      boat=stepBoat(boat,{target:path[i],throttle:1},ship,j*.06,'spring',.06);
      assert.equal(boat.collided||boat.grounded,false,JSON.stringify({ship,i,boat}));
      if(Math.hypot(boat.position.x-path[i].x,boat.position.z-path[i].z)<2)i++;
    }
    assert.equal(i,path.length,ship);
  }
});
test('no tunnel through domain boundary; flood refloats grounded boat',()=>{
  const edge:BoatState={...initialBoat(),position:{x:99.99,z:0},velocity:{x:6,z:0}};
  const stopped=stepBoat(edge,{target:{x:110,z:0},throttle:1},'skiff',43,'spring',.3);
  assert.ok(stopped.collided);assert.ok(stopped.position.x<=100);
  const stuck={...initialBoat(),position:n,grounded:true};
  assert.equal(stepBoat(stuck,{target:null,throttle:0},'skiff',102,'spring',.1).grounded,true);
  assert.equal(stepBoat(stuck,{target:null,throttle:0},'skiff',42,'spring',.1).grounded,false);
});

test('whole north shortcut has case-dependent sailing windows',()=>{
  function attempt(ship:ShipKind,depart:number,scenario:Scenario){
    const path=[...WORLD.north,DEST];let boat=initialBoat(),i=0;
    for(let j=0;j<2300&&i<path.length;j++){
      boat=stepBoat(boat,{target:path[i],throttle:1},ship,depart+j*.06,scenario,.06);
      if(boat.grounded||boat.collided)return false;
      if(Math.hypot(boat.position.x-path[i].x,boat.position.z-path[i].z)<4)i++;
    }
    return i===path.length;
  }
  assert.equal(attempt('skiff',15,'spring'),true);
  assert.equal(attempt('rice',21,'spring'),true);
  assert.equal(attempt('rice',82,'spring'),false);
  assert.equal(attempt('sail',2,'neap'),true);
  assert.equal(attempt('sail',21,'neap'),false);
});

