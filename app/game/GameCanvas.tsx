"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SettingsModal, { type GameSettings as Settings } from "../components/SettingsModal";

export type GameMode = "single" | "coop";
export type Difficulty = "easy" | "normal" | "hard";

type PlayerSave = { level: number; xp: number; maxHp: number; maxMp: number; attack: number; defense: number; crit: number; gearScore: number };
export type SaveData = { version: 1; timestamp: number; mode: GameMode; difficulty: Difficulty; cleared: boolean; player1: PlayerSave; player2?: PlayerSave };
type Player = PlayerSave & {
  id: number; x: number; y: number; vx: number; vy: number; w: number; h: number; hp: number; mp: number; facing: number;
  grounded: boolean; jumps: number; attackTimer: number; skillTimers: number[]; dodgeTimer: number; invincible: number; hurtTimer: number;
  shield: number; hpPotions: number; mpPotions: number; combo: number; comboTimer: number; name: string; color: string;
};

type EnemyKind = "slime" | "wolf" | "spore" | "beetle" | "elite" | "boss";
type Enemy = { id: number; kind: EnemyKind; x: number; y: number; vx: number; vy: number; w: number; h: number; hp: number; maxHp: number; attack: number; speed: number; cooldown: number; hurt: number; facing: number; dead: boolean; phase: number; homeX: number; elite: boolean; };
type Projectile = { x: number; y: number; vx: number; vy: number; radius: number; damage: number; friendly: boolean; color: string; life: number; owner?: number; };
type Loot = { x: number; y: number; vy: number; kind: "hp" | "mp" | "gear"; quality: number; life: number };
type Effect = { x: number; y: number; life: number; maxLife: number; kind: "slash" | "hit" | "level" | "heal" | "dodge" | "burst"; color: string; size: number };
type Platform = { x: number; y: number; w: number; h: number };
type FloatingText = { x: number; y: number; text: string; color: string; life: number };

const WIDTH = 1280;
const HEIGHT = 720;
const WORLD_W = 6200;
const GROUND_Y = 580;
const XP_NEED = (level: number) => 80 + 20 * (level - 1);
const difficultyScale = { easy: { hp: .78, damage: .72, loot: .9 }, normal: { hp: 1, damage: 1, loot: 1 }, hard: { hp: 1.25, damage: 1.15, loot: 1.15 } };

const platforms: Platform[] = [
  { x: 0, y: GROUND_Y, w: 1120, h: 160 }, { x: 1200, y: GROUND_Y, w: 920, h: 160 }, { x: 2180, y: GROUND_Y, w: 1040, h: 160 },
  { x: 3290, y: GROUND_Y, w: 930, h: 160 }, { x: 4300, y: GROUND_Y, w: 1900, h: 160 },
  { x: 640, y: 450, w: 230, h: 22 }, { x: 1360, y: 420, w: 260, h: 22 }, { x: 1840, y: 475, w: 190, h: 22 },
  { x: 2400, y: 410, w: 260, h: 22 }, { x: 2850, y: 460, w: 220, h: 22 }, { x: 3440, y: 430, w: 230, h: 22 },
  { x: 3820, y: 360, w: 210, h: 22 }, { x: 4470, y: 460, w: 220, h: 22 },
];

const spawnPlan: { kind: EnemyKind; x: number; y?: number }[] = [
  { kind: "slime", x: 650 }, { kind: "slime", x: 940 }, { kind: "wolf", x: 1380 }, { kind: "spore", x: 1580, y: 376 },
  { kind: "slime", x: 1900 }, { kind: "beetle", x: 2320 }, { kind: "wolf", x: 2700 }, { kind: "spore", x: 2940, y: 416 },
  { kind: "elite", x: 3500 }, { kind: "slime", x: 4020 }, { kind: "wolf", x: 4440 }, { kind: "spore", x: 4680, y: 416 },
];

function makePlayer(id: number, saved?: PlayerSave): Player {
  const base = saved ?? { level: 1, xp: 0, maxHp: 120, maxMp: 80, attack: 18, defense: 8, crit: 5, gearScore: 0 };
  return { ...base, id, x: 150 + id * 60, y: 480, vx: 0, vy: 0, w: 42, h: 68, hp: base.maxHp, mp: base.maxMp, facing: 1, grounded: false, jumps: 0, attackTimer: 0, skillTimers: [0,0,0], dodgeTimer: 0, invincible: 0, hurtTimer: 0, shield: 0, hpPotions: 2, mpPotions: 2, combo: 0, comboTimer: 0, name: id === 0 ? "晨星勇者" : "苍蓝勇者", color: id === 0 ? "#f4bd58" : "#65c9ee" };
}

function makeEnemy(kind: EnemyKind, x: number, y = GROUND_Y): Enemy {
  const table: Record<EnemyKind, [number, number, number, number, number]> = {
    slime: [42, 16, 55, 44, 7], wolf: [70, 26, 64, 48, 10], spore: [55, 14, 50, 56, 9], beetle: [100, 12, 64, 52, 12], elite: [330, 38, 82, 92, 16], boss: [1500, 28, 145, 160, 20],
  };
  const [hp, speed, w, h, attack] = table[kind];
  return { id: Math.random(), kind, x, y: y - h, vx: 0, vy: 0, w, h, hp, maxHp: hp, attack, speed, cooldown: Math.random(), hurt: 0, facing: -1, dead: false, phase: 1, homeX: x, elite: kind === "elite" || kind === "boss" };
}

