"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SettingsModal, { type GameSettings as Settings } from "../components/SettingsModal";
import { legalGroundPoint, overlaps, overlapsBlocking, recoverToSafe, softSeparate, solveMotion, sweepProjectile } from "./core/collision.mjs";
import { ATTACK_COLORS, BASIC_SWORD, BOSS_PHASES, ENEMY_ATTACKS, ENEMY_STATS, FIXED_STEP, MAX_CATCH_UP_STEPS, PLAYER_MAX_HP, PLAYER_MAX_MP, PLAYER_SKILLS, difficultyScale, type EnemyAttackSpec, type EnemyKind } from "./core/specs";
import { attackDealsDamage, clearOwnedMechanisms, eligibleAttacks } from "./core/combat-rules.mjs";

export type GameMode = "single" | "coop";
export type Difficulty = "easy" | "normal" | "hard";
type Rect = {x:number;y:number;w:number;h:number};
type Collider = Rect & {id:string;kind:"Solid"|"OneWay"|"Boundary"|"BossGate"|"Trigger";closed?:boolean};
type GearItem = { id:number; quality:number; name:string; attack:number; defense:number };
type PlayerSave = { level:number; xp:number; maxHp:number; maxMp:number; attack:number; defense:number; crit:number; gearScore:number; inventory?:GearItem[] };
export type SaveData = { version:2; timestamp:number; mode:GameMode; difficulty:Difficulty; cleared:boolean; checkpoint:number; player1:PlayerSave; player2?:PlayerSave };
type ActionKind = "none"|"basic"|"running"|"skill1"|"skill2"|"skill3"|"skill4";
type Player = PlayerSave & Rect & {
  id:number; vx:number; vy:number; hp:number; mp:number; facing:number; grounded:boolean; jumps:number; invincible:number; hurtTimer:number;
  shield:number; hpPotions:number; mpPotions:number; name:string; color:string; skillTimers:number[]; dodgeTimer:number; dodgeTime:number;
  sprinting:boolean; sprintRelease:number; lastTap:{left:number;right:number}; action:ActionKind; actionTimer:number; actionDuration:number;
  activeFired:number; cancelUsed:boolean; cancelLock:number; combo:number; comboTimer:number; buffered:boolean; bufferTimer:number; dashTravel:number;
  safeX:number; safeY:number; safeTimer:number; airDodgeUsed:boolean; backpack:GearItem[]; trace:{x:number;y:number}[];
};
type EnemyState = "idle"|"chase"|"prepare"|"active"|"recover"|"stagger"|"phase"|"dead";
type Enemy = Rect & {
  id:number; kind:EnemyKind; vx:number; vy:number; hp:number; maxHp:number; speed:number; facing:number; dead:boolean; elite:boolean;
  phase:number; state:EnemyState; stateTimer:number; currentAttack:EnemyAttackSpec|null; cooldowns:Record<string,number>; repeatId:string; repeatCount:number;
  lockedFacing:number; fired:boolean; hitTargets:Set<number>; guard:number; guardMax:number; localGuard:number; staggerGrace:number;
  brokenTimer:number; flippedTimer:number; majorLock:number; safeX:number; safeY:number; trace:{x:number;y:number}[];
};
type Projectile = { id:number; kind:"sword"|"spore"|"pulse"; x:number;y:number;vx:number;vy:number;radius:number;damage:number;friendly:boolean;color:string;life:number;owner:number;explode:boolean };
type Hazard = { id:number;kind:"gel"|"powder"|"wave"|"vine"|"root";x:number;y:number;w:number;h:number;life:number;tick:number;damage:number;slow:number;major:boolean;phase:number };
type Effect = {x:number;y:number;life:number;maxLife:number;kind:"slash"|"hit"|"burst"|"guard"|"weak";color:string;size:number};
type TextFx = {x:number;y:number;text:string;color:string;life:number};
type Loot = {id:number;x:number;y:number;kind:"xp"|"hp"|"mp"|"gear";value:number;life:number};
type GameState = {players:Player[];enemies:Enemy[];projectiles:Projectile[];hazards:Hazard[];effects:Effect[];texts:TextFx[];loot:Loot[];time:number;camera:number;checkpoint:number;bossSpawned:boolean;bossDead:boolean;gateClosed:boolean;banner:string;shake:number;scale:(typeof difficultyScale)[Difficulty]};
type HudState = {players:Player[];boss:{hp:number;maxHp:number;phase:number;guard:number;guardMax:number;state:EnemyState}|null;progress:number;banner:string;debug:boolean};

const WIDTH=1280, HEIGHT=720, WORLD_W=6600, GROUND_Y=580, ARENA_START=5200;
const XP_NEED=(level:number)=>80+20*(level-1);
const DEBUG_COLLISION=process.env.NODE_ENV!=="production";
const baseColliders:Collider[]=[
  {id:"ground",kind:"Solid",x:0,y:GROUND_Y,w:WORLD_W,h:180},
  {id:"left",kind:"Boundary",x:-40,y:0,w:40,h:720},{id:"right",kind:"Boundary",x:WORLD_W,y:0,w:40,h:720},
  {id:"wall-a",kind:"Solid",x:1120,y:500,w:55,h:80},{id:"wall-b",kind:"Solid",x:3180,y:510,w:65,h:70},
  {id:"p1",kind:"OneWay",x:640,y:450,w:230,h:22},{id:"p2",kind:"OneWay",x:1360,y:420,w:260,h:22},
  {id:"p3",kind:"OneWay",x:1840,y:475,w:190,h:22},{id:"p4",kind:"OneWay",x:2400,y:410,w:260,h:22},
  {id:"p5",kind:"OneWay",x:2850,y:460,w:220,h:22},{id:"p6",kind:"OneWay",x:3440,y:430,w:230,h:22},
  {id:"p7",kind:"OneWay",x:3820,y:360,w:210,h:22},{id:"p8",kind:"OneWay",x:4470,y:460,w:220,h:22},
  {id:"arena-left-buffer",kind:"Trigger",x:ARENA_START,y:0,w:150,h:580},{id:"arena-right-buffer",kind:"Trigger",x:6400,y:0,w:150,h:580},
];
const spawnPlan:{kind:EnemyKind;x:number;y?:number}[]=[
  {kind:"slime",x:650},{kind:"slime",x:940},{kind:"wolf",x:1380},{kind:"spore",x:1580,y:376},{kind:"slime",x:1900},
  {kind:"beetle",x:2320},{kind:"wolf",x:2700},{kind:"spore",x:2940,y:416},{kind:"elite",x:3500},{kind:"slime",x:4020},
  {kind:"wolf",x:4440},{kind:"spore",x:4680,y:416},
];
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
const uid=()=>Math.random()+performance.now();

