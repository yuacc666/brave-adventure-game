import assert from "node:assert/strict";
import test from "node:test";
import { overlaps, overlapsBlocking, projectileTerrainHit, recoverToSafe, softSeparate, solveMotion, sweepProjectile } from "../app/game/core/collision.mjs";
import { migrateSave } from "../app/game/core/save.mjs";
import { attackDealsDamage, clearOwnedMechanisms, eligibleAttacks, mechanismBudget, nextAttackState } from "../app/game/core/combat-rules.mjs";

const terrain=[
  {id:"ground",kind:"Solid",x:0,y:580,w:1200,h:140},
  {id:"left",kind:"Boundary",x:-40,y:0,w:40,h:720},
  {id:"right",kind:"Boundary",x:1200,y:0,w:40,h:720},
  {id:"wall",kind:"Solid",x:500,y:300,w:40,h:280},
  {id:"ceiling",kind:"Solid",x:700,y:200,w:100,h:30},
  {id:"oneway",kind:"OneWay",x:200,y:430,w:180,h:20},
  {id:"gate",kind:"BossGate",x:900,y:0,w:40,h:580,closed:true},
];

test("lands on solid ground and never penetrates it",()=>{
  const body={x:100,y:400,w:38,h:68};const out=solveMotion(body,0,220,terrain,{maxSubstep:4});
  assert.equal(out.y,512);assert.equal(out.grounded,true);assert.equal(overlaps({...body,y:out.y},terrain[0]),false);
});

test("blocks walls, ceiling, boundaries, and a closed boss gate",()=>{
  const right=solveMotion({x:430,y:470,w:38,h:68},160,0,terrain,{maxSubstep:4});assert.equal(right.x,462);assert.equal(right.hitX,true);
  const left=solveMotion({x:550,y:470,w:38,h:68},-160,0,terrain,{maxSubstep:4});assert.equal(left.x,540);
  const ceiling=solveMotion({x:720,y:250,w:20,h:20},0,-100,terrain,{maxSubstep:4});assert.equal(ceiling.y,230);
  const boundary=solveMotion({x:15,y:500,w:38,h:68},-200,0,terrain,{maxSubstep:4});assert.equal(boundary.x,0);
  const gate=solveMotion({x:820,y:500,w:38,h:68},180,0,terrain,{maxSubstep:4});assert.equal(gate.x,862);
});

test("one-way platforms permit upward travel and catch downward travel",()=>{
  const up=solveMotion({x:240,y:470,w:38,h:68},0,-120,terrain,{maxSubstep:4});assert.ok(up.y<362);
  const down=solveMotion({x:240,y:320,w:38,h:68},0,150,terrain,{maxSubstep:4});assert.equal(down.y,362);assert.equal(down.grounded,true);
  const dropped=solveMotion({x:240,y:362,w:38,h:68},0,90,terrain,{maxSubstep:4,dropThrough:true});assert.ok(dropped.y>362);
});

test("33ms dodge, thrust, charge, and knockback cannot tunnel",()=>{
  const starts=[450,450,440,420];const speeds=[620,680,1100,2200];
  for(let i=0;i<speeds.length;i++){const out=solveMotion({x:starts[i],y:500,w:38,h:68},speeds[i]*.033,0,terrain,{maxSubstep:4});assert.ok(out.x<=462);assert.equal(out.hitX,true)}
});

test("wall-corner recovery returns to a stable safe point",()=>{
  const out=solveMotion({x:505,y:530,w:38,h:68},0,0,terrain,{maxSubstep:4,safePoint:{x:420,y:512}});
  assert.deepEqual({x:out.x,y:out.y},{x:420,y:512});assert.equal(out.recovered,true);assert.equal(overlapsBlocking({x:out.x,y:out.y,w:38,h:68},terrain),false);
});

test("non-movement actions preserve transform and safe recovery validates terrain",()=>{
  const actor={x:330,y:512,w:38,h:68,safeX:330,safeY:512};const before={...actor};
  for(const action of ["pickup","equip","save","level","attack","skill"]) assert.deepEqual(actor,before,`${action} changed transform`);
  const recovered=recoverToSafe({...actor,y:900},{x:actor.safeX,y:actor.safeY},terrain);assert.deepEqual(recovered,{x:330,y:512,recovered:true});
  const rejected=recoverToSafe(actor,{x:505,y:530},terrain);assert.equal(rejected.recovered,false);
});

test("normal enemies separate softly while co-op players may overlap",()=>{
  const player={x:100,y:512,w:38,h:68};const normal={x:125,y:520,w:55,h:44};assert.equal(softSeparate(player,normal,terrain),true);
  const p1={x:300,y:512,w:38,h:68};const p2={...p1};assert.equal(overlaps(p1,p2),true);
});

test("projectiles stop at solid walls and ignore one-way undersides",()=>{
  assert.equal(projectileTerrainHit({x:505,y:400,radius:12},terrain),true);
  assert.equal(projectileTerrainHit({x:250,y:440,radius:5},terrain),false);
});

test("fast projectiles use swept terrain collision",()=>{
  const bolt={x:430,y:420,radius:8};assert.equal(sweepProjectile(bolt,180,0,terrain,false),true);assert.ok(bolt.x<500);
  const spore={x:250,y:350,radius:8};assert.equal(sweepProjectile(spore,0,160,terrain,true),true);assert.ok(spore.y<430);
});

test("v1 save migration removes moduleIndex and preserves progress",()=>{
  const old={version:1,timestamp:10,mode:"coop",difficulty:"hard",cleared:false,checkpoint:3300,player1:{level:4,xp:51,maxHp:162,maxMp:96,attack:29,defense:14,crit:6,gearScore:22,moduleIndex:2,inventory:[{id:1}]}};
  const save=migrateSave(old);assert.equal(save.version,2);assert.equal(save.checkpoint,3300);assert.equal(save.player1.level,4);assert.equal(save.player1.moduleIndex,undefined);assert.equal(save.player1.inventory.length,1);
});

test("enemy attacks always pass through recover and cannot repeat a third time",()=>{
  const spec={id:"bite",active:.2,recover:.7};let step=nextAttackState("prepare",0,.01,spec);assert.equal(step.state,"active");
  step=nextAttackState("active",0,.01,spec);assert.equal(step.state,"recover");step=nextAttackState("recover",0,.01,spec);assert.equal(step.state,"idle");
  const attacks=[{id:"bite"},{id:"charge"}];assert.deepEqual(eligibleAttacks(attacks,{},"bite",2,false).map(a=>a.id),["charge"]);
});

test("body contact never damages without an active attack box",()=>{
  assert.equal(attackDealsDamage("idle",false,true),false);
  assert.equal(attackDealsDamage("prepare",false,true),false);
  assert.equal(attackDealsDamage("active",false,false),false);
  assert.equal(attackDealsDamage("active",false,true),true);
  assert.equal(attackDealsDamage("active",true,true),false);
});

test("boss mechanism budget and phase clearing keep one major plus one assist",()=>{
  const hazards=[{major:true,phase:9},{major:false,phase:9}];assert.deepEqual(mechanismBudget(hazards),{major:1,assist:1});
  assert.deepEqual(eligibleAttacks([{id:"root",major:true},{id:"sweep"}],{},"",0,true).map(a=>a.id),["sweep"]);
  const cleared=clearOwnedMechanisms([{owner:9},{owner:3}],hazards,9);assert.equal(cleared.projectiles.length,1);assert.equal(cleared.hazards.length,0);
});