function rectsOverlap(a: {x:number;y:number;w:number;h:number}, b: {x:number;y:number;w:number;h:number}) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }

export default function GameCanvas({ mode, difficulty, initialSave, settings, onSettings, onSave, onExit, settingsOpen, closeSettings, updateSettings }: {
  mode: GameMode; difficulty: Difficulty; initialSave: SaveData | null; settings: Settings; onSettings: () => void; onSave: (save: SaveData) => void; onExit: () => void;
  settingsOpen: boolean; closeSettings: () => void; updateSettings: (value: Settings) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<any>(null);
  const settingsRef = useRef(settings);
  const [hud, setHud] = useState<any>(null);
  const [paused, setPaused] = useState(false);
  const [intro, setIntro] = useState(true);
  const [gameOver, setGameOver] = useState(false);
  const [victory, setVictory] = useState(false);
  const [help, setHelp] = useState(true);
  const [runId, setRunId] = useState(0);
  const keysRef = useRef<Set<string>>(new Set());
  const touchRef = useRef<Set<string>>(new Set());
  const audioRef = useRef<AudioContext | null>(null);
  const musicTimer = useRef<number | null>(null);
  const initialSaveRef = useRef(initialSave);
  const flagsRef = useRef({ paused, intro, gameOver, victory, settingsOpen });

  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { flagsRef.current = { paused, intro, gameOver, victory, settingsOpen }; }, [paused, intro, gameOver, victory, settingsOpen]);

  const tone = useCallback((frequency: number, duration = .08, type: OscillatorType = "square") => {
    const cfg = settingsRef.current;
    if (!cfg.soundVolume) return;
    try {
      const ctx = audioRef.current ?? new AudioContext(); audioRef.current = ctx;
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = type; osc.frequency.value = frequency; gain.gain.value = cfg.soundVolume / 100 * .045;
      osc.connect(gain); gain.connect(ctx.destination); osc.start(); gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + duration); osc.stop(ctx.currentTime + duration);
    } catch { /* Audio is optional. */ }
  }, []);

  useEffect(() => {
    if (!settings.music || paused || intro || gameOver || victory) { if (musicTimer.current) window.clearInterval(musicTimer.current); musicTimer.current = null; return; }
    let note = 0; const notes = [196, 246.94, 293.66, 246.94, 220, 261.63, 329.63, 293.66];
    musicTimer.current = window.setInterval(() => { if (settingsRef.current.music) tone(notes[note++ % notes.length], .45, "sine"); }, 520);
    return () => { if (musicTimer.current) window.clearInterval(musicTimer.current); musicTimer.current = null; };
  }, [settings.music, paused, intro, gameOver, victory, tone]);

  const createState = useCallback(() => {
    const scale = difficultyScale[difficulty];
    const enemies = spawnPlan.map(s => makeEnemy(s.kind, s.x, s.y));
    enemies.forEach((e: Enemy) => { e.hp *= scale.hp; e.maxHp = e.hp; e.attack *= scale.damage; });
    const p1save = initialSaveRef.current?.player1;
    const p2save = initialSaveRef.current?.player2;
    const players = [makePlayer(0, p1save)]; if (mode === "coop") players.push(makePlayer(1, p2save));
    return { players, enemies, projectiles: [] as Projectile[], loot: [] as Loot[], effects: [] as Effect[], texts: [] as FloatingText[], camera: 0, time: 0, bossSpawned: false, bossDead: false, checkpoint: 120, respawnCount: 0, shake: 0, banner: "晨曦低语森林", lastSave: 0, scale };
  }, [difficulty, mode]);

  const saveProgress = useCallback((state: any, cleared = false) => {
    const pack = (p: Player): PlayerSave => ({ level: p.level, xp: p.xp, maxHp: p.maxHp, maxMp: p.maxMp, attack: p.attack, defense: p.defense, crit: p.crit, gearScore: p.gearScore });
    onSave({ version: 1, timestamp: Date.now(), mode, difficulty, cleared: cleared || Boolean(initialSaveRef.current?.cleared), player1: pack(state.players[0]), player2: state.players[1] ? pack(state.players[1]) : undefined });
  }, [difficulty, mode, onSave]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => { keysRef.current.add(e.code); if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code)) e.preventDefault(); if (e.code === "Escape" && !intro && !gameOver && !victory) { setPaused(v => !v); onSettings(); } };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [gameOver, intro, onSettings, victory]);

  useEffect(() => { if (settingsOpen) setPaused(true); else if (!intro && !gameOver && !victory) setPaused(false); }, [settingsOpen, intro, gameOver, victory]);

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const state = createState(); stateRef.current = state;
    let raf = 0; let last = performance.now(); let hudClock = 0; let stopped = false;

    const damagePlayer = (p: Player, amount: number, sourceX: number) => {
      if (p.invincible > 0 || p.hp <= 0) return;
      const reduced = Math.max(1, amount * (100 / (100 + p.defense * 3)));
      let damage = reduced;
      if (p.shield > 0) { const blocked = Math.min(p.shield, damage); p.shield -= blocked; damage -= blocked; }
      p.hp -= damage; p.hurtTimer = .32; p.invincible = .65; p.vx = p.x < sourceX ? -240 : 240; p.vy = -190;
      state.effects.push({ x: p.x + p.w/2, y: p.y + 25, life: .35, maxLife: .35, kind: "hit", color: "#ff766f", size: 36 });
      state.texts.push({ x: p.x, y: p.y, text: `-${Math.ceil(damage)}`, color: "#ff8a7d", life: .9 }); state.shake = 7; tone(105, .16, "sawtooth");
    };

    const damageEnemy = (e: Enemy, amount: number, crit: boolean, hitX: number) => {
      if (e.dead) return; e.hp -= amount; e.hurt = .18; e.vx += hitX < e.x ? 90 : -90;
      state.effects.push({ x: e.x + e.w/2, y: e.y + e.h/2, life: .25, maxLife: .25, kind: "hit", color: crit ? "#ffe16b" : "#fff0c0", size: crit ? 42 : 26 });
      state.texts.push({ x: e.x + e.w/2, y: e.y, text: `${crit ? "暴击 " : ""}${Math.ceil(amount)}`, color: crit ? "#ffe16b" : "#ffffff", life: .8 });
      if (e.hp <= 0) {
        e.dead = true; state.shake = e.kind === "boss" ? 14 : 4; tone(e.kind === "boss" ? 70 : 150, .3, "sawtooth");
        const xp = e.kind === "boss" ? 270 : e.kind === "elite" ? 60 : e.kind === "wolf" ? 14 : 10;
        state.players.forEach((p: Player) => gainXp(p, xp));
        dropLoot(e);
        if (e.kind === "boss") { state.bossDead = true; setVictory(true); saveProgress(state, true); }
      }
    };

    const gainXp = (p: Player, amount: number) => {
      p.xp += amount;
      while (p.level < 5 && p.xp >= XP_NEED(p.level)) {
        p.xp -= XP_NEED(p.level); p.level++; p.maxHp += 14; p.maxMp += 6; p.attack += 2.5; p.defense += 1.4; p.crit += .35; p.hp = p.maxHp; p.mp = p.maxMp;
        state.effects.push({ x: p.x + p.w/2, y: p.y + p.h/2, life: 1.2, maxLife: 1.2, kind: "level", color: "#ffe07b", size: 80 });
        state.texts.push({ x: p.x, y: p.y - 15, text: `升级！Lv.${p.level}`, color: "#ffe07b", life: 1.5 }); tone(620, .35, "sine");
        saveProgress(state);
      }
      if (p.level >= 5) p.xp = 0;
    };

    const dropLoot = (e: Enemy) => {
      const rolls = e.kind === "boss" ? 3 : e.kind === "elite" ? 2 : 1;
      for (let i=0;i<rolls;i++) {
        const r = Math.random(); let kind: Loot["kind"] | null = null; let quality = 0;
        if (e.kind === "boss") { kind = i === 0 ? "gear" : r < .45 ? "hp" : r < .75 ? "mp" : "gear"; quality = Math.random() < .32 ? 3 : 2; }
        else if (e.kind === "elite" && r < .55) { kind = r < .28 ? "gear" : r < .42 ? "hp" : "mp"; quality = Math.random() < .22 ? 3 : 2; }
        else if (!e.elite && r < .22) { kind = r < .08 ? "gear" : r < .15 ? "hp" : "mp"; quality = Math.random() < .2 ? 2 : 1; }
        if (kind) state.loot.push({ x: e.x + e.w/2 + i*22, y: e.y, vy: -160-Math.random()*60, kind, quality, life: 25 });
      }
    };

    const attack = (p: Player, special = 0) => {
      if (special === 0) {
        if (p.attackTimer > 0) return; p.attackTimer = .3; p.combo = p.comboTimer > 0 ? (p.combo % 3) + 1 : 1; p.comboTimer = .65;
        const range = 72 + (p.combo === 3 ? 22 : 0); const hitbox = { x: p.facing > 0 ? p.x + p.w - 4 : p.x - range + 4, y: p.y + 8, w: range, h: p.h - 12 };
        state.effects.push({ x: p.facing > 0 ? p.x+p.w+25 : p.x-25, y: p.y+32, life: .18, maxLife: .18, kind: "slash", color: p.color, size: 60 });
        state.enemies.forEach((e: Enemy) => { if (!e.dead && rectsOverlap(hitbox,e)) { const crit = Math.random()*100 < p.crit; damageEnemy(e, p.attack*(p.combo===3?1.25:.78)*(crit?1.6:1), crit, p.x); } });
        tone(260 + p.combo*45, .07);
      } else if (special === 1 && p.skillTimers[0] <= 0 && p.mp >= 12) {
        p.mp -= 12; p.skillTimers[0] = 4; state.projectiles.push({ x:p.x+p.w/2, y:p.y+28, vx:p.facing*600, vy:0, radius:22, damage:p.attack*1.5, friendly:true, color:p.color, life:1.2, owner:p.id });
        state.effects.push({x:p.x+p.w/2,y:p.y+30,life:.35,maxLife:.35,kind:"burst",color:p.color,size:55}); tone(440,.18,"triangle");
      } else if (special === 2 && p.skillTimers[1] <= 0 && p.mp >= 24) {
        p.mp -= 24; p.skillTimers[1] = 9; state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:.65,maxLife:.65,kind:"burst",color:"#98f1dd",size:135});
        state.enemies.forEach((e: Enemy)=>{const dx=e.x+e.w/2-(p.x+p.w/2),dy=e.y+e.h/2-(p.y+p.h/2);if(!e.dead&&Math.hypot(dx,dy)<150)damageEnemy(e,p.attack*2.1,false,p.x)}); tone(330,.4,"sawtooth");
      } else if (special === 3 && p.skillTimers[2] <= 0 && p.mp >= 28) {
        p.mp -= 28; p.skillTimers[2] = 14; p.shield = p.maxHp*.18; state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:1,maxLife:1,kind:"level",color:"#80dfff",size:88}); tone(520,.35,"sine");
      }
    };

    const updatePlayer = (p: Player, dt: number) => {
      const keys = keysRef.current, touch = touchRef.current; const isP1 = p.id===0;
      const left = keys.has(isP1?"KeyA":"ArrowLeft") || (isP1 && touch.has("left"));
      const right = keys.has(isP1?"KeyD":"ArrowRight") || (isP1 && touch.has("right"));
      const jump = keys.has(isP1?"KeyW":"ArrowUp") || keys.has(isP1?"Space":"Numpad2") || (isP1 && touch.has("jump"));
      const basic = keys.has(isP1?"KeyJ":"Numpad1") || keys.has(!isP1?"KeyB":"F24") || (isP1 && touch.has("attack"));
      const dodge = keys.has(isP1?"KeyK":"Numpad3") || keys.has(!isP1?"KeyN":"F24") || (isP1 && touch.has("dodge"));
      const s1 = keys.has(isP1?"KeyU":"Numpad4") || (isP1 && touch.has("skill1"));
      const s2 = keys.has(isP1?"KeyI":"Numpad5") || (isP1 && touch.has("skill2"));
      const s3 = keys.has(isP1?"KeyO":"Numpad6") || (isP1 && touch.has("skill3"));
      if (p.hp<=0) return;
      p.attackTimer-=dt;p.dodgeTimer-=dt;p.invincible-=dt;p.hurtTimer-=dt;p.comboTimer-=dt;p.skillTimers=p.skillTimers.map(v=>v-dt);p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.01*dt);
      if (p.hurtTimer<=0) { const accel=left?-1:right?1:0; if(accel){p.vx=accel*(p.invincible>0&&p.dodgeTimer>2.7?480:230);p.facing=accel}else p.vx*=Math.pow(.001,dt); }
      if (dodge && p.dodgeTimer<=0) { p.dodgeTimer=3.2;p.invincible=.32;p.vx=p.facing*520;state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:.3,maxLife:.3,kind:"dodge",color:p.color,size:55});tone(190,.12,"triangle"); }
      if (jump && !(p as any).jumpHeld && (p.grounded||p.jumps<2)) { p.vy=p.grounded?-470:-420;p.grounded=false;p.jumps++;tone(360,.08,"square"); }
      (p as any).jumpHeld=jump;
      if (basic) attack(p,0); if(s1)attack(p,1);if(s2)attack(p,2);if(s3)attack(p,3);
      if(keys.has(isP1?"Digit1":"Numpad7")&&p.hpPotions>0&&p.hp<p.maxHp){p.hpPotions--;p.hp=Math.min(p.maxHp,p.hp+p.maxHp*.3);keys.delete(isP1?"Digit1":"Numpad7");state.effects.push({x:p.x,y:p.y,life:.7,maxLife:.7,kind:"heal",color:"#62e899",size:50})}
      if(keys.has(isP1?"Digit2":"Numpad8")&&p.mpPotions>0&&p.mp<p.maxMp){p.mpPotions--;p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.35);keys.delete(isP1?"Digit2":"Numpad8")}
      p.vy += 1150*dt; const oldY=p.y; p.x+=p.vx*dt;p.y+=p.vy*dt;p.x=clamp(p.x,0,WORLD_W-p.w);p.grounded=false;
      for(const platform of platforms){if(p.x+p.w>platform.x&&p.x<platform.x+platform.w&&oldY+p.h<=platform.y+6&&p.y+p.h>=platform.y&&p.vy>=0){p.y=platform.y-p.h;p.vy=0;p.grounded=true;p.jumps=0;}}
      if(p.y>HEIGHT+150){damagePlayer(p,p.maxHp*.18,p.x);p.x=state.checkpoint;p.y=420;p.vy=0;}
      for(const loot of state.loot){if(loot.life>0&&Math.hypot(p.x+p.w/2-loot.x,p.y+p.h/2-loot.y)<58){loot.life=0;if(loot.kind==="hp")p.hpPotions=Math.min(5,p.hpPotions+1);else if(loot.kind==="mp")p.mpPotions=Math.min(5,p.mpPotions+1);else{p.gearScore+=loot.quality;p.attack+=loot.quality*.65;p.defense+=loot.quality*.35;state.texts.push({x:p.x,y:p.y-20,text:["","优良装备","稀有装备","史诗装备"][loot.quality],color:["","#75ea9b","#68b8ff","#c58cff"][loot.quality],life:1.4});saveProgress(state)}tone(680,.14,"sine")}}
    };

    const updateEnemy = (e: Enemy, dt: number) => {
      if(e.dead)return;e.cooldown-=dt;e.hurt-=dt;
      const living=state.players.filter((p:Player)=>p.hp>0);if(!living.length)return;
      const target=living.reduce((a:Player,b:Player)=>Math.abs(a.x-e.x)<Math.abs(b.x-e.x)?a:b);const dx=target.x-e.x;e.facing=dx>=0?1:-1;const dist=Math.abs(dx);
      if(e.kind==="spore"){
        if(dist<560&&e.cooldown<=0){state.projectiles.push({x:e.x+e.w/2,y:e.y+20,vx:e.facing*250,vy:-60,radius:13,damage:e.attack,friendly:false,color:"#b77be8",life:3});e.cooldown=2.1;}
      }else if(e.kind==="boss"){
        e.phase=e.hp/e.maxHp<.35?3:e.hp/e.maxHp<.68?2:1;
        if(dist>130)e.x+=e.facing*(e.phase===3?92:62)*dt;
        if(e.cooldown<=0){
          if(Math.random()<.42||dist>190){const count=e.phase;for(let i=0;i<count;i++)state.projectiles.push({x:e.x+e.w/2,y:e.y+45,vx:e.facing*(260+i*45),vy:-170+i*75,radius:18+i*2,damage:e.attack*(.75+i*.08),friendly:false,color:"#8ee073",life:3.2});e.cooldown=e.phase===3?1.05:1.55;}
          else{e.vx=e.facing*360;e.cooldown=1.35;state.effects.push({x:e.x+e.w/2,y:e.y+e.h/2,life:.45,maxLife:.45,kind:"burst",color:"#83d263",size:145});}
        }
      }else if(e.kind==="elite"){
        if(dist>85&&dist<520)e.x+=e.facing*e.speed*dt;if(e.cooldown<=0&&dist<135){e.vx=e.facing*290;e.cooldown=1.4;}
      }else if(e.kind==="wolf"){
        if(dist<470&&dist>55)e.x+=e.facing*e.speed*dt;if(e.cooldown<=0&&dist<180){e.vx=e.facing*300;e.cooldown=1.6;}
      }else if(dist<350&&dist>52)e.x+=e.facing*e.speed*dt;
      e.x+=e.vx*dt;e.vx*=Math.pow(.025,dt);
      state.players.forEach((p:Player)=>{if(p.hp>0&&rectsOverlap(e,p)&&e.cooldown<=.65){damagePlayer(p,e.attack,e.x);e.cooldown=Math.max(e.cooldown,.9)}});
    };

    const update = (dt: number) => {
      state.time+=dt;state.shake=Math.max(0,state.shake-25*dt);
      state.players.forEach((p:Player)=>updatePlayer(p,dt));state.enemies.forEach((e:Enemy)=>updateEnemy(e,dt));
      const lead=Math.max(...state.players.map((p:Player)=>p.x));
      if(lead>4850&&!state.bossSpawned){const b=makeEnemy("boss",5350);b.hp*=state.scale.hp;b.maxHp=b.hp;b.attack*=state.scale.damage;state.enemies.push(b);state.bossSpawned=true;state.banner="腐化核心 · 森冠守卫";tone(82,.6,"sawtooth")}
      if(lead>3050)state.checkpoint=3150;
      for(const pr of state.projectiles){pr.life-=dt;pr.x+=pr.vx*dt;pr.y+=pr.vy*dt;pr.vy+=pr.friendly?0:160*dt;if(pr.friendly){for(const e of state.enemies){if(!e.dead&&Math.hypot(pr.x-(e.x+e.w/2),pr.y-(e.y+e.h/2))<pr.radius+Math.max(e.w,e.h)*.38){const owner=state.players[pr.owner??0];damageEnemy(e,pr.damage,false,owner.x);pr.life=0;break}}}else{for(const p of state.players){if(p.hp>0&&Math.hypot(pr.x-(p.x+p.w/2),pr.y-(p.y+p.h/2))<pr.radius+24){damagePlayer(p,pr.damage,pr.x);pr.life=0;break}}}}
      state.projectiles=state.projectiles.filter((p:Projectile)=>p.life>0);
      for(const l of state.loot){l.life-=dt;l.vy+=520*dt;l.y+=l.vy*dt;if(l.y>GROUND_Y-15){l.y=GROUND_Y-15;l.vy*=-.25}}
      state.loot=state.loot.filter((l:Loot)=>l.life>0);state.effects.forEach((e:Effect)=>e.life-=dt);state.effects=state.effects.filter((e:Effect)=>e.life>0);state.texts.forEach((t:FloatingText)=>{t.life-=dt;t.y-=28*dt});state.texts=state.texts.filter((t:FloatingText)=>t.life>0);
      const living=state.players.filter((p:Player)=>p.hp>0);if(!living.length&&!flagsRef.current.gameOver){setGameOver(true);saveProgress(state)}
      const center=living.length?living.reduce((s:number,p:Player)=>s+p.x,0)/living.length:state.checkpoint;state.camera=clamp(center-WIDTH*.43,0,WORLD_W-WIDTH);
      if(state.players.length===2){const spread=Math.abs(state.players[0].x-state.players[1].x);if(spread>820){const left=state.players[0].x<state.players[1].x?state.players[0]:state.players[1];left.x+=80*dt;}}
    };

    const drawBackground = () => {
      const cam=state.camera;const sky=ctx.createLinearGradient(0,0,0,HEIGHT);sky.addColorStop(0,"#111f35");sky.addColorStop(.55,"#375a59");sky.addColorStop(1,"#8a9b64");ctx.fillStyle=sky;ctx.fillRect(0,0,WIDTH,HEIGHT);
      ctx.fillStyle="#e8bd68";ctx.globalAlpha=.8;ctx.beginPath();ctx.arc(1030-cam*.03,112,58,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
      for(let layer=0;layer<3;layer++){ctx.fillStyle=["#294a50","#1d3e3e","#18322e"][layer];const speed=[.08,.18,.32][layer];const base=[380,455,525][layer];ctx.beginPath();ctx.moveTo(0,HEIGHT);for(let x=-100;x<WIDTH+150;x+=140){const wx=x+cam*speed;const top=base-Math.sin(wx*.007+layer)*45-(layer*18);ctx.lineTo(x,top);ctx.lineTo(x+38,top-100-layer*12);ctx.lineTo(x+75,top);ctx.lineTo(x+140,top+15)}ctx.lineTo(WIDTH,HEIGHT);ctx.fill()}
      ctx.fillStyle="rgba(182,222,176,.09)";for(let i=0;i<12;i++){const x=((i*237-cam*.18)%1500+1500)%1500-100;ctx.beginPath();ctx.arc(x,260+(i%4)*55,45+(i%3)*18,0,Math.PI*2);ctx.fill()}
    };

    const drawWorld = () => {
      const cam=state.camera;ctx.save();ctx.translate(-cam+(Math.random()-.5)*state.shake,(Math.random()-.5)*state.shake);
      for(const p of platforms){ctx.fillStyle="#2c4934";ctx.fillRect(p.x,p.y,p.w,p.h);ctx.fillStyle="#5e8150";ctx.fillRect(p.x,p.y,p.w,10);ctx.fillStyle="#8caf62";for(let x=p.x+12;x<p.x+p.w;x+=34)ctx.fillRect(x,p.y-5,18,7)}
      for(let x=240;x<WORLD_W;x+=430){ctx.fillStyle="#173128";ctx.fillRect(x,340,38,240);ctx.fillStyle="#285039";ctx.beginPath();ctx.arc(x+18,330,80,0,Math.PI*2);ctx.fill();ctx.fillStyle="#376949";ctx.beginPath();ctx.arc(x-20,310,48,0,Math.PI*2);ctx.fill()}
      ctx.fillStyle="#c9b678";ctx.fillRect(4860,335,18,245);ctx.fillStyle="#efe1a1";ctx.beginPath();ctx.moveTo(4878,345);ctx.lineTo(4960,380);ctx.lineTo(4878,420);ctx.fill();
      state.loot.forEach((l:Loot)=>{ctx.save();ctx.translate(l.x,l.y);ctx.rotate(state.time*2);ctx.fillStyle=l.kind==="hp"?"#f05f68":l.kind==="mp"?"#5aa9ff":["","#70e797","#65b8ff","#c47dff"][l.quality];ctx.fillRect(-9,-9,18,18);ctx.strokeStyle="#fff5ce";ctx.strokeRect(-9,-9,18,18);ctx.restore()});
      state.enemies.forEach((e:Enemy)=>drawEnemy(ctx,e));state.players.forEach((p:Player)=>drawPlayer(ctx,p));
      state.projectiles.forEach((p:Projectile)=>{ctx.fillStyle=p.color;ctx.shadowColor=p.color;ctx.shadowBlur=14;ctx.beginPath();ctx.arc(p.x,p.y,p.radius,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0});
      state.effects.forEach((e:Effect)=>{const alpha=e.life/e.maxLife;ctx.globalAlpha=alpha;ctx.strokeStyle=e.color;ctx.lineWidth=e.kind==="slash"?10:5;ctx.beginPath();if(e.kind==="slash")ctx.arc(e.x,e.y,e.size*.65,-1.4,1.4);else ctx.arc(e.x,e.y,e.size*(1.2-alpha*.5),0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1});
      state.texts.forEach((t:FloatingText)=>{ctx.fillStyle=t.color;ctx.font="bold 18px Arial";ctx.textAlign="center";ctx.fillText(t.text,t.x,t.y)});
      ctx.restore();
      if(state.time<3.5){ctx.fillStyle="rgba(10,20,26,.72)";ctx.fillRect(WIDTH/2-210,86,420,62);ctx.fillStyle="#f7e5ad";ctx.textAlign="center";ctx.font="700 25px Arial";ctx.fillText(state.banner,WIDTH/2,124)}
    };

    const drawEnemy = (c:CanvasRenderingContext2D,e:Enemy) => {
      if(e.dead)return;c.save();c.translate(e.x+e.w/2,e.y+e.h/2);c.scale(e.facing,1);if(e.hurt>0)c.globalAlpha=.55;
      if(e.kind==="slime"){c.fillStyle="#73c46c";c.beginPath();c.ellipse(0,8,e.w/2,e.h/2-2,0,Math.PI,Math.PI*2);c.lineTo(e.w/2,e.h/2);c.lineTo(-e.w/2,e.h/2);c.fill();c.fillStyle="#152b25";c.fillRect(8,-1,6,8)}
      else if(e.kind==="wolf"){c.fillStyle="#9a6d59";c.fillRect(-28,-13,50,34);c.beginPath();c.moveTo(15,-14);c.lineTo(32,-28);c.lineTo(30,3);c.fill();c.fillStyle="#e9c766";c.fillRect(20,-9,6,5);c.strokeStyle="#6d4a3d";c.lineWidth=7;c.beginPath();c.moveTo(-20,18);c.lineTo(-22,31);c.moveTo(12,18);c.lineTo(14,31);c.stroke()}
      else if(e.kind==="spore"){c.fillStyle="#8061a0";c.fillRect(-9,-5,18,34);c.fillStyle="#b78bd0";c.beginPath();c.ellipse(0,-8,28,18,0,0,Math.PI*2);c.fill();c.fillStyle="#e5d085";c.fillRect(8,-12,5,5)}
      else if(e.kind==="beetle"){c.fillStyle="#466b54";c.beginPath();c.ellipse(0,5,31,25,0,0,Math.PI*2);c.fill();c.strokeStyle="#a5c06a";c.lineWidth=5;c.beginPath();c.moveTo(0,-18);c.lineTo(0,26);c.stroke()}
      else if(e.kind==="elite"){c.fillStyle="#65435e";c.fillRect(-33,-32,66,72);c.fillStyle="#9bd275";c.beginPath();c.arc(0,-35,25,0,Math.PI*2);c.fill();c.fillStyle="#f3d268";c.fillRect(8,-40,8,7);c.strokeStyle="#c48a55";c.lineWidth=9;c.beginPath();c.moveTo(22,-6);c.lineTo(48,30);c.stroke()}
      else{c.fillStyle="#4a5c39";c.fillRect(-58,-60,116,132);c.fillStyle="#71904c";c.beginPath();c.arc(0,-58,55,0,Math.PI*2);c.fill();c.fillStyle="#c5e770";c.fillRect(14,-68,13,10);c.strokeStyle="#846441";c.lineWidth=20;c.beginPath();c.moveTo(-50,-20);c.lineTo(-85,54);c.moveTo(50,-20);c.lineTo(85,54);c.stroke();c.strokeStyle="#9d6d4d";c.lineWidth=8;for(let i=-2;i<=2;i++){c.beginPath();c.moveTo(i*20,-95);c.lineTo(i*25,-125-Math.abs(i)*7);c.stroke()}}
      c.restore();
      if(e.elite){c.fillStyle="rgba(13,20,20,.75)";c.fillRect(e.x,e.y-17,e.w,7);c.fillStyle=e.kind==="boss"?"#c86c62":"#c983b2";c.fillRect(e.x,e.y-17,e.w*clamp(e.hp/e.maxHp,0,1),7)}
    };

    const drawPlayer = (c:CanvasRenderingContext2D,p:Player) => {
      if(p.hp<=0){c.globalAlpha=.35}c.save();c.translate(p.x+p.w/2,p.y+p.h/2);c.scale(p.facing,1);if(p.invincible>0&&Math.floor(state.time*20)%2===0)c.globalAlpha=.45;
      c.fillStyle="#252c3b";c.fillRect(-15,1,30,31);c.fillStyle=p.color;c.fillRect(-17,-23,34,30);c.fillStyle="#f1d2aa";c.beginPath();c.arc(0,-29,15,0,Math.PI*2);c.fill();c.fillStyle="#5c382e";c.fillRect(-17,-42,34,11);c.fillStyle="#fff1c2";c.fillRect(7,-32,4,4);c.strokeStyle="#dce7ed";c.lineWidth=5;c.beginPath();c.moveTo(14,-2);c.lineTo(32,-24);c.stroke();c.strokeStyle="#151d2a";c.lineWidth=7;c.beginPath();c.moveTo(-8,31);c.lineTo(-10,38);c.moveTo(9,31);c.lineTo(11,38);c.stroke();c.restore();c.globalAlpha=1;
      if(p.shield>0){c.strokeStyle="#70dafa";c.lineWidth=3;c.beginPath();c.arc(p.x+p.w/2,p.y+p.h/2,44,0,Math.PI*2);c.stroke()}
    };

    const render = () => {ctx.clearRect(0,0,WIDTH,HEIGHT);drawBackground();drawWorld();};
    const loop = (now:number) => {if(stopped)return;const dt=Math.min(.033,(now-last)/1000);last=now;const flags=flagsRef.current;if(!flags.paused&&!flags.settingsOpen&&!flags.intro&&!flags.gameOver&&!flags.victory)update(dt);render();hudClock+=dt;if(hudClock>.08){hudClock=0;const boss=state.enemies.find((e:Enemy)=>e.kind==="boss"&&!e.dead);setHud({players:state.players.map((p:Player)=>({...p})),boss:boss?{hp:boss.hp,maxHp:boss.maxHp,phase:boss.phase}:null,progress:clamp(Math.max(...state.players.map((p:Player)=>p.x))/5350,0,1)});}raf=requestAnimationFrame(loop)};
    raf=requestAnimationFrame(loop);return()=>{stopped=true;cancelAnimationFrame(raf)};
  }, [createState, runId, saveProgress, tone]);

  const restart = () => { setGameOver(false); setVictory(false); setIntro(false); setPaused(false); stateRef.current=null; setRunId(value => value + 1); };
  const touchButton = (action:string,label:string) => <button onPointerDown={(e)=>{e.preventDefault();touchRef.current.add(action)}} onPointerUp={()=>touchRef.current.delete(action)} onPointerCancel={()=>touchRef.current.delete(action)}>{label}</button>;

  return (
    <main className="game-shell">
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} className="game-canvas" aria-label="勇者大冒险游戏画面" />
      {hud && <div className="game-hud">
        <div className="player-huds">{hud.players.map((p:Player)=><div className="player-hud" key={p.id}><div className="portrait" style={{borderColor:p.color}}>P{p.id+1}</div><div className="bars"><div className="hud-name"><strong>{p.name}</strong><span>Lv.{p.level}</span></div><div className="bar hp"><i style={{width:`${Math.max(0,p.hp/p.maxHp*100)}%`}}/><b>{Math.ceil(Math.max(0,p.hp))}/{Math.ceil(p.maxHp)}</b></div><div className="bar mp"><i style={{width:`${p.mp/p.maxMp*100}%`}}/><b>{Math.ceil(p.mp)}/{Math.ceil(p.maxMp)}</b></div><div className="xp-line"><i style={{width:`${p.level>=5?100:p.xp/XP_NEED(p.level)*100}%`}}/></div></div></div>)}</div>
        <div className="chapter-progress"><span>营地</span><i><b style={{width:`${hud.progress*100}%`}}/></i><span>森冠</span></div>
        {hud.boss&&<div className="boss-bar"><span>森冠守卫 · 格鲁姆</span><i><b style={{width:`${Math.max(0,hud.boss.hp/hud.boss.maxHp*100)}%`}}/></i><small>阶段 {hud.boss.phase}</small></div>}
        <div className="skill-dock"><div><kbd>J</kbd><span>连斩</span></div><div><kbd>U</kbd><span>弧光斩</span></div><div><kbd>I</kbd><span>旋风</span></div><div><kbd>O</kbd><span>护盾</span></div><div><kbd>K</kbd><span>闪避</span></div><div className="potion red"><kbd>1</kbd><span>×{hud.players[0].hpPotions}</span></div><div className="potion blue"><kbd>2</kbd><span>×{hud.players[0].mpPotions}</span></div></div>
        <button className="pause-button" onClick={onSettings}>Ⅱ</button>
      </div>}
      {intro&&<div className="story-overlay"><section><p className="eyebrow">第一章</p><h1>晨曦低语森林</h1><p>森林核心正在被荆棘吞噬。越过溪谷与古树，找到腐化源头。</p><div className="control-guide"><span><kbd>A D</kbd>移动</span><span><kbd>W</kbd>二段跳</span><span><kbd>J</kbd>攻击</span><span><kbd>K</kbd>闪避</span></div><button className="primary" onClick={()=>{setIntro(false);tone(420,.2,"sine")}}>开始冒险</button></section></div>}
      {help&&!intro&&!gameOver&&!victory&&<div className="help-toast">跟随金色旗帜前进 · 击败怪物会自动获得经验 <button onClick={()=>setHelp(false)}>知道了</button></div>}
      {gameOver&&<div className="story-overlay"><section><p className="eyebrow warning">冒险暂歇</p><h1>勇者倒下了</h1><p>失败不会损失等级和装备。重整旗鼓，再试一次。</p><button className="primary" onClick={restart}>从检查点重试</button><button className="text-button" onClick={onExit}>返回主菜单</button></section></div>}
      {victory&&<div className="story-overlay victory"><section><p className="eyebrow">森林重现晨光</p><h1>第一章完成</h1><p>森冠守卫恢复了神智。第二章「沉没水晶遗迹」将在后续版本开放。</p><div className="reward-line"><span>章节通关</span><strong>进度已自动保存</strong></div><button className="primary" onClick={onExit}>返回主菜单</button></section></div>}
      <div className="touch-controls"><div className="touch-move">{touchButton("left","◀")}{touchButton("right","▶")}</div><div className="touch-actions">{touchButton("skill1","技")}{touchButton("dodge","闪")}{touchButton("attack","斩")}{touchButton("jump","跃")}</div></div>
      {settingsOpen&&<><SettingsModal settings={settings} update={updateSettings} close={closeSettings}/><button className="exit-in-settings" onClick={onExit}>保存并返回主菜单</button></>}
    </main>
  );
}