function makePlayer(id:number,saved?:PlayerSave):Player{
  const base=saved??{level:1,xp:0,maxHp:PLAYER_MAX_HP,maxMp:PLAYER_MAX_MP,attack:18,defense:8,crit:5,gearScore:0,inventory:[]};
  const x=150+id*60;
  return {...base,id,x,y:480,w:38,h:68,vx:0,vy:0,hp:base.maxHp,mp:base.maxMp,facing:1,grounded:false,jumps:0,invincible:0,hurtTimer:0,
    shield:0,hpPotions:2,mpPotions:2,name:id===0?"晨星勇者":"苍蓝勇者",color:id===0?"#f4bd58":"#65c9ee",skillTimers:[0,0,0,0],dodgeTimer:0,dodgeTime:0,
    sprinting:false,sprintRelease:0,lastTap:{left:-9,right:-9},action:"none",actionTimer:0,actionDuration:0,activeFired:0,cancelUsed:false,cancelLock:0,
    combo:0,comboTimer:0,buffered:false,bufferTimer:0,dashTravel:0,safeX:x,safeY:480,safeTimer:0,airDodgeUsed:false,backpack:base.inventory??[],trace:[]};
}

function makeEnemy(kind:EnemyKind,x:number,y=GROUND_Y,scale=1,coop=false):Enemy{
  const spec=ENEMY_STATS[kind]; const bossScale=kind==="boss"&&coop?1.65:1; const guardScale=kind==="boss"&&coop?1.5:1;
  const hp=spec.hp*scale*bossScale;
  return {id:uid(),kind,x,y:y-spec.h,w:spec.w,h:spec.h,vx:0,vy:0,hp,maxHp:hp,speed:spec.speed,facing:-1,dead:false,elite:kind==="elite"||kind==="boss",
    phase:1,state:"idle",stateTimer:.4,currentAttack:null,cooldowns:{},repeatId:"",repeatCount:0,lockedFacing:-1,fired:false,hitTargets:new Set(),
    guard:kind==="boss"?0:(spec.guard??0)*guardScale,guardMax:(spec.guard??0)*guardScale,localGuard:0,staggerGrace:0,brokenTimer:0,flippedTimer:0,majorLock:0,
    safeX:x,safeY:y-spec.h,trace:[]};
}

function actionDuration(action:ActionKind){
  if(action==="running")return .42;
  if(action==="skill1")return .58;if(action==="skill2")return .9;if(action==="skill3")return .62;if(action==="skill4")return 1.12;
  return 0;
}

