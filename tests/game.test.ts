import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame,reduceGame,tickGame } from '../src/game.ts'
import type {GameState,Point} from '../src/contracts.ts'
const path:Point[]=[{x:-55,z:8},{x:0,z:17},{x:55,z:8}];
function mark(s:GameState,points=path){for(const point of points)s=reduceGame(s,{type:'mark',point});return s}
function run(s:GameState,seconds=110){for(let i=0;i<seconds*20&&s.npc?.active;i++)s=tickGame(s,null,.05);return s}
test('measurement creates persistent observation; land mark rejected; charts editable',()=>{
 let s=createGame();s=reduceGame(s,{type:'measure',method:'gauge'});assert.equal(s.readings.length,1);s=reduceGame(s,{type:'measure',method:'float'});assert.equal(s.readings.length,2);
 s=reduceGame(s,{type:'mark',point:{x:0,z:55}});assert.equal(s.chart.waypoints.length,0);
 s=mark(s);assert.equal(s.chart.waypoints.length,3);s=reduceGame(s,{type:'undoMark'});assert.equal(s.chart.waypoints.length,2);
 s=reduceGame(s,{type:'clearChart'});assert.equal(s.chart.waypoints.length,0);assert.equal(s.readings.length,2);
})
test('well plotted main route dispatch completes mission and awards once',()=>{
 let s=createGame();s=reduceGame(s,{type:'measure',method:'float'});s=reduceGame(s,{type:'measure',method:'pole'});s=mark(s);s=reduceGame(s,{type:'dispatch'});assert.ok(s.npc?.active);
 s=run(s);assert.equal(s.npc?.arrived,true,s.notice);assert.equal(s.coins,30);assert.equal(s.missionIndex,1);assert.ok(s.chart.validated);
 s=reduceGame(s,{type:'dispatch'});s=run(s);assert.equal(s.coins,30);assert.equal(s.missionIndex,1);
})
test('bad route actually fails rather than automatic rerouting',()=>{
 let s=reduceGame(createGame(),{type:'scenario',scenario:'spring'});s=reduceGame(s,{type:'depart',time:70});s=mark(s,[{x:-48,z:-26},{x:0,z:-32},{x:48,z:-25}]);s=reduceGame(s,{type:'ship',ship:'rice'});s=reduceGame(s,{type:'dispatch'});s=run(s);
 assert.equal(s.npc?.arrived,false,s.notice);assert.equal(s.chart.validated,false);assert.equal(s.coins,0);
})
test('time pause and speed are independent of navigation step',()=>{
 let s=createGame(); s=reduceGame(s,{type:'speed',speed:4}); const next=tickGame(s,null,.1); assert.equal(next.time,.4);
 s=reduceGame(s,{type:'pause'}); assert.equal(tickGame(s,null,.1),s);
})

test('mission cannot be completed without observations',()=>{
 let s=mark(createGame());s=reduceGame(s,{type:'dispatch'});s=run(s);
 assert.equal(s.npc?.arrived,true,s.notice);assert.equal(s.chart.validated,true);assert.equal(s.coins,0);assert.ok(s.notice.includes('测量'));
})
test('north arm is a real criterion for rice commission',()=>{
 let s=createGame();s=reduceGame(s,{type:'measure',method:'float'});s=reduceGame(s,{type:'measure',method:'pole'});s=mark(s);s=reduceGame(s,{type:'dispatch'});s=run(s);assert.equal(s.missionIndex,1);
 s=reduceGame(s,{type:'ship',ship:'rice'});s=reduceGame(s,{type:'dispatch'});s=run(s);
 assert.equal(s.npc?.arrived,true);assert.equal(s.coins,30);assert.match(s.notice,/北汊/);
})
test('all four missions can be cleared via legitimate navigation, measurements and chart',()=>{
 let s=createGame();
 const act=(a:Parameters<typeof reduceGame>[1])=>{s=reduceGame(s,a)};
 const setPath=(points:Point[],depart:number)=>{act({type:'clearChart'});for(const point of points)act({type:'mark',point});act({type:'depart',time:depart})};
 const nav=(points:Point[])=>{for(const point of points){for(let i=0;i<3600&&Math.hypot(s.boat.position.x-point.x,s.boat.position.z-point.z)>1.5;i++)s=tickGame(s,point,.05);assert.ok(Math.hypot(s.boat.position.x-point.x,s.boat.position.z-point.z)<=1.5,s.notice)}};
 const send=()=>{act({type:'dispatch'});s=run(s,300);assert.ok(s.npc?.arrived,s.notice);assert.ok(s.chart.validated,s.notice);assert.equal(s.npc?.contact??0,0);assert.equal(s.npc?.groundTime??0,0)};
 const north=[{x:-70,z:4},{x:-48,z:-26},{x:0,z:-32},{x:48,z:-25},{x:70,z:4}];
 act({type:'measure',method:'float'});act({type:'measure',method:'pole'});setPath(path,0);send();assert.equal(s.coins,30);
 act({type:'resetBoat'});act({type:'scenario',scenario:'spring'});nav(north.slice(0,3));act({type:'measure',method:'pole'});act({type:'measure',method:'gauge'});act({type:'ship',ship:'rice'});setPath(north,21);send();assert.equal(s.coins,90);
 act({type:'ship',ship:'sail'});act({type:'depart',time:0});send();assert.equal(s.coins,180);
 act({type:'ship',ship:'rice'});act({type:'scenario',scenario:'storm'});act({type:'measure',method:'float'});act({type:'measure',method:'pole'});setPath(path,0);send();assert.equal(s.coins,300);assert.equal(s.missionIndex,4);assert.equal(s.voyages?.length,4);
})
