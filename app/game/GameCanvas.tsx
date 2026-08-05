"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SettingsModal, { type GameSettings as Settings } from "../components/SettingsModal";
import heroArtUrl from "../../人物素材图/10_交付导出/Desktop_1x/ch01_hero_actions_v2.png?url";
import enemyArtUrl from "../../人物素材图/10_交付导出/Desktop_1x/ch01_enemies_atlas_v1.png?url";
import sporeArtUrl from "../../人物素材图/10_交付导出/Desktop_1x/ch01_spore_archer_v1.png?url";
import forestMusicUrl from "../../游戏音乐/第一章地图/ch01_singing_forest_v1.wav?url";
import bossMusicUrl from "../../游戏音乐/BOSS战/ch01_forest_crown_trial_v1.wav?url";
import victoryMusicUrl from "../../游戏音乐/结算与短旋律/victory_v1.wav?url";
import levelMusicUrl from "../../游戏音乐/结算与短旋律/level_up_v1.wav?url";
import lightHitUrl from "../../游戏音效/战斗命中/light_hit_v1.wav?url";
import heavyHitUrl from "../../游戏音效/战斗命中/heavy_hit_v1.wav?url";
import dodgeSoundUrl from "../../游戏音效/主角动作/dodge_v1.wav?url";
import pickupXpUrl from "../../游戏音效/掉落拾取/pickup_xp_v1.wav?url";
import pickupHpUrl from "../../游戏音效/掉落拾取/pickup_hp_v1.wav?url";
import pickupMpUrl from "../../游戏音效/掉落拾取/pickup_mp_v1.wav?url";
import pickupGearUrl from "../../游戏音效/掉落拾取/pickup_gear_v1.wav?url";
import { legalGroundPoint, overlaps, overlapsBlocking, recoverToSafe, softSeparate, solveMotion, sweepProjectile } from "./core/collision.mjs";
import { ATTACK_COLORS, BASIC_SWORD, BOSS_PHASES, ENEMY_ATTACKS, ENEMY_STATS, FIXED_STEP, MAX_CATCH_UP_STEPS, PLAYER_MAX_HP, PLAYER_MAX_MP, PLAYER_SKILLS, difficultyScale, type EnemyAttackSpec, type EnemyKind } from "./core/specs";
import { attackDealsDamage, clearOwnedMechanisms, eligibleAttacks } from "./core/combat-rules.mjs";
import { HERO_ATLAS, ENEMY_ATLAS, SPORE_ATLAS } from "./core/art-specs";
import { ARENA_START, GROUND_Y, LEVEL_COLLIDERS, LEVEL_ZONES, VIEW_HEIGHT as HEIGHT, VIEW_WIDTH as WIDTH, WORLD_WIDTH as WORLD_W } from "./core/level";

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
  safeX:number; safeY:number; safeTimer:number; airDodgeUsed:boolean; backpack:GearItem[]; trace:{x:number;y:number}[]; downTimer:number;
};
type EnemyState = "idle"|"chase"|"prepare"|"active"|"recover"|"stagger"|"phase"|"dead";
type Enemy = Rect & {
  id:number; kind:EnemyKind; vx:number; vy:number; hp:number; maxHp:number; speed:number; facing:number; dead:boolean; elite:boolean;
  phase:number; state:EnemyState; stateTimer:number; currentAttack:EnemyAttackSpec|null; cooldowns:Record<string,number>; repeatId:string; repeatCount:number;
  lockedFacing:number; fired:boolean; hitTargets:Set<number>; guard:number; guardMax:number; localGuard:number; staggerGrace:number;
  brokenTimer:number; flippedTimer:number; majorLock:number; safeX:number; safeY:number; trace:{x:number;y:number}[]; homeX:number; active:boolean; hurtFlash:number;
};
type Projectile = { id:number; kind:"sword"|"spore"|"pulse"; x:number;y:number;vx:number;vy:number;radius:number;damage:number;friendly:boolean;color:string;life:number;owner:number;explode:boolean };
type Hazard = { id:number;kind:"gel"|"powder"|"wave"|"vine"|"root";x:number;y:number;w:number;h:number;life:number;tick:number;damage:number;slow:number;major:boolean;phase:number };
type Effect = {x:number;y:number;life:number;maxLife:number;kind:"slash"|"hit"|"burst"|"guard"|"weak";color:string;size:number};
type TextFx = {x:number;y:number;text:string;color:string;life:number};
type Loot = {id:number;x:number;y:number;kind:"xp"|"hp"|"mp"|"gear";value:number;life:number};
type GameState = {players:Player[];enemies:Enemy[];projectiles:Projectile[];hazards:Hazard[];effects:Effect[];texts:TextFx[];loot:Loot[];time:number;camera:number;checkpoint:number;bossSpawned:boolean;bossDead:boolean;gateClosed:boolean;banner:string;shake:number;hitStop:number;zone:string;scale:(typeof difficultyScale)[Difficulty]};
type HudState = {players:Player[];boss:{hp:number;maxHp:number;phase:number;guard:number;guardMax:number;state:EnemyState}|null;progress:number;banner:string;debug:boolean};

const XP_NEED=(level:number)=>80+20*(level-1);
const DEBUG_COLLISION=process.env.NODE_ENV!=="production"&&typeof window!=="undefined"&&new URLSearchParams(window.location.search).has("collisionDebug");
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
    combo:0,comboTimer:0,buffered:false,bufferTimer:0,dashTravel:0,safeX:x,safeY:480,safeTimer:0,airDodgeUsed:false,backpack:base.inventory??[],trace:[],downTimer:0};
}