export default function GameCanvas({mode,difficulty,initialSave,settings,onSettings,onSave,onExit,settingsOpen,closeSettings,updateSettings}:{
  mode:GameMode;difficulty:Difficulty;initialSave:SaveData|null;settings:Settings;onSettings:()=>void;onSave:(save:SaveData)=>void;onExit:()=>void;
  settingsOpen:boolean;closeSettings:()=>void;updateSettings:(value:Settings)=>void;
}){
  const canvasRef=useRef<HTMLCanvasElement>(null);const settingsRef=useRef(settings);const onSaveRef=useRef(onSave);const initialSaveRef=useRef(initialSave);
  const keysRef=useRef(new Set<string>());const pressedRef=useRef(new Set<string>());const touchRef=useRef(new Set<string>());
  const [hud,setHud]=useState<HudState|null>(null);const [intro,setIntro]=useState(true);const [gameOver,setGameOver]=useState(false);const [victory,setVictory]=useState(false);
  const [help,setHelp]=useState(true);const [runId,setRunId]=useState(0);const checkpointRef=useRef(initialSave?.checkpoint??120);
  const flagsRef=useRef({paused:settingsOpen,intro,gameOver,victory});
  useEffect(()=>{settingsRef.current=settings},[settings]);useEffect(()=>{onSaveRef.current=onSave},[onSave]);
  useEffect(()=>{flagsRef.current={paused:settingsOpen,intro,gameOver,victory}},[settingsOpen,intro,gameOver,victory]);

  const tone=useCallback((frequency:number,duration=.08,type:OscillatorType="square")=>{
    if(!settingsRef.current.soundVolume)return;
    try{const Ctx=window.AudioContext;const ctx=new Ctx();const osc=ctx.createOscillator();const gain=ctx.createGain();osc.type=type;osc.frequency.value=frequency;
      gain.gain.value=settingsRef.current.soundVolume/100*.035;osc.connect(gain);gain.connect(ctx.destination);osc.start();gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+duration);osc.stop(ctx.currentTime+duration);}catch{/* optional */}
  },[]);

  const saveProgress=useCallback((state:GameState,cleared=false)=>{
    const pack=(p:Player):PlayerSave=>({level:p.level,xp:p.xp,maxHp:p.maxHp,maxMp:p.maxMp,attack:p.attack,defense:p.defense,crit:p.crit,gearScore:p.gearScore,inventory:p.backpack});
    const next:SaveData={version:2,timestamp:Date.now(),mode,difficulty,cleared:cleared||Boolean(initialSaveRef.current?.cleared),checkpoint:state.checkpoint,player1:pack(state.players[0]),player2:state.players[1]?pack(state.players[1]):undefined};
    initialSaveRef.current=next;onSaveRef.current(next);
  },[mode,difficulty]);

  const createState=useCallback(():GameState=>{
    const scale=difficultyScale[difficulty];const cp=checkpointRef.current;const players=[makePlayer(0,initialSaveRef.current?.player1)];if(mode==="coop")players.push(makePlayer(1,initialSaveRef.current?.player2));
    if(cp>120)players.forEach((p,i)=>{p.x=cp+i*60;p.y=480;p.safeX=p.x;p.safeY=p.y});
    const enemies=spawnPlan.filter(s=>s.x>=cp-180).map(s=>makeEnemy(s.kind,s.x,s.y,scale.hp,false));
    return {players,enemies,projectiles:[],hazards:[],effects:[],texts:[],loot:[],time:0,camera:0,checkpoint:cp,bossSpawned:false,bossDead:false,gateClosed:false,banner:cp>120?"古树圣坛 · 重新集结":"晨曦低语森林",shake:0,scale};
  },[difficulty,mode]);

  useEffect(()=>{
    const down=(e:KeyboardEvent)=>{if(!keysRef.current.has(e.code))pressedRef.current.add(e.code);keysRef.current.add(e.code);if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code))e.preventDefault();if(e.code==="Escape"&&!intro&&!gameOver&&!victory&&!settingsOpen)onSettings()};
    const up=(e:KeyboardEvent)=>keysRef.current.delete(e.code);window.addEventListener("keydown",down);window.addEventListener("keyup",up);return()=>{window.removeEventListener("keydown",down);window.removeEventListener("keyup",up)};
  },[gameOver,intro,onSettings,settingsOpen,victory]);

  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;const stage=new Image();stage.src="/art/forest-stage.png";const hero=new Image();hero.src="/art/hero-sprites.png";
    const state:GameState=createState();let stopped=false,raf=0,last=performance.now(),acc=0,hudClock=0;
    const colliders=()=>[...baseColliders,{id:"boss-gate",kind:"BossGate" as const,x:5110,y:0,w:42,h:GROUND_Y,closed:state.gateClosed}];
    const hardBodies=(exceptId:number)=>state.enemies.filter(e=>!e.dead&&e.elite&&e.id!==exceptId).map(e=>({id:`enemy-${e.id}`,kind:"Solid" as const,x:e.x,y:e.y,w:e.w,h:e.h}));

    const addText=(x:number,y:number,text:string,color:string="#ffffff")=>state.texts.push({x,y,text,color,life:.9});
    const addEffect=(x:number,y:number,kind:Effect["kind"],color:string,size:number,life=.3)=>state.effects.push({x,y,kind,color,size,life,maxLife:life});
    const movePlayer=(p:Player,dx:number,dy:number)=>{
      const terrain=colliders().concat(hardBodies(-1));const solved=solveMotion(p,dx,dy,terrain,{maxSubstep:4,safePoint:{x:p.safeX,y:p.safeY}});p.x=solved.x;p.y=solved.y;p.trace=solved.trace.slice(-24);
      if(solved.hitX){p.vx=0;p.sprinting=false;p.dodgeTime=0}if(solved.hitY){if(dy>0){p.grounded=true;p.jumps=0;p.airDodgeUsed=false}p.vy=0}else p.grounded=false;
      return solved;
    };
    const moveEnemy=(e:Enemy,dx:number,dy:number)=>{
      const dynamic=e.elite?state.players.filter(p=>p.hp>0).map(p=>({id:`player-${p.id}`,kind:"Solid" as const,x:p.x,y:p.y,w:p.w,h:p.h})):[];
      const solved=solveMotion(e,dx,dy,colliders().concat(dynamic),{maxSubstep:4,safePoint:{x:e.safeX,y:e.safeY}});e.x=solved.x;e.y=solved.y;e.trace=solved.trace.slice(-24);if(solved.hitY)e.vy=0;return solved;
    };

    const hurtPlayer=(p:Player,ratio:number,sourceX:number,knock=90)=>{
      if(p.invincible>0||p.hp<=0)return;let amount=p.maxHp*ratio*state.scale.damage*(100/(100+p.defense*3));if(p.shield>0){const blocked=Math.min(p.shield,amount);p.shield-=blocked;amount-=blocked}
      p.hp-=Math.max(1,amount);p.hurtTimer=.32;p.invincible=.65;p.action="none";p.sprinting=false;p.vx=p.x<sourceX?-knock:knock;p.vy=-175;addEffect(p.x+p.w/2,p.y+30,"hit","#ff6b58",38);addText(p.x,p.y,`-${Math.ceil(amount)}`,"#ff8a70");state.shake=6;tone(105,.15,"sawtooth");
    };

    const defeatEnemy=(e:Enemy)=>{
      e.dead=true;e.state="dead";e.hp=0;const cleared=clearOwnedMechanisms(state.projectiles,state.hazards,e.id);state.hazards=cleared.hazards;state.projectiles=cleared.projectiles;
      const xp=e.kind==="boss"?270:e.kind==="elite"?60:e.kind==="wolf"?14:10;state.loot.push({id:uid(),x:e.x+e.w/2,y:e.y+e.h-16,kind:"xp",value:xp,life:30});
      if(e.elite)state.loot.push({id:uid(),x:e.x+e.w/2+25,y:e.y+e.h-16,kind:"gear",value:e.kind==="boss"?3:2,life:600});
      if(e.kind==="boss"){state.bossDead=true;setVictory(true);saveProgress(state,true)}tone(e.kind==="boss"?70:150,.25,"sawtooth");
    };

    const damageEnemy=(e:Enemy,amount:number,stagger:number,hitX:number,knock=55)=>{
      if(e.dead||e.state==="phase")return;const fromFront=(hitX<e.x+e.w/2?1:-1)===-e.facing;let actual=amount;
      if(e.kind==="beetle"&&e.flippedTimer<=0&&fromFront){actual*=.35;addEffect(e.x+e.w/2,e.y+25,"guard",ATTACK_COLORS.defense,48)}
      if(e.kind==="elite"&&e.brokenTimer<=0&&fromFront){actual*=.28;e.guard=Math.max(0,e.guard-stagger*1.45);addEffect(e.x+e.w/2,e.y+35,"guard",ATTACK_COLORS.defense,58);if(e.guard<=0){e.brokenTimer=2.2;e.state="stagger";e.stateTimer=2.2;addText(e.x,e.y,"破防！","#c8ff7b")}}
      else if(e.kind==="boss"){
        const gain=e.staggerGrace>0?stagger*.5:stagger;e.guard=Math.min(e.guardMax,e.guard+gain);e.localGuard+=stagger;
        const local=e.currentAttack?.id==="corePulse"?30:e.currentAttack?.id==="antlerSpore"?35:999;
        if(e.state==="prepare"&&e.localGuard>=local){e.state="recover";e.stateTimer=.7;e.currentAttack=null;e.localGuard=0;addText(e.x,e.y,"蓄力中断","#c8ff7b")}
        if(e.guard>=e.guardMax){e.guard=0;e.state="stagger";e.stateTimer=BOSS_PHASES.staggerSeconds;e.currentAttack=null;e.staggerGrace=BOSS_PHASES.staggerGrace;addText(e.x,e.y,"核心失衡！","#c8ff7b")}
        if(e.state==="stagger")actual*=BOSS_PHASES.weakMultiplier;
      }
      e.hp-=actual;if(!e.elite||e.state==="stagger")e.vx+=(hitX<e.x?-1:1)*knock;addEffect(e.x+e.w/2,e.y+e.h/2,"hit",e.state==="stagger"?ATTACK_COLORS.weakness:"#fff0c0",30);addText(e.x,e.y,`${Math.ceil(actual)}`,"#ffe16b");if(e.hp<=0)defeatEnemy(e);
    };

    const gainXp=(p:Player,value:number)=>{p.xp+=value;while(p.level<5&&p.xp>=XP_NEED(p.level)){p.xp-=XP_NEED(p.level);p.level++;p.maxHp+=14;p.maxMp+=6;p.attack+=2.5;p.defense+=1.4;p.hp=p.maxHp;p.mp=p.maxMp;addText(p.x,p.y-12,`升级 Lv.${p.level}`,"#ffe16b");saveProgress(state)}if(p.level>=5)p.xp=0};
    const enemyHitbox=(e:Enemy,a:EnemyAttackSpec):Rect=>{const actualRange=a.range*.88;return {x:e.lockedFacing>0?e.x+e.w-8:e.x-actualRange+8,y:e.y+6,w:actualRange,h:e.h-10}};
    const playerHitbox=(p:Player,range:number,height=p.h):Rect=>({x:p.facing>0?p.x+p.w-6:p.x-range+6,y:p.y+(p.h-height)/2,w:range,h:height});

    const doPlayerHit=(p:Player,power:number,stagger:number,range:number,knock:number,color:string)=>{
      const box=playerHitbox(p,range);addEffect(p.facing>0?p.x+p.w+range*.38:p.x-range*.38,p.y+p.h*.48,"slash",color,range*.82,.24);
      state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,e)){const crit=Math.random()*100<p.crit;damageEnemy(e,p.attack*power*(crit?1.6:1),stagger,p.x,knock)}});tone(270+p.combo*36,.08,"triangle");
    };
    const startAction=(p:Player,action:ActionKind)=>{
      if(action==="basic"){p.combo=p.comboTimer>0?p.combo%4+1:1;p.actionDuration=BASIC_SWORD.durations[p.combo-1];p.comboTimer=BASIC_SWORD.resetSeconds}
      else p.actionDuration=actionDuration(action);p.action=action;p.actionTimer=0;p.activeFired=0;p.cancelUsed=false;p.buffered=false;p.dashTravel=0;
    };
    const canCancelToDodge=(p:Player)=>p.action==="none"||(p.actionTimer/p.actionDuration<.38&&!p.cancelUsed&&p.cancelLock<=0);
    const canCancelToSkill=(p:Player)=>p.action==="none"||(p.actionTimer/p.actionDuration>.68&&!p.cancelUsed&&p.cancelLock<=0);
    const activateSkill=(p:Player,index:number)=>{
      const skill=PLAYER_SKILLS[index];if(p.skillTimers[index]>0||p.mp<skill.mp||!canCancelToSkill(p))return;if(p.action!=="none")p.cancelUsed=true;p.mp-=skill.mp;p.skillTimers[index]=skill.cooldown;p.cancelLock=.25;startAction(p,`skill${index+1}` as ActionKind);
    };

    const updatePlayer=(p:Player,dt:number)=>{
      const second=p.id===1;const left=second?"ArrowLeft":"KeyA",right=second?"ArrowRight":"KeyD",jump=second?"ArrowUp":settingsRef.current.controls==="classic"?"KeyK":"KeyW";
      const attackKey=second?"Numpad1":"KeyJ",dodgeKey=second?"Numpad2":settingsRef.current.controls==="classic"?"ShiftLeft":"KeyK";
      const held=(code:string)=>keysRef.current.has(code)||(p.id===0&&touchRef.current.has(code));const pressed=(code:string)=>pressedRef.current.has(code)||(p.id===0&&touchRef.current.has(`tap:${code}`));
      p.invincible=Math.max(0,p.invincible-dt);p.hurtTimer=Math.max(0,p.hurtTimer-dt);p.dodgeTimer=Math.max(0,p.dodgeTimer-dt);p.cancelLock=Math.max(0,p.cancelLock-dt);p.comboTimer=Math.max(0,p.comboTimer-dt);p.bufferTimer=Math.max(0,p.bufferTimer-dt);p.skillTimers=p.skillTimers.map(v=>Math.max(0,v-dt));
      if(p.comboTimer<=0&&p.action==="none")p.combo=0;
      let axis=(held(right)?1:0)-(held(left)?1:0);if(p.hurtTimer>0)axis=0;
      if(pressed(left)||pressed(right)){const dir=pressed(right)?1:-1;const key=dir>0?"right":"left";if(state.time-p.lastTap[key]<=.24&&p.grounded){p.sprinting=true;p.facing=dir}p.lastTap[key]=state.time;if(p.sprinting&&p.facing!==dir)p.sprinting=false}
      if(axis){if(p.facing!==axis&&p.sprinting)p.sprinting=false;p.facing=axis;p.sprintRelease=0}else{p.sprintRelease+=dt;if(p.sprintRelease>.12)p.sprinting=false}
      if(pressed(jump)&&p.jumps<2&&p.hurtTimer<=0){p.vy=-455;p.grounded=false;p.jumps++;p.sprinting=false}
      if(pressed(dodgeKey)&&p.dodgeTimer<=0&&canCancelToDodge(p)){if(p.action!=="none")p.cancelUsed=true;p.action="none";p.cancelLock=.25;p.dodgeTimer=1.8;p.dodgeTime=.18;p.invincible=.36;p.sprinting=false;tone(520,.1,"sine")}
      if(pressed(attackKey)){if(p.sprinting&&p.grounded)startAction(p,"running");else if(p.action==="none")startAction(p,"basic");else if(p.action==="basic"&&p.actionTimer/p.actionDuration>=BASIC_SWORD.bufferOpen){p.buffered=true;p.bufferTimer=BASIC_SWORD.bufferMs/1000}}
      for(let i=0;i<4;i++)if(pressed(second?`Numpad${i+3}`:`Digit${i+1}`))activateSkill(p,i);
      if(p.action!=="none"){
        p.actionTimer+=dt;const ratio=p.actionTimer/p.actionDuration;
        if(p.action==="basic"&&!p.activeFired&&ratio>=BASIC_SWORD.activeAt[p.combo-1]){p.activeFired=1;doPlayerHit(p,BASIC_SWORD.powers[p.combo-1],6,BASIC_SWORD.range+(p.combo===4?18:0),p.combo===4?120:50,"#fff0a2")}
        if(p.action==="running"){const step=Math.min(430*dt,150-p.dashTravel);p.vx=p.facing*step/dt;p.dashTravel+=Math.abs(step);if(!p.activeFired&&ratio>.35){p.activeFired=1;doPlayerHit(p,1.15,10,108,70,"#ffd06b")}}
        if(p.action==="skill1"&&!p.activeFired&&ratio>.34){p.activeFired=1;p.vx=p.facing*410;doPlayerHit(p,1.75,20,132,145,"#ff9e45")}
        if(p.action==="skill2"&&p.activeFired<3&&ratio>.24+p.activeFired*.2){p.activeFired++;const box={x:p.x-60,y:p.y-22,w:p.w+120,h:p.h+44};addEffect(p.x+p.w/2,p.y+p.h/2,"burst","#ffad55",105,.25);state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,e))damageEnemy(e,p.attack*.62,8,p.x,50)})}
        if(p.action==="skill3"&&!p.activeFired&&ratio>.42){p.activeFired=1;state.projectiles.push({id:uid(),kind:"sword",x:p.x+p.w/2,y:p.y+30,vx:p.facing*680,vy:0,radius:18,damage:p.attack*1.45,friendly:true,color:"#6ee9ff",life:1.2,owner:p.id,explode:false})}
        if(p.action==="skill4"&&!p.activeFired&&ratio>.55){p.activeFired=1;const box={x:p.x-170,y:p.y-30,w:p.w+340,h:p.h+50};addEffect(p.x+p.w/2,GROUND_Y-5,"burst","#f4c84e",190,.55);state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,e))damageEnemy(e,p.attack*2.35,28,p.x,180)})}
        if(p.actionTimer>=p.actionDuration){const chain=p.action==="basic"&&p.buffered&&p.bufferTimer>0;p.action="none";p.actionTimer=0;if(chain)startAction(p,"basic")}
      }
      if(p.dodgeTime>0){p.dodgeTime-=dt;p.vx=p.facing*620}else if(p.hurtTimer<=0&&p.action!=="running"&&p.action!=="skill1")p.vx=axis*(p.sprinting?360:215);
      p.vy+=1150*dt;const solved=movePlayer(p,p.vx*dt,p.vy*dt);if((p.action==="running"||p.dodgeTime>0)&&solved.hitX){p.action="none";p.sprinting=false}
      if(p.grounded&&!overlapsBlocking(p,colliders(),{axis:"y",dy:1,previousBottom:p.y+p.h})){p.safeTimer+=dt;if(p.safeTimer>.18){p.safeX=p.x;p.safeY=p.y}}else p.safeTimer=0;
      state.enemies.filter(e=>!e.dead&&!e.elite).forEach(e=>softSeparate(p,e,colliders(),.42));
      state.loot.forEach(l=>{if(l.life>0&&Math.abs(p.x+p.w/2-l.x)<55&&Math.abs(p.y+p.h/2-l.y)<80&&(held(second?"ArrowDown":"KeyS")||held("KeyS")||touchRef.current.has("pickup"))){l.life=0;if(l.kind==="xp")gainXp(p,l.value);else if(l.kind==="hp")p.hp=Math.min(p.maxHp,p.hp+p.maxHp*.25);else if(l.kind==="mp")p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.3);else{const q=l.value;p.backpack.push({id:uid(),quality:q,name:`森纹装备 +${q}`,attack:q*2,defense:q});p.gearScore+=q*4}saveProgress(state)}});
      if(p.y>HEIGHT+120){const recovered=recoverToSafe(p,{x:p.safeX,y:p.safeY},colliders());p.x=recovered.x;p.y=recovered.y;p.vx=0;p.vy=0;p.hp-=p.maxHp*.1}
    };

    const chooseAttack=(e:Enemy,target:Player)=>{
      let list=eligibleAttacks(ENEMY_ATTACKS[e.kind],e.cooldowns,e.repeatId,e.repeatCount,e.kind==="boss"&&(e.majorLock>0||state.hazards.some(h=>h.major)));if(e.kind==="boss")list=list.filter(a=>e.phase>=2||!["vines","antlerSpore"].includes(a.id)).filter(a=>e.phase>=3||a.id!=="rootBurst");
      const distance=Math.abs(target.x-e.x);list=list.filter(a=>distance<=a.range*1.15||a.role==="ranged");if(!list.length)return null;
      return list[Math.floor(Math.random()*list.length)];
    };
    const beginEnemyAttack=(e:Enemy,a:EnemyAttackSpec)=>{e.currentAttack=a;e.state="prepare";e.stateTimer=a.prep;e.localGuard=0;e.fired=false;e.hitTargets.clear();e.repeatCount=e.repeatId===a.id?e.repeatCount+1:1;e.repeatId=a.id};
    const spawnHazard=(kind:Hazard["kind"],x:number,w:number,life:number,damage:number,slow:number,major:boolean,owner:number)=>{const legal=legalGroundPoint(x,w,18,colliders(),GROUND_Y);state.hazards.push({id:uid(),kind,x:legal.x,y:legal.y,w,h:18,life,tick:kind==="root"?.5:0,damage,slow,major,phase:owner})};
    const fireEnemyAttack=(e:Enemy,a:EnemyAttackSpec,target:Player)=>{
      if(a.id==="arcSpore"||a.id==="antlerSpore"){
        const count=a.id==="antlerSpore"?(e.phase===3?5:3):1;for(let i=0;i<count;i++){const tx=target.x+(i-(count-1)/2)*95;const t=.9+Math.abs(i-(count-1)/2)*.05;state.projectiles.push({id:uid(),kind:"spore",x:e.x+e.w/2,y:e.y+16,vx:(tx-e.x)/t,vy:-390,radius:14,damage:a.damageRatio,friendly:false,color:ATTACK_COLORS.ranged,life:1.3,owner:e.id,explode:true})}}
      else if(a.id==="corePulse")state.projectiles.push({id:uid(),kind:"pulse",x:e.x+e.w/2,y:e.y+e.h*.55,vx:e.lockedFacing*720,vy:0,radius:42,damage:a.damageRatio,friendly:false,color:"#d94eff",life:1.1,owner:e.id,explode:false});
      else if(a.id==="gel")spawnHazard("gel",target.x-40,110,3,a.damageRatio,.2,false,e.id);
      else if(a.id==="backPowder")spawnHazard("powder",e.x-45,150,2.2,a.damageRatio,.25,false,e.id);
      else if(a.id==="crownWave")spawnHazard("wave",e.x-120,320,1.15,a.damageRatio,0,true,e.id);
      else if(a.id==="vines"){const count=e.phase===3?3:2;for(let i=0;i<count;i++)spawnHazard("vine",clamp(target.x+(i-(count-1)/2)*210,5350,6270),90,2.8,a.damageRatio,.35,true,e.id);e.majorLock=3}
      else if(a.id==="rootBurst")spawnHazard("root",5350,900,1.55,a.damageRatio,0,true,e.id);
      else if(a.id==="slam")spawnHazard("wave",e.x-300,600,.65,.09,0,true,e.id);
    };
    const updateEnemy=(e:Enemy,dt:number)=>{
      if(e.dead)return;const wasBroken=e.brokenTimer>0;e.staggerGrace=Math.max(0,e.staggerGrace-dt);e.brokenTimer=Math.max(0,e.brokenTimer-dt);if(wasBroken&&e.brokenTimer===0&&e.kind==="elite")e.guard=e.guardMax;e.flippedTimer=Math.max(0,e.flippedTimer-dt);e.majorLock=Math.max(0,e.majorLock-dt);Object.keys(e.cooldowns).forEach(k=>e.cooldowns[k]=Math.max(0,e.cooldowns[k]-dt));
      const living=state.players.filter(p=>p.hp>0);if(!living.length)return;const target=living.reduce((a,b)=>Math.abs(a.x-e.x)<Math.abs(b.x-e.x)?a:b);e.facing=target.x<e.x?-1:1;
      if(e.kind==="boss"){
        const ratio=e.hp/e.maxHp;const desired=ratio<=BOSS_PHASES.third?3:ratio<=BOSS_PHASES.second?2:1;if(desired>e.phase){e.phase=desired;e.state="phase";e.stateTimer=desired===2?1.5:1.7;e.currentAttack=null;const cleared=clearOwnedMechanisms(state.projectiles,state.hazards,e.id);state.projectiles=cleared.projectiles;state.hazards=cleared.hazards;state.banner=desired===2?"核心觉醒":"森核暴走";return}
      }
      if(e.state==="phase"||e.state==="stagger"){e.stateTimer-=dt;if(e.stateTimer<=0){e.state="recover";e.stateTimer=.45}return}
      if(e.state==="prepare"){
        e.stateTimer-=dt;if(e.stateTimer<=0&&e.currentAttack){e.lockedFacing=target.x+target.w/2<e.x+e.w/2?-1:1;e.state="active";e.stateTimer=e.currentAttack.active;e.fired=false;e.hitTargets.clear()}return;
      }
      if(e.state==="active"&&e.currentAttack){const a=e.currentAttack;if(!e.fired){e.fired=true;fireEnemyAttack(e,a,target)}
        if(["wolfCharge","beetleCharge"].includes(a.id)){const hit=moveEnemy(e,e.lockedFacing*(a.id==="wolfCharge"?390:350)*dt,0);if(hit.hitX){e.state="stagger";e.stateTimer=a.id==="wolfCharge"?1:1.3;if(a.id==="beetleCharge")e.flippedTimer=2.2;return}}
        if(a.id==="sideHop")moveEnemy(e,-e.lockedFacing*280*dt,0);
        if(a.role==="melee"&&attackDealsDamage(e.state,e.hitTargets.has(target.id),overlaps(enemyHitbox(e,a),target))){e.hitTargets.add(target.id);hurtPlayer(target,a.damageRatio,e.x,a.knockback)}
        e.stateTimer-=dt;if(e.stateTimer<=0){e.cooldowns[a.id]=a.cooldown;e.state="recover";e.stateTimer=a.recover;e.currentAttack=null}return;
      }
      if(e.state==="recover"){e.stateTimer-=dt;if(e.stateTimer<=0){e.state="idle";e.stateTimer=.4+Math.random()*.2}return}
      e.stateTimer-=dt;const distance=Math.abs(target.x-e.x);if(e.stateTimer<=0){const attack=chooseAttack(e,target);if(attack){beginEnemyAttack(e,attack);return}e.stateTimer=.35}
      if(distance>110){e.state="chase";const dx=e.facing*e.speed*dt;moveEnemy(e,dx,0)}else e.state="idle";
    };

    const updateProjectiles=(dt:number)=>{state.projectiles.forEach(p=>{if(p.life<=0)return;p.life-=dt;p.vy+=p.kind==="spore"?680*dt:0;const terrainHit=sweepProjectile(p,p.vx*dt,p.vy*dt,colliders(),p.kind==="spore");
      if(terrainHit){p.life=0;if(p.kind==="spore")spawnHazard("powder",p.x-55,110,1.2,p.damage,.18,false,p.owner);return}
      if(p.friendly){state.enemies.forEach(e=>{if(p.life>0&&!e.dead&&overlaps({x:p.x-p.radius,y:p.y-p.radius,w:p.radius*2,h:p.radius*2},e)){damageEnemy(e,p.damage,14,p.x,65);p.life=0}})}
      else state.players.forEach(pl=>{if(p.life>0&&overlaps({x:p.x-p.radius,y:p.y-p.radius,w:p.radius*2,h:p.radius*2},pl)){hurtPlayer(pl,p.damage,p.x,100);p.life=0}})});state.projectiles=state.projectiles.filter(p=>p.life>0)};
    const updateHazards=(dt:number)=>{state.hazards.forEach(h=>{h.life-=dt;h.tick-=dt;if(h.tick<=0){h.tick=h.kind==="root"?.5:.5;state.players.forEach(p=>{if(p.hp>0&&overlaps(h,p)){hurtPlayer(p,h.damage,h.x+h.w/2,h.kind==="root"?70:30);if(h.slow)p.vx*=1-h.slow}})}});state.hazards=state.hazards.filter(h=>h.life>0)};
    const updateWorld=(dt:number)=>{
      state.time+=dt;state.shake=Math.max(0,state.shake-22*dt);state.banner=state.banner&&state.time%6<4?state.banner:"";state.players.forEach(p=>updatePlayer(p,dt));pressedRef.current.clear();touchRef.current.forEach(k=>{if(k.startsWith("tap:"))touchRef.current.delete(k)});
      const lead=Math.max(...state.players.map(p=>p.x));if(state.checkpoint<3300&&lead>3300){state.checkpoint=3300;checkpointRef.current=3300;state.banner="古树圣坛 · 检查点已激活";saveProgress(state)}
      const inside=state.players.filter(p=>p.hp>0&&p.x>ARENA_START).length;if(!state.bossSpawned&&inside>0&&inside<state.players.length)state.banner="等待队友进入BOSS区域";
      if(!state.bossSpawned&&inside===state.players.length){state.bossSpawned=true;state.gateClosed=true;state.enemies.push(makeEnemy("boss",5920,GROUND_Y,state.scale.hp,mode==="coop"));state.banner="森冠鹿王 · 格鲁姆"}
      state.enemies.forEach(e=>updateEnemy(e,dt));updateProjectiles(dt);updateHazards(dt);
      state.effects.forEach(e=>e.life-=dt);state.effects=state.effects.filter(e=>e.life>0);state.texts.forEach(t=>{t.life-=dt;t.y-=24*dt});state.texts=state.texts.filter(t=>t.life>0);state.loot.forEach(l=>l.life-=dt);state.loot=state.loot.filter(l=>l.life>0);
      if(state.players.every(p=>p.hp<=0)){checkpointRef.current=state.checkpoint;setGameOver(true);saveProgress(state)}state.camera=clamp(lead-WIDTH*.45,0,WORLD_W-WIDTH);
    };

    const drawBackground=()=>{if(stage.complete&&stage.naturalWidth){ctx.drawImage(stage,0,0,WIDTH,HEIGHT)}else{const g=ctx.createLinearGradient(0,0,0,HEIGHT);g.addColorStop(0,"#6fd5cd");g.addColorStop(1,"#173e35");ctx.fillStyle=g;ctx.fillRect(0,0,WIDTH,HEIGHT)}};
    const drawPlayer=(p:Player)=>{const x=p.x-state.camera,y=p.y;ctx.save();ctx.globalAlpha=p.invincible>0&&Math.floor(state.time*18)%2?0.45:1;if(hero.complete&&hero.naturalWidth){const fw=hero.naturalWidth/4,fh=hero.naturalHeight/3;const frame=p.action==="none"?(Math.floor(state.time*8)%4):p.action==="basic"?4+(p.combo-1)%4:p.action==="running"?9:p.action.startsWith("skill")?10:8;ctx.translate(x+p.w/2,y+p.h/2);ctx.scale(p.facing,1);ctx.drawImage(hero,(frame%4)*fw,Math.floor(frame/4)*fh,fw,fh,-48,-52,96,96)}else{ctx.fillStyle=p.color;ctx.strokeStyle="#243b35";ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(x,y,p.w,p.h,12);ctx.fill();ctx.stroke();ctx.strokeStyle="#e8f5d0";ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(x+p.w/2,y+32);ctx.lineTo(x+p.w/2+p.facing*48,y+12);ctx.stroke()}ctx.restore()};
    const drawEnemy=(e:Enemy)=>{const x=e.x-state.camera,y=e.y;ctx.save();const body=e.kind==="boss"?"#5f4a28":e.kind==="elite"?"#9e3b36":e.kind==="slime"?"#63c77b":e.kind==="wolf"?"#80695f":e.kind==="spore"?"#9d5bb5":"#667b49";ctx.fillStyle=body;ctx.strokeStyle="#27382e";ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(x,y,e.w,e.h,e.kind==="boss"?30:14);ctx.fill();ctx.stroke();if(e.kind==="boss"){ctx.strokeStyle="#7c5a2a";ctx.lineWidth=13;ctx.beginPath();ctx.moveTo(x+45,y+28);ctx.lineTo(x+18,y-25);ctx.moveTo(x+175,y+28);ctx.lineTo(x+205,y-25);ctx.stroke();ctx.fillStyle=e.phase===3?"#ff5147":e.phase===2?"#d870ff":"#b8f28d";ctx.beginPath();ctx.arc(x+e.w/2,y+85,22,0,Math.PI*2);ctx.fill()}if(e.currentAttack&&e.state==="prepare"){const progress=1-e.stateTimer/e.currentAttack.prep;const warningX=e.facing>0?x+e.w:x-e.currentAttack.range;ctx.globalAlpha=.13+.15*progress;ctx.fillStyle=ATTACK_COLORS[e.currentAttack.role];ctx.fillRect(warningX,GROUND_Y-18,e.currentAttack.range,18);ctx.globalAlpha=1;ctx.strokeStyle=ATTACK_COLORS[e.currentAttack.role];ctx.lineWidth=6;ctx.beginPath();ctx.arc(x+e.w/2,y+e.h/2,Math.max(e.w,e.h)*.68,-Math.PI/2,-Math.PI/2+Math.PI*2*progress);ctx.stroke();ctx.fillStyle=ATTACK_COLORS[e.currentAttack.role];ctx.font="bold 14px sans-serif";ctx.textAlign="center";ctx.fillText(e.currentAttack.name,x+e.w/2,y-12)}if(e.elite&&e.guardMax>0){ctx.fillStyle="#1e2c28";ctx.fillRect(x,y-8,e.w,5);ctx.fillStyle=e.kind==="boss"?ATTACK_COLORS.weakness:ATTACK_COLORS.defense;ctx.fillRect(x,y-8,e.w*clamp(e.guard/e.guardMax,0,1),5)}ctx.restore()};
    const drawWorld=()=>{ctx.save();const sx=state.shake?Math.sin(state.time*70)*state.shake:0;ctx.translate(sx,0);ctx.fillStyle="#263d30";ctx.fillRect(-state.camera,GROUND_Y,WORLD_W,HEIGHT-GROUND_Y);baseColliders.filter(c=>c.kind==="OneWay"||c.kind==="Solid"&&c.id!=="ground").forEach(c=>{ctx.fillStyle="#5c714d";ctx.fillRect(c.x-state.camera,c.y,c.w,c.h)});
      if(state.gateClosed){ctx.fillStyle="#6f542c";ctx.fillRect(5110-state.camera,0,42,GROUND_Y);ctx.strokeStyle="#b68b45";ctx.lineWidth=5;for(let y=15;y<GROUND_Y;y+=48){ctx.beginPath();ctx.moveTo(5110-state.camera,y);ctx.lineTo(5152-state.camera,y+20);ctx.stroke()}}
      state.hazards.forEach(h=>{ctx.globalAlpha=.55+.25*Math.sin(state.time*14);ctx.fillStyle=h.kind==="vine"?"#a3d346":h.kind==="root"?"#ff5b3d":h.kind==="wave"?"#e57c35":"#a64bc4";ctx.fillRect(h.x-state.camera,h.y,h.w,h.h);ctx.globalAlpha=1});
      state.loot.forEach(l=>{ctx.fillStyle=l.kind==="xp"?"#85edff":l.kind==="gear"?"#ffd45d":"#ff7d77";ctx.beginPath();ctx.arc(l.x-state.camera,l.y,9,0,Math.PI*2);ctx.fill()});state.enemies.forEach(e=>{if(!e.dead)drawEnemy(e)});state.players.forEach(drawPlayer);
      state.projectiles.forEach(p=>{ctx.fillStyle=p.color;ctx.shadowBlur=16;ctx.shadowColor=p.color;ctx.beginPath();ctx.arc(p.x-state.camera,p.y,p.radius,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0});
      state.effects.forEach(e=>{ctx.globalAlpha=e.life/e.maxLife;ctx.strokeStyle=e.color;ctx.lineWidth=e.kind==="slash"?9:5;ctx.beginPath();ctx.arc(e.x-state.camera,e.y,e.size*(1-e.life/e.maxLife*.35),0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1});state.texts.forEach(t=>{ctx.globalAlpha=t.life;ctx.fillStyle=t.color;ctx.font="bold 18px sans-serif";ctx.fillText(t.text,t.x-state.camera,t.y);ctx.globalAlpha=1});
      if(DEBUG_COLLISION){ctx.lineWidth=2;colliders().forEach(c=>{ctx.strokeStyle=c.kind==="OneWay"?"#4eefff":c.kind==="Trigger"?"#fff15c":c.kind==="BossGate"?"#ff4f5e":"#52ff77";ctx.strokeRect(c.x-state.camera,c.y,c.w,c.h)});state.players.forEach(p=>{ctx.strokeStyle="#fff";ctx.strokeRect(p.x-state.camera,p.y,p.w,p.h);ctx.fillStyle="#00ff8c";ctx.fillRect(p.safeX-state.camera,p.safeY+p.h-3,6,6);ctx.strokeStyle="#65c9ee";ctx.beginPath();p.trace.forEach((q,i)=>i?ctx.lineTo(q.x-state.camera+p.w/2,q.y+p.h/2):ctx.moveTo(q.x-state.camera+p.w/2,q.y+p.h/2));ctx.stroke()});state.enemies.forEach(e=>{if(!e.dead){ctx.strokeStyle="#ffac55";ctx.strokeRect(e.x-state.camera,e.y,e.w,e.h);if(e.currentAttack&&e.state==="active"){const b=enemyHitbox(e,e.currentAttack);ctx.strokeStyle="#ff355e";ctx.strokeRect(b.x-state.camera,b.y,b.w,b.h)}}})}
      ctx.restore();if(state.banner){ctx.fillStyle="rgba(18,31,26,.82)";ctx.fillRect(WIDTH/2-220,92,440,48);ctx.fillStyle="#fff1bb";ctx.font="bold 22px sans-serif";ctx.textAlign="center";ctx.fillText(state.banner,WIDTH/2,124);ctx.textAlign="left"}};
    const render=()=>{ctx.clearRect(0,0,WIDTH,HEIGHT);drawBackground();drawWorld()};
    const loop=(now:number)=>{if(stopped)return;const frame=Math.min(.066,(now-last)/1000);last=now;acc+=frame;const flags=flagsRef.current;if(!flags.paused&&!flags.intro&&!flags.gameOver&&!flags.victory){let steps=0;while(acc>=FIXED_STEP&&steps<MAX_CATCH_UP_STEPS){updateWorld(FIXED_STEP);acc-=FIXED_STEP;steps++}if(steps===MAX_CATCH_UP_STEPS)acc=0}else acc=0;render();hudClock+=frame;if(hudClock>.08){hudClock=0;const boss=state.enemies.find(e=>e.kind==="boss"&&!e.dead);setHud({players:state.players.map(p=>({...p})),boss:boss?{hp:boss.hp,maxHp:boss.maxHp,phase:boss.phase,guard:boss.guard,guardMax:boss.guardMax,state:boss.state}:null,progress:clamp(Math.max(...state.players.map(p=>p.x))/5920,0,1),banner:state.banner,debug:DEBUG_COLLISION})}raf=requestAnimationFrame(loop)};
    raf=requestAnimationFrame(loop);return()=>{stopped=true;cancelAnimationFrame(raf)};
  },[createState,mode,runId,saveProgress,tone]);

  const restart=()=>{setGameOver(false);setVictory(false);setIntro(false);setRunId(v=>v+1)};
  const touchButton=(action:string,label:string,code:string,hold=false)=><button onPointerDown={e=>{e.preventDefault();if(hold)touchRef.current.add(code);else touchRef.current.add(`tap:${code}`)}} onPointerUp={()=>touchRef.current.delete(code)} onPointerCancel={()=>touchRef.current.delete(code)}>{label}</button>;
  return <main className="game-shell">
    <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} className="game-canvas" aria-label="勇者大冒险游戏画面"/>
    {hud&&<div className="game-hud"><div className="player-huds">{hud.players.map(p=><div className="player-hud" key={p.id}><div className="portrait" style={{borderColor:p.color}}>P{p.id+1}</div><div className="bars"><div className="hud-name"><strong>{p.name}</strong><span>Lv.{p.level}</span></div><div className="bar hp"><i style={{width:`${Math.max(0,p.hp/p.maxHp*100)}%`}}/><b>{Math.ceil(Math.max(0,p.hp))}/{p.maxHp}</b></div><div className="bar mp"><i style={{width:`${p.mp/p.maxMp*100}%`}}/><b>{Math.ceil(p.mp)}/{p.maxMp}</b></div><div className="xp-line"><i style={{width:`${p.level>=5?100:p.xp/XP_NEED(p.level)*100}%`}}/></div></div></div>)}</div>
      <div className="chapter-progress"><span>营地</span><i><b style={{width:`${hud.progress*100}%`}}/></i><span>森冠</span></div>
      {hud.boss&&<div className="boss-bar"><span>森冠鹿王 · 格鲁姆</span><i><b style={{width:`${Math.max(0,hud.boss.hp/hud.boss.maxHp*100)}%`}}/></i><small>阶段 {hud.boss.phase} · 失衡 {Math.floor(hud.boss.guard)}/{hud.boss.guardMax}</small></div>}
      <div className="combat-rack"><div className="module-chip"><kbd>J</kbd><span>基础剑术 · {hud.players[0].sprinting?"冲刺跑动":"四段连击"}</span></div><div className="rack-slots">
        <div className="rack-slot basic"><kbd>J</kbd><strong>斩</strong><small>{hud.players[0].combo?`${hud.players[0].combo}段`:"连击"}</small></div>{PLAYER_SKILLS.map((s,i)=><div className={`rack-slot ${i===2?"blue":i===1?"mint":"gold"}`} key={s.id}><i style={{height:`${clamp(hud.players[0].skillTimers[i]/s.cooldown,0,1)*100}%`}}/><kbd>{i+1}</kbd><strong>{s.name.slice(0,1)}</strong><small>{hud.players[0].skillTimers[i]>0?hud.players[0].skillTimers[i].toFixed(1):`${s.mp} MP`}</small></div>)}
        <div className="rack-slot dodge"><i style={{height:`${clamp(hud.players[0].dodgeTimer/1.8,0,1)*100}%`}}/><kbd>{settings.controls==="classic"?"⇧":"K"}</kbd><strong>闪</strong><small>{hud.players[0].dodgeTimer>0?hud.players[0].dodgeTimer.toFixed(1):"就绪"}</small></div></div></div><button className="pause-button" onClick={onSettings}>Ⅱ</button>{hud.debug&&<div style={{position:"absolute",right:18,bottom:18,color:"#79ffc1",fontSize:12}}>碰撞调试层 · 60Hz / 4px子步</div>}</div>}
    {intro&&<div className="story-overlay"><section><p className="eyebrow">第一章 · v3.2</p><h1>晨曦低语森林</h1><p>以单一剑术掌握攻击、闪避和冲刺节奏，穿过古代遗迹，迎战森冠鹿王。</p><div className="control-guide"><span><kbd>A D</kbd>移动/双击冲刺</span><span><kbd>{settings.controls==="classic"?"K":"W"}</kbd>二段跳</span><span><kbd>J</kbd>基础剑术/冲锋突刺</span><span><kbd>1–4</kbd>主动技能</span><span><kbd>{settings.controls==="classic"?"Shift":"K"}</kbd>闪避</span><span><kbd>S</kbd>拾取</span></div><button className="primary" onClick={()=>{setIntro(false);tone(420,.2,"sine")}}>开始冒险</button></section></div>}
    {help&&!intro&&!gameOver&&!victory&&<div className="help-toast">双击 A/D 进入冲刺，冲刺中按 J 使用冲锋突刺。红橙为近战、紫红为远程、黄铜为防御、黄绿为弱点。<button onClick={()=>setHelp(false)}>知道了</button></div>}
    {gameOver&&<div className="story-overlay"><section><p className="eyebrow warning">冒险暂停</p><h1>勇者倒下了</h1><p>等级、装备和检查点已经保留。</p><button className="primary" onClick={restart}>从检查点重试</button><button className="text-button" onClick={onExit}>返回主菜单</button></section></div>}
    {victory&&<div className="story-overlay victory"><section><p className="eyebrow">森林重现晨光</p><h1>第一章完成</h1><p>森冠鹿王恢复了神智，第一章进度已自动保存。</p><button className="primary" onClick={onExit}>返回主菜单</button></section></div>}
    <div className="touch-controls"><div className="touch-move">{touchButton("left","◀","KeyA",true)}{touchButton("right","▶","KeyD",true)}</div><div className="touch-actions">{touchButton("pickup","拾","KeyS",true)}{touchButton("skill","技","Digit1")}{touchButton("dodge","闪","KeyK")}{touchButton("attack","斩","KeyJ")}{touchButton("jump","跳",settings.controls==="classic"?"KeyK":"KeyW")}</div></div>
    {settingsOpen&&<><SettingsModal settings={settings} update={updateSettings} close={closeSettings}/><button className="exit-in-settings" onClick={onExit}>保存并返回主菜单</button></>}
  </main>;
}