function makeEnemy(kind:EnemyKind,x:number,y=GROUND_Y,scale=1,coop=false):Enemy{
  const spec=ENEMY_STATS[kind]; const bossScale=kind==="boss"&&coop?1.65:1; const guardScale=kind==="boss"&&coop?1.5:1;
  const hp=spec.hp*scale*bossScale;
  return {id:uid(),kind,x,y:y-spec.h,w:spec.w,h:spec.h,vx:0,vy:0,hp,maxHp:hp,speed:spec.speed,facing:-1,dead:false,elite:kind==="elite"||kind==="boss",
    phase:1,state:"idle",stateTimer:.4,currentAttack:null,cooldowns:{},repeatId:"",repeatCount:0,lockedFacing:-1,fired:false,hitTargets:new Set(),
    guard:kind==="boss"?0:(spec.guard??0)*guardScale,guardMax:(spec.guard??0)*guardScale,localGuard:0,staggerGrace:0,brokenTimer:0,flippedTimer:0,majorLock:0,
    safeX:x,safeY:y-spec.h,trace:[],homeX:x,active:kind==="boss",hurtFlash:0};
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
  const canvasRef=useRef<HTMLCanvasElement>(null);const settingsRef=useRef(settings);const onSaveRef=useRef(onSave);const initialSaveRef=useRef(initialSave);const audioRef=useRef<AudioContext|null>(null);const musicRef=useRef<HTMLAudioElement|null>(null);
  const keysRef=useRef(new Set<string>());const pressedRef=useRef(new Set<string>());const touchRef=useRef(new Set<string>());
  const [hud,setHud]=useState<HudState|null>(null);const [intro,setIntro]=useState(true);const [gameOver,setGameOver]=useState(false);const [victory,setVictory]=useState(false);
  const [help,setHelp]=useState(true);const [runId,setRunId]=useState(0);const checkpointRef=useRef(initialSave?.checkpoint??120);
  const flagsRef=useRef({paused:settingsOpen,intro,gameOver,victory});
  useEffect(()=>{settingsRef.current=settings},[settings]);useEffect(()=>{onSaveRef.current=onSave},[onSave]);
  useEffect(()=>{flagsRef.current={paused:settingsOpen,intro,gameOver,victory}},[settingsOpen,intro,gameOver,victory]);

  const tone=useCallback((frequency:number,duration=.08,type:OscillatorType="square")=>{
    if(!settingsRef.current.soundVolume)return;
    try{const Ctx=window.AudioContext;const ctx=audioRef.current??new Ctx();audioRef.current=ctx;const osc=ctx.createOscillator();const gain=ctx.createGain();osc.type=type;osc.frequency.value=frequency;
      gain.gain.value=settingsRef.current.soundVolume/100*.035;osc.connect(gain);gain.connect(ctx.destination);osc.start();gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+duration);osc.stop(ctx.currentTime+duration);}catch{/* optional */}
  },[]);

  const playSfx=useCallback((url:string,gain=1)=>{if(!settingsRef.current.soundVolume)return;try{const audio=new Audio(url);audio.volume=clamp(settingsRef.current.soundVolume/100*gain,0,1);void audio.play()}catch{/* optional */}},[]);
  const bossMusicActive=Boolean(hud?.boss);
  useEffect(()=>{const source=victory?victoryMusicUrl:bossMusicActive?bossMusicUrl:forestMusicUrl;const shouldPlay=settings.music&&!settingsOpen&&!intro&&!gameOver;if(!shouldPlay){musicRef.current?.pause();return}const expected=new URL(source,window.location.href).href;if(!musicRef.current||musicRef.current.src!==expected){musicRef.current?.pause();const audio=new Audio(source);audio.loop=!victory;musicRef.current=audio}musicRef.current.volume=clamp(settings.musicVolume/100*.62,0,1);void musicRef.current.play().catch(()=>undefined);return()=>musicRef.current?.pause()},[bossMusicActive,gameOver,intro,settings.music,settings.musicVolume,settingsOpen,victory]);

  const saveProgress=useCallback((state:GameState,cleared=false)=>{
    const pack=(p:Player):PlayerSave=>({level:p.level,xp:p.xp,maxHp:p.maxHp,maxMp:p.maxMp,attack:p.attack,defense:p.defense,crit:p.crit,gearScore:p.gearScore,inventory:p.backpack});
    const next:SaveData={version:2,timestamp:Date.now(),mode,difficulty,cleared:cleared||Boolean(initialSaveRef.current?.cleared),checkpoint:state.checkpoint,player1:pack(state.players[0]),player2:state.players[1]?pack(state.players[1]):undefined};
    initialSaveRef.current=next;onSaveRef.current(next);
  },[mode,difficulty]);

  const createState=useCallback(():GameState=>{
    const scale=difficultyScale[difficulty];const cp=checkpointRef.current;const players=[makePlayer(0,initialSaveRef.current?.player1)];if(mode==="coop")players.push(makePlayer(1,initialSaveRef.current?.player2));
    if(cp>120)players.forEach((p,i)=>{p.x=cp+i*60;p.y=480;p.safeX=p.x;p.safeY=p.y});
    const enemies=spawnPlan.filter(s=>s.x>=cp-180).map(s=>makeEnemy(s.kind,s.x,s.y,scale.hp,false));
    return {players,enemies,projectiles:[],hazards:[],effects:[],texts:[],loot:[],time:0,camera:0,checkpoint:cp,bossSpawned:false,bossDead:false,gateClosed:false,banner:cp>120?"古树圣坛 · 重新集结":"晨曦低语森林",shake:0,hitStop:0,zone:"entrance",scale};
  },[difficulty,mode]);

  useEffect(()=>{
    const down=(e:KeyboardEvent)=>{if(!keysRef.current.has(e.code))pressedRef.current.add(e.code);keysRef.current.add(e.code);if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code))e.preventDefault();if(e.code==="Escape"&&!intro&&!gameOver&&!victory&&!settingsOpen)onSettings()};
    const up=(e:KeyboardEvent)=>keysRef.current.delete(e.code);const blur=()=>{keysRef.current.clear();pressedRef.current.clear();touchRef.current.clear()};window.addEventListener("keydown",down);window.addEventListener("keyup",up);window.addEventListener("blur",blur);return()=>{window.removeEventListener("keydown",down);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur)};
  },[gameOver,intro,onSettings,settingsOpen,victory]);

  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;const stage=new Image();stage.src="/art/forest-stage.png";const hero=new Image();hero.src=heroArtUrl;const enemyArt=new Image();enemyArt.src=enemyArtUrl;const sporeArt=new Image();sporeArt.src=sporeArtUrl;
    const state:GameState=createState();let stopped=false,raf=0,last=performance.now(),acc=0,hudClock=0;
    const colliders=():Collider[]=>[...LEVEL_COLLIDERS,{id:"boss-gate",kind:"BossGate",x:5110,y:0,w:42,h:GROUND_Y,closed:state.gateClosed}];
    const playerBody=(p:Player):Rect=>({x:p.x+7,y:p.y+7,w:p.w-14,h:p.h-7});
    const playerHurtbox=(p:Player):Rect=>({x:p.x+4,y:p.y+5,w:p.w-8,h:p.h-7});
    const enemyBody=(e:Enemy):Rect=>({x:e.x+e.w*.16,y:e.y+e.h*.12,w:e.w*.68,h:e.h*.88});
    const enemyHurtbox=(e:Enemy):Rect=>({x:e.x+e.w*.08,y:e.y+e.h*.06,w:e.w*.84,h:e.h*.9});

    const addText=(x:number,y:number,text:string,color:string="#ffffff")=>state.texts.push({x,y,text,color,life:.9});
    const addEffect=(x:number,y:number,kind:Effect["kind"],color:string,size:number,life=.3)=>state.effects.push({x,y,kind,color,size,life,maxLife:life});
    const movePlayer=(p:Player,dx:number,dy:number)=>{
      const terrain=colliders();const solved=solveMotion(p,dx,dy,terrain,{maxSubstep:4,safePoint:{x:p.safeX,y:p.safeY}});p.x=solved.x;p.y=solved.y;p.trace=solved.trace.slice(-24);
      if(solved.hitX){p.vx=0;p.sprinting=false;p.dodgeTime=0}if(solved.hitY){if(dy>0){p.grounded=true;p.jumps=0;p.airDodgeUsed=false}p.vy=0}else p.grounded=false;
      return solved;
    };
    const moveEnemy=(e:Enemy,dx:number,dy:number)=>{
      const solved=solveMotion(e,dx,dy,colliders(),{maxSubstep:4,safePoint:{x:e.safeX,y:e.safeY}});e.x=solved.x;e.y=solved.y;e.trace=solved.trace.slice(-24);if(solved.hitY)e.vy=0;return solved;
    };
    const resolveHardPair=(p:Player,e:Enemy)=>{const a=playerBody(p),b=enemyBody(e);if(!overlaps(a,b))return;const pushLeft=a.x+a.w-b.x;const pushRight=b.x+b.w-a.x;const amount=pushLeft<pushRight?-pushLeft:pushRight;const moved=solveMotion(p,amount,0,colliders(),{maxSubstep:4,safePoint:{x:p.safeX,y:p.safeY}});if(!moved.hitX){p.x=moved.x;return}const enemyMove=solveMotion(e,-amount,0,colliders(),{maxSubstep:4,safePoint:{x:e.safeX,y:e.safeY}});e.x=enemyMove.x};

    const hurtPlayer=(p:Player,ratio:number,sourceX:number,knock=90)=>{
      if(p.invincible>0||p.hp<=0)return;let amount=p.maxHp*ratio*state.scale.damage*(100/(100+p.defense*3));if(p.shield>0){const blocked=Math.min(p.shield,amount);p.shield-=blocked;amount-=blocked}
      p.hp-=Math.max(1,amount);p.hurtTimer=.32;p.invincible=.65;p.action="none";p.sprinting=false;p.vx=p.x<sourceX?-knock:knock;p.vy=-175;addEffect(p.x+p.w/2,p.y+30,"hit","#ff6b58",38);addText(p.x,p.y,`-${Math.ceil(amount)}`,"#ff8a70");state.shake=6;tone(105,.15,"sawtooth");
    };

    const defeatEnemy=(e:Enemy)=>{
      e.dead=true;e.state="dead";e.hp=0;const cleared=clearOwnedMechanisms(state.projectiles,state.hazards,e.id);state.hazards=cleared.hazards;state.projectiles=cleared.projectiles;
      const xp=e.kind==="boss"?270:e.kind==="elite"?60:e.kind==="wolf"?14:10;state.loot.push({id:uid(),x:e.x+e.w/2,y:e.y+e.h-16,kind:"xp",value:xp,life:30});
      if(e.elite)state.loot.push({id:uid(),x:e.x+e.w/2+25,y:e.y+e.h-16,kind:"gear",value:e.kind==="boss"?3:2,life:600});
      else{const roll=Math.random();if(roll<.12)state.loot.push({id:uid(),x:e.x+e.w/2+20,y:e.y+e.h-16,kind:"hp",value:1,life:28});else if(roll<.24)state.loot.push({id:uid(),x:e.x+e.w/2+20,y:e.y+e.h-16,kind:"mp",value:1,life:28})}
      if(e.kind==="boss"){state.bossDead=true;setVictory(true);saveProgress(state,true)}tone(e.kind==="boss"?70:150,.25,"sawtooth");
    };

    const damageEnemy=(e:Enemy,amount:number,stagger:number,hitX:number,knock=55)=>{
      if(e.dead||e.state==="phase")return;const fromFront=(hitX<e.x+e.w/2?1:-1)===-e.facing;let actual=amount;
      if(e.kind==="beetle"&&e.flippedTimer<=0&&fromFront){actual*=.35;addEffect(e.x+e.w/2,e.y+25,"guard",ATTACK_COLORS.defense,48)}
      if(e.kind==="elite"&&e.brokenTimer<=0&&fromFront){const attacker=state.players.filter(p=>p.hp>0).sort((a,b)=>Math.abs(a.x-hitX)-Math.abs(b.x-hitX))[0];if(e.currentAttack?.id==="counter"&&e.state==="active"&&attacker&&!e.hitTargets.has(attacker.id)){e.hitTargets.add(attacker.id);addText(e.x,e.y,"盾反！",ATTACK_COLORS.defense);addEffect(e.x+e.w/2,e.y+35,"guard",ATTACK_COLORS.defense,72,.34);hurtPlayer(attacker,.14,e.x,150)}actual*=.28;e.guard=Math.max(0,e.guard-stagger*1.45);addEffect(e.x+e.w/2,e.y+35,"guard",ATTACK_COLORS.defense,58);if(e.guard<=0){e.brokenTimer=2.2;e.state="stagger";e.stateTimer=2.2;addText(e.x,e.y,"破防！","#c8ff7b")}}
      else if(e.kind==="boss"){
        const gain=e.staggerGrace>0?stagger*.5:stagger;e.guard=Math.min(e.guardMax,e.guard+gain);e.localGuard+=stagger;
        const local=e.currentAttack?.id==="corePulse"?30:e.currentAttack?.id==="antlerSpore"?35:999;
        if(e.state==="prepare"&&e.localGuard>=local){e.state="recover";e.stateTimer=.7;e.currentAttack=null;e.localGuard=0;addText(e.x,e.y,"蓄力中断","#c8ff7b")}
        if(e.guard>=e.guardMax){e.guard=0;e.state="stagger";e.stateTimer=BOSS_PHASES.staggerSeconds;e.currentAttack=null;e.staggerGrace=BOSS_PHASES.staggerGrace;addText(e.x,e.y,"核心失衡！","#c8ff7b")}
        if(e.state==="stagger")actual*=BOSS_PHASES.weakMultiplier;
      }
      e.hp-=actual;e.hurtFlash=.12;if(!e.elite||e.state==="stagger")e.vx+=(hitX<e.x?-1:1)*knock;state.hitStop=Math.max(state.hitStop,knock>=120?.065:.035);addEffect(e.x+e.w/2,e.y+e.h/2,"hit",e.state==="stagger"?ATTACK_COLORS.weakness:"#fff0c0",30);addText(e.x,e.y,`${Math.ceil(actual)}`,"#ffe16b");playSfx(knock>=120?heavyHitUrl:lightHitUrl,knock>=120?.72:.55);if(e.hp<=0)defeatEnemy(e);
    };

    const gainXp=(p:Player,value:number)=>{p.xp+=value;while(p.level<5&&p.xp>=XP_NEED(p.level)){p.xp-=XP_NEED(p.level);p.level++;p.maxHp+=14;p.maxMp+=6;p.attack+=2.5;p.defense+=1.4;p.hp=p.maxHp;p.mp=p.maxMp;addText(p.x,p.y-12,`升级 Lv.${p.level}`,"#ffe16b");playSfx(levelMusicUrl,.7);saveProgress(state)}if(p.level>=5)p.xp=0};
    const enemyHitbox=(e:Enemy,a:EnemyAttackSpec):Rect=>{const actualRange=a.range*.88;return {x:e.lockedFacing>0?e.x+e.w-8:e.x-actualRange+8,y:e.y+6,w:actualRange,h:e.h-10}};
    const playerHitbox=(p:Player,range:number,height=p.h):Rect=>({x:p.facing>0?p.x+p.w-6:p.x-range+6,y:p.y+(p.h-height)/2,w:range,h:height});

    const doPlayerHit=(p:Player,power:number,stagger:number,range:number,knock:number,color:string)=>{
      const box=playerHitbox(p,range);addEffect(p.facing>0?p.x+p.w+range*.38:p.x-range*.38,p.y+p.h*.48,"slash",color,range*.82,.24);
      state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,enemyHurtbox(e))){const crit=Math.random()*100<p.crit;damageEnemy(e,p.attack*power*(crit?1.6:1),stagger,p.x,knock)}});tone(270+p.combo*36,.08,"triangle");
    };
    const startAction=(p:Player,action:ActionKind)=>{
      if(action==="basic"){p.combo=p.comboTimer>0?p.combo%4+1:1;p.actionDuration=BASIC_SWORD.durations[p.combo-1];p.comboTimer=BASIC_SWORD.resetSeconds}
      else p.actionDuration=actionDuration(action);p.action=action;p.actionTimer=0;p.activeFired=0;p.cancelUsed=false;p.buffered=false;p.dashTravel=0;
    };
    const canCancelToDodge=(p:Player)=>p.action==="none"||(p.actionTimer/p.actionDuration<.38&&!p.cancelUsed&&p.cancelLock<=0);
    const canCancelToSkill=(p:Player)=>p.action==="none"||(p.actionTimer/p.actionDuration>.68&&!p.cancelUsed&&p.cancelLock<=0);
    const activateSkill=(p:Player,index:number)=>{
      const skill=PLAYER_SKILLS[index];if(p.hurtTimer>0||p.skillTimers[index]>0||p.mp<skill.mp||!canCancelToSkill(p))return;if(p.action!=="none")p.cancelUsed=true;p.mp-=skill.mp;p.skillTimers[index]=skill.cooldown;p.cancelLock=.25;startAction(p,`skill${index+1}` as ActionKind);
    };

    const updatePlayer=(p:Player,dt:number)=>{
      const second=p.id===1;const left=second?"ArrowLeft":"KeyA",right=second?"ArrowRight":"KeyD",jump=second?"ArrowUp":settingsRef.current.controls==="classic"?"KeyK":"KeyW";
      const attackKey=second?"Numpad1":"KeyJ",dodgeKey=second?"Numpad2":settingsRef.current.controls==="classic"?"ShiftLeft":"KeyK";
      const held=(code:string)=>keysRef.current.has(code)||(p.id===0&&touchRef.current.has(code));const pressed=(code:string)=>pressedRef.current.has(code)||(p.id===0&&touchRef.current.has(`tap:${code}`));
      if(p.hp<=0){p.downTimer+=dt;p.vx=0;const teammate=state.players.find(other=>other.id!==p.id&&other.hp>0);if(mode==="coop"&&teammate&&p.downTimer>=4){const recovered=recoverToSafe(p,{x:teammate.safeX+(p.id?55:-55),y:teammate.safeY},colliders());p.x=recovered.x;p.y=recovered.y;p.hp=p.maxHp*.4;p.mp=Math.max(p.mp,p.maxMp*.25);p.invincible=1.5;p.downTimer=0;addText(p.x,p.y,"重新加入战斗","#c8ff7b")}return}
      p.downTimer=0;p.invincible=Math.max(0,p.invincible-dt);p.hurtTimer=Math.max(0,p.hurtTimer-dt);p.dodgeTimer=Math.max(0,p.dodgeTimer-dt);p.cancelLock=Math.max(0,p.cancelLock-dt);p.comboTimer=Math.max(0,p.comboTimer-dt);p.bufferTimer=Math.max(0,p.bufferTimer-dt);p.skillTimers=p.skillTimers.map(v=>Math.max(0,v-dt));
      if(p.comboTimer<=0&&p.action==="none")p.combo=0;
      let axis=(held(right)?1:0)-(held(left)?1:0);if(p.hurtTimer>0)axis=0;const teammate=state.players.find(other=>other.id!==p.id&&other.hp>0);if(teammate&&Math.abs(p.x-teammate.x)>1020&&Math.sign(p.x-teammate.x)===axis){axis=0;state.banner="队友距离过远"}
      if(pressed(left)||pressed(right)){const dir=pressed(right)?1:-1;const key=dir>0?"right":"left";if(state.time-p.lastTap[key]<=.24&&p.grounded){p.sprinting=true;p.facing=dir}p.lastTap[key]=state.time;if(p.sprinting&&p.facing!==dir)p.sprinting=false}
      if(axis){if(p.facing!==axis&&p.sprinting)p.sprinting=false;p.facing=axis;p.sprintRelease=0}else{p.sprintRelease+=dt;if(p.sprintRelease>.12)p.sprinting=false}
      if(pressed(jump)&&p.jumps<2&&p.hurtTimer<=0){p.vy=-455;p.grounded=false;p.jumps++;p.sprinting=false}
      if(pressed(dodgeKey)&&p.dodgeTimer<=0&&p.hurtTimer<=0&&canCancelToDodge(p)){if(p.action!=="none")p.cancelUsed=true;p.action="none";p.cancelLock=.25;p.dodgeTimer=1.8;p.dodgeTime=.24;p.invincible=.36;p.sprinting=false;playSfx(dodgeSoundUrl,.65);tone(520,.1,"sine")}
      if(pressed(attackKey)&&p.hurtTimer<=0){if(p.sprinting&&p.grounded)startAction(p,"running");else if(p.action==="none")startAction(p,"basic");else if(p.action==="basic"&&p.actionTimer/p.actionDuration>=BASIC_SWORD.bufferOpen){p.buffered=true;p.bufferTimer=BASIC_SWORD.bufferMs/1000}}
      for(let i=0;i<4;i++)if(pressed(second?`Numpad${i+3}`:`Digit${i+1}`))activateSkill(p,i);
      if(pressed(second?"Numpad7":"KeyQ")&&p.hpPotions>0&&p.hp<p.maxHp){p.hpPotions--;p.hp=Math.min(p.maxHp,p.hp+p.maxHp*.35);addEffect(p.x+p.w/2,p.y+p.h/2,"burst","#ff8379",58,.45);addText(p.x,p.y,"生命恢复","#c8ff7b");playSfx(pickupHpUrl,.7)}
      if(pressed(second?"Numpad8":"KeyE")&&p.mpPotions>0&&p.mp<p.maxMp){p.mpPotions--;p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.45);addEffect(p.x+p.w/2,p.y+p.h/2,"burst","#74c9ff",58,.45);addText(p.x,p.y,"魔力恢复","#c8ff7b");playSfx(pickupMpUrl,.7)}
      if(p.action!=="none"){
        p.actionTimer+=dt;const ratio=p.actionTimer/p.actionDuration;
        if(p.action==="basic"&&!p.activeFired&&ratio>=BASIC_SWORD.activeAt[p.combo-1]){p.activeFired=1;doPlayerHit(p,BASIC_SWORD.powers[p.combo-1],6,BASIC_SWORD.range+(p.combo===4?18:0),p.combo===4?120:50,"#fff0a2")}
        if(p.action==="running"){const step=Math.min(430*dt,150-p.dashTravel);p.vx=p.facing*step/dt;p.dashTravel+=Math.abs(step);if(!p.activeFired&&ratio>.35){p.activeFired=1;doPlayerHit(p,1.15,10,108,70,"#ffd06b")}}
        if(p.action==="skill1"&&!p.activeFired&&ratio>.34){p.activeFired=1;p.vx=p.facing*410;doPlayerHit(p,1.75,20,132,145,"#ff9e45")}
        if(p.action==="skill2"&&p.activeFired<3&&ratio>.24+p.activeFired*.2){p.activeFired++;const box={x:p.x-60,y:p.y-22,w:p.w+120,h:p.h+44};addEffect(p.x+p.w/2,p.y+p.h/2,"burst","#ffad55",105,.25);state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,enemyHurtbox(e)))damageEnemy(e,p.attack*.62,8,p.x,50)})}
        if(p.action==="skill3"&&!p.activeFired&&ratio>.42){p.activeFired=1;state.projectiles.push({id:uid(),kind:"sword",x:p.x+p.w/2,y:p.y+30,vx:p.facing*680,vy:0,radius:18,damage:p.attack*1.45,friendly:true,color:"#6ee9ff",life:1.2,owner:p.id,explode:false})}
        if(p.action==="skill4"&&!p.activeFired&&ratio>.55){p.activeFired=1;const box={x:p.x-170,y:p.y-30,w:p.w+340,h:p.h+50};addEffect(p.x+p.w/2,GROUND_Y-5,"burst","#f4c84e",190,.55);state.enemies.forEach(e=>{if(!e.dead&&overlaps(box,enemyHurtbox(e)))damageEnemy(e,p.attack*2.35,28,p.x,180)})}
        if(p.actionTimer>=p.actionDuration){const chain=p.action==="basic"&&p.buffered&&p.bufferTimer>0;p.action="none";p.actionTimer=0;if(chain)startAction(p,"basic")}
      }
      if(p.dodgeTime>0){p.dodgeTime-=dt;p.vx=p.facing*620}else if(p.hurtTimer<=0&&p.action!=="running"&&p.action!=="skill1")p.vx=axis*(p.sprinting?360:215);
      p.vy+=1150*dt;const solved=movePlayer(p,p.vx*dt,p.vy*dt);if((p.action==="running"||p.dodgeTime>0)&&solved.hitX){p.action="none";p.sprinting=false}
      state.enemies.filter(e=>!e.dead&&e.elite).forEach(e=>resolveHardPair(p,e));
      if(p.grounded&&!overlapsBlocking(p,colliders(),{axis:"y",dy:1,previousBottom:p.y+p.h})){p.safeTimer+=dt;if(p.safeTimer>.18){p.safeX=p.x;p.safeY=p.y}}else p.safeTimer=0;
      state.enemies.filter(e=>!e.dead&&!e.elite).forEach(e=>softSeparate(p,e,colliders(),.42));
      state.loot.forEach(l=>{if(l.life>0&&Math.abs(p.x+p.w/2-l.x)<55&&Math.abs(p.y+p.h/2-l.y)<80&&(held(second?"ArrowDown":"KeyS")||held("KeyS")||touchRef.current.has("pickup"))){l.life=0;if(l.kind==="xp"){gainXp(p,l.value);playSfx(pickupXpUrl,.65)}else if(l.kind==="hp"){p.hp=Math.min(p.maxHp,p.hp+p.maxHp*.25);playSfx(pickupHpUrl,.65)}else if(l.kind==="mp"){p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.3);playSfx(pickupMpUrl,.65)}else{const q=l.value;const gear={id:uid(),quality:q,name:`森纹装备 +${q}`,attack:q*2,defense:q};p.backpack.push(gear);p.gearScore+=q*4;p.attack+=gear.attack*.35;p.defense+=gear.defense*.25;addText(p.x,p.y,"已装备更强装备","#ffe16b");playSfx(pickupGearUrl,.7)}saveProgress(state)}});
      if(p.y>HEIGHT+120){const recovered=recoverToSafe(p,{x:p.safeX,y:p.safeY},colliders());p.x=recovered.x;p.y=recovered.y;p.vx=0;p.vy=0;p.hp-=p.maxHp*.1}
    };

    const chooseAttack=(e:Enemy,target:Player)=>{
      let list=eligibleAttacks(ENEMY_ATTACKS[e.kind],e.cooldowns,e.repeatId,e.repeatCount,e.kind==="boss"&&(e.majorLock>0||state.hazards.some(h=>h.major)));if(e.kind==="boss")list=list.filter(a=>e.phase>=2||!["vines","antlerSpore"].includes(a.id)).filter(a=>e.phase>=3||a.id!=="rootBurst");
      const distance=Math.abs(target.x-e.x);list=list.filter(a=>distance<=a.range*1.08);if(!list.length)return null;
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
      if(e.dead)return;const wasBroken=e.brokenTimer>0;e.hurtFlash=Math.max(0,e.hurtFlash-dt);e.staggerGrace=Math.max(0,e.staggerGrace-dt);e.brokenTimer=Math.max(0,e.brokenTimer-dt);if(wasBroken&&e.brokenTimer===0&&e.kind==="elite")e.guard=e.guardMax;e.flippedTimer=Math.max(0,e.flippedTimer-dt);e.majorLock=Math.max(0,e.majorLock-dt);Object.keys(e.cooldowns).forEach(k=>e.cooldowns[k]=Math.max(0,e.cooldowns[k]-dt));
      e.vy+=1150*dt;moveEnemy(e,0,e.vy*dt);const living=state.players.filter(p=>p.hp>0);if(!living.length)return;const target=living.reduce((a,b)=>Math.abs(a.x-e.x)<Math.abs(b.x-e.x)?a:b);const distance=Math.abs(target.x-e.x);e.facing=target.x<e.x?-1:1;
      const aggro=e.kind==="spore"?650:e.elite?720:480;const leash=e.kind==="boss"?1400:820;if(!e.active){if(distance>aggro)return;e.active=true;e.stateTimer=.25}
      if(e.kind!=="boss"&&(Math.abs(e.x-e.homeX)>leash||distance>leash+180)){e.currentAttack=null;e.state="chase";const homeDirection=e.homeX<e.x?-1:1;moveEnemy(e,homeDirection*e.speed*dt,0);if(Math.abs(e.x-e.homeX)<8){e.active=false;e.state="idle"}return}
      if(e.kind==="boss"){
        const ratio=e.hp/e.maxHp;const desired=ratio<=BOSS_PHASES.third?3:ratio<=BOSS_PHASES.second?2:1;if(desired>e.phase){e.phase=desired;e.state="phase";e.stateTimer=desired===2?1.5:1.7;e.currentAttack=null;const cleared=clearOwnedMechanisms(state.projectiles,state.hazards,e.id);state.projectiles=cleared.projectiles;state.hazards=cleared.hazards;state.banner=desired===2?"核心觉醒":"森核暴走";return}
      }
      if(e.state==="phase"||e.state==="stagger"){e.stateTimer-=dt;if(e.stateTimer<=0){e.state="recover";e.stateTimer=.45}return}
      if(e.state==="prepare"){
        e.stateTimer-=dt;if(e.stateTimer<=0&&e.currentAttack){e.lockedFacing=target.x+target.w/2<e.x+e.w/2?-1:1;e.state="active";e.stateTimer=e.currentAttack.active;e.fired=false;e.hitTargets.clear()}return;
      }
      if(e.state==="active"&&e.currentAttack){const a=e.currentAttack;if(!e.fired){e.fired=true;fireEnemyAttack(e,a,target)}
        if(["wolfCharge","beetleCharge"].includes(a.id)){const hit=moveEnemy(e,e.lockedFacing*(a.id==="wolfCharge"?390:350)*dt,0);if(hit.hitX){e.state="stagger";e.stateTimer=a.id==="wolfCharge"?1:1.3;if(a.id==="beetleCharge")e.flippedTimer=2.2;return}}
        if(a.id==="pounce")moveEnemy(e,e.lockedFacing*235*dt,0);if(a.id==="spear")moveEnemy(e,e.lockedFacing*185*dt,0);if(a.id==="sideHop"||a.id==="backPowder")moveEnemy(e,-e.lockedFacing*(a.id==="sideHop"?280:210)*dt,0);
        if(a.role==="melee"&&attackDealsDamage(e.state,e.hitTargets.has(target.id),overlaps(enemyHitbox(e,a),playerHurtbox(target)))){e.hitTargets.add(target.id);hurtPlayer(target,a.damageRatio,e.x,a.knockback)}
        e.stateTimer-=dt;if(e.stateTimer<=0){e.cooldowns[a.id]=a.cooldown;e.state="recover";e.stateTimer=a.recover;e.currentAttack=null}return;
      }
      if(e.state==="recover"){e.stateTimer-=dt;if(e.stateTimer<=0){e.state="idle";e.stateTimer=.4+Math.random()*.2}return}
      e.stateTimer-=dt;if(e.stateTimer<=0){const attack=chooseAttack(e,target);if(attack){beginEnemyAttack(e,attack);return}e.stateTimer=.35}
      const preferred=e.kind==="spore"?420:110;if(distance>preferred){e.state="chase";const dx=e.facing*e.speed*dt;moveEnemy(e,dx,0)}else e.state="idle";
    };

    const updateProjectiles=(dt:number)=>{state.projectiles.forEach(p=>{if(p.life<=0)return;p.life-=dt;p.vy+=p.kind==="spore"?680*dt:0;const terrainHit=sweepProjectile(p,p.vx*dt,p.vy*dt,colliders(),p.kind==="spore");
      if(terrainHit){p.life=0;if(p.kind==="spore")spawnHazard("powder",p.x-55,110,1.2,p.damage,.18,false,p.owner);return}
      if(p.friendly){state.enemies.forEach(e=>{if(p.life>0&&!e.dead&&overlaps({x:p.x-p.radius,y:p.y-p.radius,w:p.radius*2,h:p.radius*2},enemyHurtbox(e))){damageEnemy(e,p.damage,14,p.x,65);p.life=0}})}
      else state.players.forEach(pl=>{if(p.life>0&&overlaps({x:p.x-p.radius,y:p.y-p.radius,w:p.radius*2,h:p.radius*2},playerHurtbox(pl))){hurtPlayer(pl,p.damage,p.x,100);p.life=0}})});state.projectiles=state.projectiles.filter(p=>p.life>0)};
    const updateHazards=(dt:number)=>{state.hazards.forEach(h=>{h.life-=dt;h.tick-=dt;if(h.tick<=0){h.tick=.5;state.players.forEach(p=>{if(p.hp>0&&overlaps(h,playerHurtbox(p))){hurtPlayer(p,h.damage,h.x+h.w/2,h.kind==="root"?70:30);if(h.slow)p.vx*=1-h.slow}})}});state.hazards=state.hazards.filter(h=>h.life>0)};
    const updateWorld=(dt:number)=>{
      state.time+=dt;if(state.hitStop>0){state.hitStop=Math.max(0,state.hitStop-dt);pressedRef.current.clear();return}state.shake=Math.max(0,state.shake-22*dt);state.banner=state.banner&&state.time%6<4?state.banner:"";state.players.forEach(p=>updatePlayer(p,dt));pressedRef.current.clear();touchRef.current.forEach(k=>{if(k.startsWith("tap:"))touchRef.current.delete(k)});
      const living=state.players.filter(p=>p.hp>0);if(!living.length){checkpointRef.current=state.checkpoint;setGameOver(true);saveProgress(state);return}const lead=Math.max(...living.map(p=>p.x));const zone=LEVEL_ZONES.find(z=>lead>=z.start&&lead<z.end)??LEVEL_ZONES[LEVEL_ZONES.length-1];if(zone.id!==state.zone){state.zone=zone.id;state.banner=zone.name}
      if(state.checkpoint<3300&&lead>3300){state.checkpoint=3300;checkpointRef.current=3300;state.banner="古树圣坛 · 检查点已激活";saveProgress(state)}
      const inside=state.players.filter(p=>p.hp>0&&p.x>ARENA_START).length;if(!state.bossSpawned&&inside>0&&inside<state.players.length)state.banner="等待队友进入BOSS区域";
      if(!state.bossSpawned&&inside===state.players.length&&state.players.every(p=>p.hp>0)){state.bossSpawned=true;state.gateClosed=true;state.enemies.push(makeEnemy("boss",5920,GROUND_Y,state.scale.hp,mode==="coop"));state.banner="森冠鹿王 · 格鲁姆"}
      state.enemies.forEach(e=>updateEnemy(e,dt));updateProjectiles(dt);updateHazards(dt);
      state.effects.forEach(e=>e.life-=dt);state.effects=state.effects.filter(e=>e.life>0);state.texts.forEach(t=>{t.life-=dt;t.y-=24*dt});state.texts=state.texts.filter(t=>t.life>0);state.loot.forEach(l=>l.life-=dt);state.loot=state.loot.filter(l=>l.life>0);
      const leftMost=Math.min(...living.map(p=>p.x)),rightMost=Math.max(...living.map(p=>p.x));state.camera=clamp((leftMost+rightMost)/2-WIDTH/2,0,WORLD_W-WIDTH);
    };

    const drawBackground=()=>{
      const sky=ctx.createLinearGradient(0,0,0,HEIGHT);sky.addColorStop(0,"#6ed7c6");sky.addColorStop(.6,"#2b8f83");sky.addColorStop(1,"#123d37");ctx.fillStyle=sky;ctx.fillRect(0,0,WIDTH,HEIGHT);
      if(stage.complete&&stage.naturalWidth){ctx.save();ctx.globalAlpha=.74;ctx.filter="blur(3px) saturate(.85)";const cropH=stage.naturalHeight*.56;const parallax=(state.camera*.055)%(WIDTH*.18);ctx.drawImage(stage,0,0,stage.naturalWidth,cropH,-parallax-45,-18,WIDTH+180,HEIGHT+42);ctx.restore()}
      const mist=ctx.createLinearGradient(0,240,0,HEIGHT);mist.addColorStop(0,"rgba(190,250,211,0)");mist.addColorStop(.72,"rgba(144,224,185,.18)");mist.addColorStop(1,"rgba(12,49,43,.28)");ctx.fillStyle=mist;ctx.fillRect(0,0,WIDTH,HEIGHT);
      const zone=LEVEL_ZONES.find(z=>z.id===state.zone);if(zone){ctx.fillStyle=zone.tint;ctx.fillRect(0,0,WIDTH,HEIGHT)}
      ctx.fillStyle="rgba(233,255,183,.72)";for(let i=0;i<24;i++){const x=(i*263-state.camera*.12)%1400;const y=85+(i*97)%390;const pulse=.7+.3*Math.sin(state.time*1.8+i);ctx.globalAlpha=pulse;ctx.beginPath();ctx.arc(x,y,1.3+(i%3),0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1;
    };
    const drawAtlasFrame=(image:HTMLImageElement,columns:number,rows:number,frame:number,x:number,y:number,w:number,h:number,facing:number,filter="none")=>{
      if(!image.complete||!image.naturalWidth)return false;const fw=image.naturalWidth/columns,fh=image.naturalHeight/rows;ctx.save();ctx.translate(x,y);ctx.scale(facing,1);ctx.filter=filter;ctx.drawImage(image,(frame%columns)*fw,Math.floor(frame/columns)*fh,fw,fh,-w/2,-h,w,h);ctx.restore();return true;
    };
    const drawShadow=(x:number,y:number,w:number,alpha=.25)=>{ctx.save();ctx.fillStyle=`rgba(4,20,18,${alpha})`;ctx.beginPath();ctx.ellipse(x,y,w/2,8,0,0,Math.PI*2);ctx.fill();ctx.restore()};
    const heroFrame=(p:Player)=>{
      if(p.hp<=0)return HERO_ATLAS.frames.dodge;if(p.hurtTimer>0)return HERO_ATLAS.frames.lightHit;if(p.dodgeTime>0)return HERO_ATLAS.frames.dodge;if(!p.grounded)return HERO_ATLAS.frames.jump;
      if(p.action==="running"||p.action==="skill1")return HERO_ATLAS.frames.thrust;if(p.action==="skill2")return HERO_ATLAS.frames.spin;if(p.action==="skill3")return p.activeFired?HERO_ATLAS.frames.lightHit:HERO_ATLAS.frames.heavyPrepare;if(p.action==="skill4")return p.activeFired?HERO_ATLAS.frames.heavyHit:HERO_ATLAS.frames.heavyPrepare;
      if(p.action==="basic"){const heavy=p.combo>=3;return p.activeFired?(heavy?HERO_ATLAS.frames.heavyHit:HERO_ATLAS.frames.lightHit):(heavy?HERO_ATLAS.frames.heavyPrepare:HERO_ATLAS.frames.lightPrepare)}
      if(Math.abs(p.vx)>18)return Math.floor(state.time*11)%2?HERO_ATLAS.frames.runA:HERO_ATLAS.frames.runB;return HERO_ATLAS.frames.idle;
    };
    const drawPlayer=(p:Player)=>{const x=p.x-state.camera+p.w/2,y=p.y+p.h;drawShadow(x,y-1,68,p.hp<=0?.12:.28);ctx.save();ctx.globalAlpha=p.invincible>0&&Math.floor(state.time*18)%2?.42:p.hp<=0?.52:1;const bob=p.grounded&&p.action==="none"?Math.sin(state.time*5+p.id)*1.8:0;const filter=p.hp<=0?"grayscale(.8) brightness(.7)":p.hurtTimer>0?"brightness(1.65) saturate(.4)":"drop-shadow(0 4px 2px rgba(3,22,18,.42))";drawAtlasFrame(hero,HERO_ATLAS.columns,HERO_ATLAS.rows,heroFrame(p),x,y+bob,HERO_ATLAS.drawWidth,HERO_ATLAS.drawHeight,p.facing,filter);ctx.restore();if(p.sprinting){ctx.strokeStyle=p.color;ctx.globalAlpha=.38;ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x-p.facing*16,y-42);ctx.quadraticCurveTo(x-p.facing*62,y-34+Math.sin(state.time*22)*5,x-p.facing*90,y-26);ctx.stroke();ctx.globalAlpha=1}};
    const enemyFrame=(e:Enemy)=>{if(e.kind==="spore")return e.hurtFlash>0?SPORE_ATLAS.frames.hurt:e.state==="prepare"?SPORE_ATLAS.frames.prepare:e.state==="active"?SPORE_ATLAS.frames.active:SPORE_ATLAS.frames.idle;const frames=ENEMY_ATLAS.frames[e.kind];return frames[(e.state==="prepare"||e.state==="active"||e.state==="stagger")?1:Math.floor(state.time*5+e.id)%2]};
    const drawTelegraph=(e:Enemy,x:number,y:number)=>{if(!e.currentAttack||e.state!=="prepare")return;const a=e.currentAttack,progress=clamp(1-e.stateTimer/a.prep,0,1),color=ATTACK_COLORS[a.role];ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=3+progress*3;ctx.globalAlpha=.17+.18*progress;const start=e.facing>0?x+e.w/2:x-e.w/2-a.range*.88;if(a.role==="melee"){ctx.beginPath();ctx.roundRect(start,GROUND_Y-24,a.range*.88,18,9);ctx.fill();ctx.globalAlpha=.85;for(let i=0;i<3;i++){const tx=start+(i+.5)*a.range*.29;ctx.beginPath();ctx.moveTo(tx,GROUND_Y-28);ctx.lineTo(tx+e.facing*13,GROUND_Y-16);ctx.stroke()}}else if(a.role==="ranged"){ctx.setLineDash([12,8]);ctx.beginPath();ctx.moveTo(e.facing>0?x+e.w/2:x-e.w/2,y-e.h*.45);ctx.lineTo((e.facing>0?x+e.w/2:x-e.w/2)+e.facing*a.range*.88,y-e.h*.45);ctx.stroke();ctx.setLineDash([])}else{ctx.beginPath();ctx.arc(x,y-e.h*.45,Math.max(e.w,e.h)*(.32+.22*progress),0,Math.PI*2);ctx.stroke()}ctx.globalAlpha=1;ctx.strokeStyle=color;ctx.beginPath();ctx.arc(x,y-e.h*.52,Math.max(28,e.w*.34),-Math.PI/2,-Math.PI/2+Math.PI*2*progress);ctx.stroke();ctx.fillStyle=color;ctx.font="700 13px sans-serif";ctx.textAlign="center";ctx.fillText(a.name,x,y-e.h-13);ctx.restore()};
    const drawEnemy=(e:Enemy)=>{const x=e.x-state.camera+e.w/2,y=e.y+e.h;const isSpore=e.kind==="spore";const dims=isSpore?SPORE_ATLAS.size:ENEMY_ATLAS.size[e.kind];const nativeFacing=(e.kind==="wolf"||e.kind==="beetle")?-e.facing:e.facing;drawShadow(x,y-1,dims[0]*.62,e.kind==="boss"?.38:.26);drawTelegraph(e,x,y);const image=isSpore?sporeArt:enemyArt;const filter=e.hurtFlash>0?"brightness(1.85) saturate(.25)":e.state==="stagger"?"brightness(1.2) saturate(.7)":"drop-shadow(0 5px 3px rgba(2,19,14,.48))";drawAtlasFrame(image,isSpore?SPORE_ATLAS.columns:ENEMY_ATLAS.columns,isSpore?SPORE_ATLAS.rows:ENEMY_ATLAS.rows,enemyFrame(e),x,y,dims[0],dims[1],nativeFacing,filter);if(e.kind==="boss"){const coreColor=e.phase===3?"#ff604f":e.phase===2?"#e277ff":"#c9f58b";ctx.save();ctx.shadowBlur=18;ctx.shadowColor=coreColor;ctx.fillStyle=coreColor;ctx.globalAlpha=e.state==="stagger"?.92:.45;ctx.beginPath();ctx.arc(x,y-dims[1]*.43,11+(e.state==="stagger"?5:0),0,Math.PI*2);ctx.fill();ctx.restore()}if(e.elite&&e.guardMax>0){const bw=Math.min(dims[0]*.84,230),bx=x-bw/2,by=y-dims[1]-8;ctx.fillStyle="rgba(9,24,21,.86)";ctx.fillRect(bx,by,bw,6);ctx.fillStyle=e.kind==="boss"?ATTACK_COLORS.weakness:ATTACK_COLORS.defense;ctx.fillRect(bx,by,bw*clamp(e.guard/e.guardMax,0,1),6)}};
    const drawLevelGeometry=(c:Collider&{visual?:string})=>{if(!c.visual||c.visual==="none"||c.x+c.w<state.camera-80||c.x>state.camera+WIDTH+80)return;const x=c.x-state.camera;if(c.visual==="ground"){const soil=ctx.createLinearGradient(0,c.y,0,HEIGHT);soil.addColorStop(0,"#29432d");soil.addColorStop(.22,"#172d25");soil.addColorStop(1,"#0c201d");ctx.fillStyle=soil;ctx.fillRect(x,c.y,c.w,c.h);ctx.fillStyle="#8fbd43";ctx.fillRect(x,c.y,c.w,7);ctx.fillStyle="#d1e66d";for(let px=Math.max(0,x);px<Math.min(WIDTH,x+c.w);px+=29){ctx.fillRect(px,c.y-2-(px%3),2,4)}}else if(c.visual==="moss-platform"){ctx.fillStyle="#243b34";ctx.strokeStyle="#132923";ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(x,c.y,c.w,c.h+18,7);ctx.fill();ctx.stroke();ctx.fillStyle="#6f9d38";ctx.beginPath();ctx.roundRect(x-2,c.y-4,c.w+4,10,6);ctx.fill();ctx.strokeStyle="rgba(177,218,91,.7)";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,c.y);ctx.lineTo(x+c.w,c.y);ctx.stroke();for(let px=x+22;px<x+c.w;px+=48){ctx.fillStyle="rgba(12,30,25,.55)";ctx.fillRect(px,c.y+7,3,15)}}else if(c.visual==="ruin-wall"){ctx.fillStyle="#526257";ctx.strokeStyle="#263b32";ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(x,c.y,c.w,c.h,6);ctx.fill();ctx.stroke();ctx.strokeStyle="#778872";ctx.lineWidth=2;for(let yy=c.y+18;yy<c.y+c.h;yy+=22){ctx.beginPath();ctx.moveTo(x+4,yy);ctx.lineTo(x+c.w-4,yy);ctx.stroke()}ctx.fillStyle="#85a844";ctx.fillRect(x-2,c.y-4,c.w+4,8)}};
    const drawHazard=(h:Hazard)=>{const x=h.x-state.camera,center=x+h.w/2,pulse=.72+.18*Math.sin(state.time*18);ctx.save();if(h.kind==="vine"){ctx.fillStyle=`rgba(183,55,105,${.18+.12*pulse})`;ctx.strokeStyle="#ff5d90";ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(center,h.y+9,h.w/2,10,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle="#8bcf46";ctx.lineWidth=6;for(let i=0;i<4;i++){const vx=x+12+i*h.w/3;ctx.beginPath();ctx.moveTo(vx,h.y+8);ctx.quadraticCurveTo(vx-10,h.y-18-pulse*18,vx+3,h.y-42-pulse*20);ctx.stroke()}}else if(h.kind==="root"){const age=1.55-h.life;for(let i=0;i<3;i++){const t=clamp((age-i*.5)/.5,0,1);if(t>0&&t<1){ctx.strokeStyle=`rgba(255,91,61,${1-t})`;ctx.lineWidth=8-4*t;ctx.beginPath();ctx.ellipse(center,GROUND_Y-3,h.w*.5*t,18+22*t,0,0,Math.PI*2);ctx.stroke()}}}else if(h.kind==="wave"){ctx.strokeStyle="#ff9148";ctx.fillStyle="rgba(255,102,45,.18)";ctx.lineWidth=4;ctx.beginPath();ctx.ellipse(center,h.y+8,h.w/2,13,0,0,Math.PI*2);ctx.fill();ctx.stroke();for(let i=0;i<6;i++){const wx=x+(i+.5)*h.w/6;ctx.beginPath();ctx.moveTo(wx-9,h.y+10);ctx.lineTo(wx,h.y-10-pulse*10);ctx.lineTo(wx+9,h.y+10);ctx.stroke()}}else{const color=h.kind==="gel"?"#63d48c":"#bf5fe1";ctx.fillStyle=color;ctx.globalAlpha=.18+.1*pulse;ctx.beginPath();ctx.ellipse(center,h.y+8,h.w/2,12,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=.55;for(let i=0;i<7;i++){ctx.beginPath();ctx.arc(x+10+(i*31)%Math.max(20,h.w-18),h.y-5-(i%3)*8,3+(i%2)*2,0,Math.PI*2);ctx.fill()}}ctx.restore()};
    const drawEffect=(e:Effect)=>{const t=1-e.life/e.maxLife,x=e.x-state.camera;ctx.save();ctx.globalAlpha=clamp(e.life/e.maxLife,0,1);ctx.strokeStyle=e.color;ctx.fillStyle=e.color;if(e.kind==="slash"){ctx.lineWidth=11*(1-t)+3;ctx.shadowBlur=12;ctx.shadowColor=e.color;ctx.beginPath();ctx.arc(x,e.y,e.size*(.72+.3*t),-.86,.86);ctx.stroke();ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,e.y,e.size*(.54+.3*t),-.72,.72);ctx.stroke()}else if(e.kind==="hit"){ctx.lineWidth=4;for(let i=0;i<8;i++){const a=i*Math.PI/4,len=e.size*(.35+.55*t);ctx.beginPath();ctx.moveTo(x+Math.cos(a)*8,e.y+Math.sin(a)*8);ctx.lineTo(x+Math.cos(a)*len,e.y+Math.sin(a)*len);ctx.stroke()}}else{ctx.lineWidth=e.kind==="guard"?7:5;ctx.beginPath();ctx.arc(x,e.y,e.size*(.45+.55*t),0,Math.PI*2);ctx.stroke();if(e.kind==="burst"){ctx.globalAlpha*=.25;ctx.beginPath();ctx.arc(x,e.y,e.size*(.25+.35*t),0,Math.PI*2);ctx.fill()}}ctx.restore()};
    const drawWorld=()=>{ctx.save();const sx=state.shake?Math.sin(state.time*70)*state.shake:0;ctx.translate(sx,0);LEVEL_COLLIDERS.forEach(drawLevelGeometry);
      if(state.gateClosed){const gx=5110-state.camera;ctx.strokeStyle="#563825";ctx.lineWidth=13;for(let i=0;i<4;i++){ctx.beginPath();ctx.moveTo(gx+i*10,-20);ctx.bezierCurveTo(gx-25+i*12,160,gx+35-i*8,350,gx+i*9,GROUND_Y);ctx.stroke()}ctx.strokeStyle="#b58d48";ctx.lineWidth=3;for(let y=70;y<GROUND_Y;y+=65){ctx.beginPath();ctx.moveTo(gx-10,y);ctx.lineTo(gx+42,y+18);ctx.stroke()}}
      state.hazards.forEach(drawHazard);state.loot.forEach(l=>{const color=l.kind==="xp"?"#85edff":l.kind==="gear"?"#ffd45d":l.kind==="hp"?"#ff7d77":"#76bfff";ctx.save();ctx.fillStyle=color;ctx.shadowBlur=14;ctx.shadowColor=color;ctx.translate(l.x-state.camera,l.y+Math.sin(state.time*5+l.id)*4);ctx.rotate(state.time*.7);ctx.beginPath();if(l.kind==="gear")ctx.roundRect(-8,-8,16,16,3);else ctx.arc(0,0,8,0,Math.PI*2);ctx.fill();ctx.restore()});
      state.enemies.forEach(e=>{if(!e.dead)drawEnemy(e)});state.players.forEach(drawPlayer);
      state.projectiles.forEach(p=>{const x=p.x-state.camera;ctx.save();ctx.strokeStyle=p.color;ctx.globalAlpha=.42;ctx.lineWidth=Math.max(4,p.radius*.7);ctx.beginPath();ctx.moveTo(x-p.vx*.045,p.y-p.vy*.045);ctx.lineTo(x,p.y);ctx.stroke();ctx.globalAlpha=1;ctx.fillStyle=p.color;ctx.shadowBlur=18;ctx.shadowColor=p.color;ctx.beginPath();if(p.kind==="sword"){ctx.translate(x,p.y);ctx.rotate(Math.atan2(p.vy,p.vx));ctx.ellipse(0,0,p.radius*1.6,p.radius*.45,0,0,Math.PI*2)}else ctx.arc(x,p.y,p.radius,0,Math.PI*2);ctx.fill();ctx.restore()});
      state.effects.forEach(drawEffect);state.texts.forEach(t=>{ctx.save();ctx.globalAlpha=t.life;ctx.fillStyle=t.color;ctx.strokeStyle="rgba(12,24,20,.85)";ctx.lineWidth=4;ctx.font="bold 18px sans-serif";ctx.strokeText(t.text,t.x-state.camera,t.y);ctx.fillText(t.text,t.x-state.camera,t.y);ctx.restore()});
      if(DEBUG_COLLISION){ctx.lineWidth=2;colliders().forEach(c=>{ctx.strokeStyle=c.kind==="OneWay"?"#4eefff":c.kind==="Trigger"?"#fff15c":c.kind==="BossGate"?"#ff4f5e":"#52ff77";ctx.strokeRect(c.x-state.camera,c.y,c.w,c.h)});state.players.forEach(p=>{const body=playerBody(p),hurt=playerHurtbox(p);ctx.strokeStyle="#fff";ctx.strokeRect(body.x-state.camera,body.y,body.w,body.h);ctx.strokeStyle="#4eefff";ctx.strokeRect(hurt.x-state.camera,hurt.y,hurt.w,hurt.h);ctx.fillStyle="#00ff8c";ctx.fillRect(p.safeX-state.camera,p.safeY+p.h-3,6,6);ctx.strokeStyle="#65c9ee";ctx.beginPath();p.trace.forEach((q,i)=>i?ctx.lineTo(q.x-state.camera+p.w/2,q.y+p.h/2):ctx.moveTo(q.x-state.camera+p.w/2,q.y+p.h/2));ctx.stroke()});state.enemies.forEach(e=>{if(!e.dead){const body=enemyBody(e),hurt=enemyHurtbox(e);ctx.strokeStyle="#ffac55";ctx.strokeRect(body.x-state.camera,body.y,body.w,body.h);ctx.strokeStyle="#ffe14e";ctx.strokeRect(hurt.x-state.camera,hurt.y,hurt.w,hurt.h);if(e.currentAttack&&e.state==="active"){const b=enemyHitbox(e,e.currentAttack);ctx.strokeStyle="#ff355e";ctx.strokeRect(b.x-state.camera,b.y,b.w,b.h)}}})}
      ctx.restore();if(state.banner){ctx.save();ctx.fillStyle="rgba(12,29,25,.84)";ctx.strokeStyle="rgba(224,198,111,.55)";ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(WIDTH/2-220,92,440,48,18);ctx.fill();ctx.stroke();ctx.fillStyle="#fff1bb";ctx.font="bold 22px sans-serif";ctx.textAlign="center";ctx.fillText(state.banner,WIDTH/2,124);ctx.restore()}};
    const render=()=>{ctx.clearRect(0,0,WIDTH,HEIGHT);drawBackground();drawWorld()};
    const loop=(now:number)=>{if(stopped)return;const frame=Math.min(.066,(now-last)/1000);last=now;acc+=frame;const flags=flagsRef.current;if(!flags.paused&&!flags.intro&&!flags.gameOver&&!flags.victory){let steps=0;while(acc>=FIXED_STEP&&steps<MAX_CATCH_UP_STEPS){updateWorld(FIXED_STEP);acc-=FIXED_STEP;steps++}if(steps===MAX_CATCH_UP_STEPS)acc=0}else acc=0;render();hudClock+=frame;if(hudClock>.08){hudClock=0;const boss=state.enemies.find(e=>e.kind==="boss"&&!e.dead);setHud({players:state.players.map(p=>({...p})),boss:boss?{hp:boss.hp,maxHp:boss.maxHp,phase:boss.phase,guard:boss.guard,guardMax:boss.guardMax,state:boss.state}:null,progress:clamp(Math.max(...state.players.map(p=>p.x))/5920,0,1),banner:state.banner,debug:DEBUG_COLLISION})}raf=requestAnimationFrame(loop)};
    raf=requestAnimationFrame(loop);return()=>{stopped=true;cancelAnimationFrame(raf)};
  },[createState,mode,playSfx,runId,saveProgress,tone]);

  const restart=()=>{setGameOver(false);setVictory(false);setIntro(false);setRunId(v=>v+1)};
  const touchButton=(action:string,label:string,code:string,hold=false)=><button onPointerDown={e=>{e.preventDefault();if(hold)touchRef.current.add(code);else touchRef.current.add(`tap:${code}`)}} onPointerUp={()=>touchRef.current.delete(code)} onPointerCancel={()=>touchRef.current.delete(code)}>{label}</button>;
  return <main className="game-shell">
    <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} className="game-canvas" aria-label="勇者大冒险游戏画面"/>
    {hud&&<div className="game-hud"><div className="player-huds">{hud.players.map(p=><div className="player-hud" key={p.id}><div className="portrait" style={{borderColor:p.color}}>P{p.id+1}</div><div className="bars"><div className="hud-name"><strong>{p.name}</strong><span>Lv.{p.level}</span></div><div className="bar hp"><i style={{width:`${Math.max(0,p.hp/p.maxHp*100)}%`}}/><b>{Math.ceil(Math.max(0,p.hp))}/{p.maxHp}</b></div><div className="bar mp"><i style={{width:`${p.mp/p.maxMp*100}%`}}/><b>{Math.ceil(p.mp)}/{p.maxMp}</b></div><div className="xp-line"><i style={{width:`${p.level>=5?100:p.xp/XP_NEED(p.level)*100}%`}}/></div></div></div>)}</div>
      <div className="chapter-progress"><span>营地</span><i><b style={{width:`${hud.progress*100}%`}}/></i><span>森冠</span></div>
      {hud.boss&&<div className="boss-bar"><span>森冠鹿王 · 格鲁姆</span><i><b style={{width:`${Math.max(0,hud.boss.hp/hud.boss.maxHp*100)}%`}}/></i><small>阶段 {hud.boss.phase} · 失衡 {Math.floor(hud.boss.guard)}/{hud.boss.guardMax}</small></div>}
      <div className="combat-rack"><div className="module-chip"><kbd>J</kbd><span>基础剑术 · {hud.players[0].sprinting?"冲刺跑动":"四段连击"}</span></div><div className="rack-slots">
        <div className="rack-slot basic"><kbd>J</kbd><strong>斩</strong><small>{hud.players[0].combo?`${hud.players[0].combo}段`:"连击"}</small></div>{PLAYER_SKILLS.map((s,i)=><div className={`rack-slot ${i===2?"blue":i===1?"mint":"gold"}`} key={s.id}><i style={{height:`${clamp(hud.players[0].skillTimers[i]/s.cooldown,0,1)*100}%`}}/><kbd>{i+1}</kbd><strong>{s.name.slice(0,1)}</strong><small>{hud.players[0].skillTimers[i]>0?hud.players[0].skillTimers[i].toFixed(1):`${s.mp} MP`}</small></div>)}
        <div className="rack-slot dodge"><i style={{height:`${clamp(hud.players[0].dodgeTimer/1.8,0,1)*100}%`}}/><kbd>{settings.controls==="classic"?"⇧":"K"}</kbd><strong>闪</strong><small>{hud.players[0].dodgeTimer>0?hud.players[0].dodgeTimer.toFixed(1):"就绪"}</small></div><div className="quick-potions"><span className="hp-vial"><kbd>Q</kbd> ×{hud.players[0].hpPotions}</span><span className="mp-vial"><kbd>E</kbd> ×{hud.players[0].mpPotions}</span></div></div></div><button className="pause-button" onClick={onSettings}>Ⅱ</button>{hud.debug&&<div style={{position:"absolute",right:18,bottom:18,color:"#79ffc1",fontSize:12}}>碰撞调试层 · 60Hz / 4px子步</div>}</div>}
    {intro&&<div className="story-overlay"><section><p className="eyebrow">第一章 · v3.2</p><h1>晨曦低语森林</h1><p>以单一剑术掌握攻击、闪避和冲刺节奏，穿过古代遗迹，迎战森冠鹿王。</p><div className="control-guide"><span><kbd>A D</kbd>移动/双击冲刺</span><span><kbd>{settings.controls==="classic"?"K":"W"}</kbd>二段跳</span><span><kbd>J</kbd>基础剑术/冲锋突刺</span><span><kbd>1–4</kbd>主动技能</span><span><kbd>{settings.controls==="classic"?"Shift":"K"}</kbd>闪避</span><span><kbd>S</kbd>拾取</span><span><kbd>Q / E</kbd>生命 / 魔力药水</span></div><button className="primary" onClick={()=>{setIntro(false);tone(420,.2,"sine")}}>开始冒险</button></section></div>}
    {help&&!intro&&!gameOver&&!victory&&<div className="help-toast">双击 A/D 冲刺，冲刺中按 J 突刺；Q/E 使用药水。红橙近战、紫红远程、黄铜防御、黄绿弱点。<button onClick={()=>setHelp(false)}>知道了</button></div>}
    {gameOver&&<div className="story-overlay"><section><p className="eyebrow warning">冒险暂停</p><h1>勇者倒下了</h1><p>等级、装备和检查点已经保留。</p><button className="primary" onClick={restart}>从检查点重试</button><button className="text-button" onClick={onExit}>返回主菜单</button></section></div>}
    {victory&&<div className="story-overlay victory"><section><p className="eyebrow">森林重现晨光</p><h1>第一章完成</h1><p>森冠鹿王恢复了神智，第一章进度已自动保存。</p><button className="primary" onClick={onExit}>返回主菜单</button></section></div>}
    <div className="touch-controls"><div className="touch-move">{touchButton("left","◀","KeyA",true)}{touchButton("right","▶","KeyD",true)}</div><div className="touch-actions">{touchButton("pickup","拾","KeyS",true)}{touchButton("skill","技","Digit1")}{touchButton("dodge","闪","KeyK")}{touchButton("attack","斩","KeyJ")}{touchButton("jump","跳",settings.controls==="classic"?"KeyK":"KeyW")}</div></div>
    {settingsOpen&&<><SettingsModal settings={settings} update={updateSettings} close={closeSettings}/><button className="exit-in-settings" onClick={onExit}>保存并返回主菜单</button></>}
  </main>;
}
