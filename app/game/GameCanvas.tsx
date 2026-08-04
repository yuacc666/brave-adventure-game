"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SettingsModal, { type GameSettings as Settings } from "../components/SettingsModal";

export type GameMode = "single" | "coop";
export type Difficulty = "easy" | "normal" | "hard";

type PlayerSave = { level: number; xp: number; maxHp: number; maxMp: number; attack: number; defense: number; crit: number; gearScore: number; moduleIndex?: number };
export type SaveData = { version: 1; timestamp: number; mode: GameMode; difficulty: Difficulty; cleared: boolean; player1: PlayerSave; player2?: PlayerSave };
type Player = PlayerSave & {
  id: number; x: number; y: number; vx: number; vy: number; w: number; h: number; hp: number; mp: number; facing: number;
  grounded: boolean; jumps: number; attackTimer: number; skillTimers: number[]; dodgeTimer: number; invincible: number; hurtTimer: number;
  shield: number; hpPotions: number; mpPotions: number; combo: number; comboTimer: number; name: string; color: string;
  moduleIndex: number; attackDuration: number; attackHit: boolean; moduleHeld: boolean; skillPose: number; skillPoseTimer: number;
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
  { x: 0, y: GROUND_Y, w: WORLD_W, h: 160 },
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
  return { ...base, id, x: 150 + id * 60, y: 480, vx: 0, vy: 0, w: 46, h: 72, hp: base.maxHp, mp: base.maxMp, facing: 1, grounded: false, jumps: 0, attackTimer: 0, skillTimers: [0,0,0], dodgeTimer: 0, invincible: 0, hurtTimer: 0, shield: 0, hpPotions: 2, mpPotions: 2, combo: 0, comboTimer: 0, name: id === 0 ? "晨星勇者" : "苍蓝勇者", color: id === 0 ? "#f4bd58" : "#65c9ee", moduleIndex: base.moduleIndex ?? 0, attackDuration: .25, attackHit: true, moduleHeld: false, skillPose: 0, skillPoseTimer: 0 };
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
  const onSaveRef = useRef(onSave);

  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);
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
    const pack = (p: Player): PlayerSave => ({ level: p.level, xp: p.xp, maxHp: p.maxHp, maxMp: p.maxMp, attack: p.attack, defense: p.defense, crit: p.crit, gearScore: p.gearScore, moduleIndex: p.moduleIndex });
    onSaveRef.current({ version: 1, timestamp: Date.now(), mode, difficulty, cleared: cleared || Boolean(initialSaveRef.current?.cleared), player1: pack(state.players[0]), player2: state.players[1] ? pack(state.players[1]) : undefined });
  }, [difficulty, mode]);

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
    const stageArt = new Image(); stageArt.src = "/art/forest-stage.png";
    const heroArt = new Image(); heroArt.src = "/art/hero-sprites.png";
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

    const modules = [
      { name: "疾风连刃", hits: 4, durations: [.18,.18,.21,.3], powers: [.62,.68,.78,1.18], range: 82, color: "#fff0a2" },
      { name: "破岩重刃", hits: 3, durations: [.32,.36,.48], powers: [1.05,1.28,1.72], range: 108, color: "#ffb56e" },
      { name: "奥术剑锋", hits: 3, durations: [.23,.25,.34], powers: [.72,.82,1.05], range: 94, color: "#73e7ff" },
    ];

    const resolveBasicHit = (p: Player) => {
      const mod = modules[p.moduleIndex]; const step = Math.max(0, p.combo - 1);
      const range = mod.range + (p.combo === mod.hits ? 18 : 0);
      const hitbox = { x: p.facing > 0 ? p.x + p.w - 7 : p.x - range + 7, y: p.y + 2, w: range, h: p.h - 2 };
      state.effects.push({ x: p.facing > 0 ? p.x+p.w+34 : p.x-34, y: p.y+34, life: .22, maxLife: .22, kind: "slash", color: mod.color, size: range*.8 });
      state.enemies.forEach((e: Enemy) => {
        if (!e.dead && rectsOverlap(hitbox,e)) {
          const crit = Math.random()*100 < p.crit;
          damageEnemy(e, p.attack*mod.powers[step]*(crit?1.6:1), crit, p.x);
        }
      });
      if (p.moduleIndex === 2 && p.combo === mod.hits) state.projectiles.push({x:p.x+p.w/2,y:p.y+32,vx:p.facing*520,vy:0,radius:14,damage:p.attack*.72,friendly:true,color:mod.color,life:.9,owner:p.id});
      p.attackHit = true; state.shake = p.moduleIndex === 1 && p.combo === mod.hits ? 6 : 2;
      tone(290 + p.combo*55 - p.moduleIndex*30, .09, p.moduleIndex === 1 ? "sawtooth" : "square");
    };

    const attack = (p: Player, special = 0) => {
      if (special === 0) {
        if (p.attackTimer > 0) return;
        const mod = modules[p.moduleIndex];
        p.combo = p.comboTimer > 0 ? (p.combo % mod.hits) + 1 : 1;
        p.comboTimer = .58; p.attackDuration = mod.durations[p.combo-1]; p.attackTimer = p.attackDuration; p.attackHit = false;
        p.vx += p.facing * (p.moduleIndex === 1 ? 26 : 48);
        tone(170 + p.combo*25, .045, "triangle");
      } else if (special === 1 && p.skillTimers[0] <= 0 && p.mp >= 10) {
        p.mp -= 10; p.skillTimers[0] = .65; p.attackTimer = 0; p.attackHit = true; p.skillPose = 6; p.skillPoseTimer = .28;
        state.projectiles.push({ x:p.x+p.w/2, y:p.y+28, vx:p.facing*720, vy:0, radius:24, damage:p.attack*1.45, friendly:true, color:"#fbe394", life:1.1, owner:p.id });
        state.effects.push({x:p.x+p.w/2+p.facing*30,y:p.y+30,life:.3,maxLife:.3,kind:"burst",color:"#fbe394",size:68}); tone(470,.15,"triangle");
      } else if (special === 2 && p.skillTimers[1] <= 0 && p.mp >= 18) {
        p.mp -= 18; p.skillTimers[1] = 1.5; p.attackTimer = 0; p.attackHit = true; p.skillPose = 5; p.skillPoseTimer = .36;
        state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:.55,maxLife:.55,kind:"burst",color:"#98f1dd",size:145});
        state.enemies.forEach((e: Enemy)=>{const dx=e.x+e.w/2-(p.x+p.w/2),dy=e.y+e.h/2-(p.y+p.h/2);if(!e.dead&&Math.hypot(dx,dy)<158)damageEnemy(e,p.attack*1.75,false,p.x)}); tone(350,.3,"sawtooth");
      } else if (special === 3 && p.skillTimers[2] <= 0 && p.mp >= 24) {
        p.mp -= 24; p.skillTimers[2] = 5; p.attackTimer = 0; p.attackHit = true; p.skillPose = 4; p.skillPoseTimer = .4; p.shield = Math.max(p.shield,p.maxHp*.2);
        state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:.8,maxLife:.8,kind:"level",color:"#80dfff",size:92}); tone(540,.28,"sine");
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
      const swap = keys.has(isP1?"KeyC":"Numpad0");
      if (p.hp<=0) return;
      p.attackTimer-=dt;p.dodgeTimer-=dt;p.invincible-=dt;p.hurtTimer-=dt;p.comboTimer-=dt;p.skillPoseTimer-=dt;p.skillTimers=p.skillTimers.map(v=>v-dt);p.mp=Math.min(p.maxMp,p.mp+p.maxMp*.03*dt);
      if (p.attackTimer > 0 && !p.attackHit && p.attackTimer <= p.attackDuration*.57) resolveBasicHit(p);
      if (p.hurtTimer<=0) { const accel=left?-1:right?1:0; if(accel){p.vx=accel*(p.invincible>0&&p.dodgeTimer>2.7?480:230);p.facing=accel}else p.vx*=Math.pow(.001,dt); }
      if (dodge && p.dodgeTimer<=0) { p.dodgeTimer=3.2;p.invincible=.32;p.vx=p.facing*520;state.effects.push({x:p.x+p.w/2,y:p.y+p.h/2,life:.3,maxLife:.3,kind:"dodge",color:p.color,size:55});tone(190,.12,"triangle"); }
      if (jump && !(p as any).jumpHeld && (p.grounded||p.jumps<2)) { p.vy=p.grounded?-470:-420;p.grounded=false;p.jumps++;tone(360,.08,"square"); }
      (p as any).jumpHeld=jump;
      if (swap && !p.moduleHeld && p.attackTimer<=0) { p.moduleIndex=(p.moduleIndex+1)%modules.length;p.moduleHeld=true;p.combo=0;p.comboTimer=0;state.texts.push({x:p.x+p.w/2,y:p.y-18,text:`切换：${modules[p.moduleIndex].name}`,color:modules[p.moduleIndex].color,life:1.25});tone(590,.16,"sine");saveProgress(state); }
      if (!swap) p.moduleHeld=false;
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
      if(stageArt.complete&&stageArt.naturalWidth){ctx.drawImage(stageArt,0,0,WIDTH,HEIGHT);const shade=ctx.createLinearGradient(0,0,0,HEIGHT);shade.addColorStop(0,"rgba(5,35,39,.04)");shade.addColorStop(.68,"rgba(6,31,27,.02)");shade.addColorStop(1,"rgba(2,16,17,.28)");ctx.fillStyle=shade;ctx.fillRect(0,0,WIDTH,HEIGHT);return;}
      const cam=state.camera;const sky=ctx.createLinearGradient(0,0,0,HEIGHT);sky.addColorStop(0,"#092c3a");sky.addColorStop(.46,"#3f8f79");sky.addColorStop(1,"#d1cb72");ctx.fillStyle=sky;ctx.fillRect(0,0,WIDTH,HEIGHT);
      const sun=ctx.createRadialGradient(1030-cam*.025,105,5,1030-cam*.025,105,170);sun.addColorStop(0,"#fffbd1");sun.addColorStop(.28,"#f8dc77aa");sun.addColorStop(1,"#f8dc7700");ctx.fillStyle=sun;ctx.fillRect(820,0,420,330);
      ctx.globalAlpha=.28;ctx.fillStyle="#e8ffce";for(let i=0;i<9;i++){const x=((i*283-cam*.06)%1700+1700)%1700-180;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+130,0);ctx.lineTo(x+360,560);ctx.lineTo(x+250,560);ctx.fill()}ctx.globalAlpha=1;
      for(let layer=0;layer<4;layer++){ctx.fillStyle=["#2a8178","#22665e","#164c47","#103830"][layer];const speed=[.05,.11,.21,.33][layer];const base=[365,420,478,535][layer];ctx.beginPath();ctx.moveTo(-100,HEIGHT);for(let x=-150;x<WIDTH+190;x+=125){const wx=x+cam*speed;const top=base-Math.sin(wx*.006+layer)*35-layer*12;ctx.lineTo(x,top);ctx.quadraticCurveTo(x+30,top-120-layer*14,x+57,top);ctx.quadraticCurveTo(x+88,top-75,x+125,top+8)}ctx.lineTo(WIDTH+100,HEIGHT);ctx.fill()}
      ctx.fillStyle="rgba(183,255,193,.14)";for(let i=0;i<17;i++){const x=((i*197-cam*.16)%1500+1500)%1500-100;ctx.beginPath();ctx.arc(x,210+(i%5)*58,24+(i%4)*11,0,Math.PI*2);ctx.fill()}
      for(let i=0;i<28;i++){const x=((i*173-cam*.24)%1420+1420)%1420-70;const y=130+(i*71)%390;ctx.fillStyle=i%3===0?"#bffb7b":"#7ee9bc";ctx.globalAlpha=.35+.25*Math.sin(state.time*2+i);ctx.beginPath();ctx.arc(x,y,2+(i%2),0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1;
    };

    const drawWorld = () => {
      const cam=state.camera;ctx.save();ctx.translate(-cam+(Math.random()-.5)*state.shake,(Math.random()-.5)*state.shake);
      for(const p of platforms){const elevated=p.y<GROUND_Y;if(!elevated&&stageArt.complete)continue;const soil=ctx.createLinearGradient(0,p.y,0,p.y+p.h);soil.addColorStop(0,"#435b34");soil.addColorStop(.35,"#263d2e");soil.addColorStop(1,"#14251f");ctx.globalAlpha=elevated?1:.72;ctx.fillStyle=soil;ctx.fillRect(p.x,p.y,p.w,p.h);ctx.fillStyle="#91c94e";ctx.fillRect(p.x,p.y-2,p.w,11);ctx.fillStyle="#c0df68";for(let x=p.x+6;x<p.x+p.w;x+=22){ctx.beginPath();ctx.moveTo(x,p.y+3);ctx.lineTo(x+7,p.y-8-(x%3)*2);ctx.lineTo(x+12,p.y+4);ctx.fill()}ctx.globalAlpha=1}
      if(!stageArt.complete)for(let x=210;x<WORLD_W;x+=390){const sway=Math.sin(state.time*.4+x)*3;ctx.strokeStyle="#173b2c";ctx.lineWidth=34;ctx.beginPath();ctx.moveTo(x,590);ctx.quadraticCurveTo(x-30+sway,430,x+8,285);ctx.stroke();ctx.strokeStyle="#296044";ctx.lineWidth=9;ctx.beginPath();ctx.moveTo(x-5,470);ctx.quadraticCurveTo(x+48,390,x+78,330);ctx.stroke();ctx.fillStyle="#2f7047";for(let i=0;i<7;i++){ctx.beginPath();ctx.ellipse(x-55+i*21,300+(i%3)*22,50,32,i*.17,0,Math.PI*2);ctx.fill()}}
      for(let x=120;x<WORLD_W;x+=155){ctx.fillStyle=x%310===0?"#75d98b":"#e3c94f";ctx.beginPath();ctx.arc(x,GROUND_Y-9,3,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#4c8a49";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,GROUND_Y-7);ctx.lineTo(x,GROUND_Y+2);ctx.stroke()}
      ctx.fillStyle="#c9b678";ctx.fillRect(4860,335,18,245);ctx.fillStyle="#efe1a1";ctx.beginPath();ctx.moveTo(4878,345);ctx.lineTo(4960,380);ctx.lineTo(4878,420);ctx.fill();
      state.loot.forEach((l:Loot)=>{ctx.save();ctx.translate(l.x,l.y+Math.sin(state.time*4+l.x)*3);ctx.rotate(state.time*1.5);const color=l.kind==="hp"?"#ff5c68":l.kind==="mp"?"#4fb7ff":["","#70e797","#65b8ff","#c47dff"][l.quality];ctx.shadowColor=color;ctx.shadowBlur=18;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(11,0);ctx.lineTo(0,12);ctx.lineTo(-11,0);ctx.closePath();ctx.fill();ctx.strokeStyle="#fff8c9";ctx.lineWidth=2;ctx.stroke();ctx.restore()});
      state.enemies.forEach((e:Enemy)=>drawEnemy(ctx,e));state.players.forEach((p:Player)=>drawPlayer(ctx,p));
      state.projectiles.forEach((p:Projectile)=>{ctx.fillStyle=p.color;ctx.shadowColor=p.color;ctx.shadowBlur=14;ctx.beginPath();ctx.arc(p.x,p.y,p.radius,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0});
      state.effects.forEach((e:Effect)=>{const alpha=e.life/e.maxLife;ctx.globalAlpha=alpha;ctx.strokeStyle=e.color;ctx.shadowColor=e.color;ctx.shadowBlur=e.kind==="slash"?18:10;ctx.lineWidth=e.kind==="slash"?16:5;ctx.beginPath();if(e.kind==="slash")ctx.arc(e.x,e.y,e.size*.65,-1.55,1.45);else ctx.arc(e.x,e.y,e.size*(1.2-alpha*.5),0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.globalAlpha=1});
      state.texts.forEach((t:FloatingText)=>{ctx.fillStyle=t.color;ctx.font="bold 18px Arial";ctx.textAlign="center";ctx.fillText(t.text,t.x,t.y)});
      ctx.restore();
      if(state.time<3.5){ctx.fillStyle="rgba(10,20,26,.72)";ctx.fillRect(WIDTH/2-210,86,420,62);ctx.fillStyle="#f7e5ad";ctx.textAlign="center";ctx.font="700 25px Arial";ctx.fillText(state.banner,WIDTH/2,124)}
    };

    const drawEnemy = (c:CanvasRenderingContext2D,e:Enemy) => {
      if(e.dead)return;c.save();c.translate(e.x+e.w/2,e.y+e.h/2);c.scale(e.facing,1);if(e.hurt>0)c.globalAlpha=.55;
      c.strokeStyle="#122920";c.lineWidth=4;c.lineJoin="round";
      if(e.kind==="slime"){const bounce=Math.sin(state.time*5+e.id)*2;c.fillStyle="#75dc69";c.beginPath();c.moveTo(-e.w/2,e.h/2);c.quadraticCurveTo(-e.w*.46,-e.h*.2+bounce,0,-e.h*.38+bounce);c.quadraticCurveTo(e.w*.46,-e.h*.2+bounce,e.w/2,e.h/2);c.closePath();c.fill();c.stroke();c.fillStyle="#b8f58b";c.beginPath();c.ellipse(-10,-7+bounce,8,5,-.5,0,Math.PI*2);c.fill();c.fillStyle="#183326";c.beginPath();c.arc(10,-2,4,0,Math.PI*2);c.fill();c.beginPath();c.arc(-7,0,3,0,Math.PI*2);c.fill()}
      else if(e.kind==="wolf"){c.fillStyle="#3f4540";c.beginPath();c.ellipse(-4,4,30,19,0,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#68715d";c.beginPath();c.moveTo(12,-8);c.lineTo(34,-25);c.lineTo(31,12);c.lineTo(13,13);c.closePath();c.fill();c.stroke();c.fillStyle="#94bf51";c.beginPath();c.moveTo(-15,-13);c.lineTo(-6,-28);c.lineTo(2,-11);c.fill();c.fillStyle="#f0d74b";c.beginPath();c.arc(25,-7,3,0,Math.PI*2);c.fill();c.strokeStyle="#27352d";c.lineWidth=7;c.beginPath();c.moveTo(-19,16);c.lineTo(-24,30);c.moveTo(12,17);c.lineTo(16,30);c.stroke()}
      else if(e.kind==="spore"){c.fillStyle="#e9d1b0";c.beginPath();c.roundRect(-10,-5,20,37,8);c.fill();c.stroke();c.fillStyle="#b24f5b";c.beginPath();c.ellipse(0,-10,30,20,0,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#ffe5b5";for(let i=-1;i<=1;i++){c.beginPath();c.arc(i*11,-13+(i%2)*5,4,0,Math.PI*2);c.fill()}c.fillStyle="#ffe562";c.beginPath();c.arc(8,7,3,0,Math.PI*2);c.fill()}
      else if(e.kind==="beetle"){c.fillStyle="#405d4d";c.beginPath();c.ellipse(0,5,33,26,0,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#759664";c.beginPath();c.ellipse(-9,0,18,21,-.2,0,Math.PI*2);c.fill();c.strokeStyle="#b8d36e";c.lineWidth=4;c.beginPath();c.moveTo(2,-19);c.lineTo(2,28);c.stroke();c.strokeStyle="#233b31";c.beginPath();c.moveTo(24,-9);c.lineTo(37,-20);c.moveTo(25,2);c.lineTo(40,5);c.stroke()}
      else if(e.kind==="elite"){c.fillStyle="#754a42";c.beginPath();c.roundRect(-35,-24,70,65,12);c.fill();c.stroke();c.fillStyle="#c64d42";c.beginPath();c.ellipse(0,-31,39,27,0,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#f6d38d";for(let i=-2;i<=2;i++){c.beginPath();c.arc(i*13,-35+(i%2)*7,5,0,Math.PI*2);c.fill()}c.fillStyle="#ffdd63";c.beginPath();c.arc(12,-6,5,0,Math.PI*2);c.fill();c.strokeStyle="#c19a56";c.lineWidth=9;c.beginPath();c.moveTo(25,-4);c.lineTo(48,34);c.stroke()}
      else{const glow=c.createRadialGradient(0,-12,3,0,-12,48);glow.addColorStop(0,"#baff64");glow.addColorStop(.22,"#55b95b");glow.addColorStop(1,"#2f533600");c.fillStyle=glow;c.fillRect(-60,-72,120,120);c.fillStyle="#4b663a";c.beginPath();c.roundRect(-58,-54,116,127,20);c.fill();c.stroke();c.fillStyle="#77944a";c.beginPath();c.ellipse(0,-58,57,49,0,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#c4f067";c.beginPath();c.arc(18,-64,7,0,Math.PI*2);c.fill();c.fillStyle="#1a2d20";c.beginPath();c.arc(-18,-64,6,0,Math.PI*2);c.fill();c.strokeStyle="#7c5c3b";c.lineWidth=18;c.beginPath();c.moveTo(-50,-20);c.lineTo(-83,56);c.moveTo(50,-20);c.lineTo(83,56);c.stroke();c.lineWidth=8;for(let i=-2;i<=2;i++){c.beginPath();c.moveTo(i*20,-91);c.quadraticCurveTo(i*30,-125,i*35+(i<0?-14:14),-139-Math.abs(i)*5);c.stroke()}}
      c.restore();
      if(e.elite){c.fillStyle="rgba(13,20,20,.75)";c.fillRect(e.x,e.y-17,e.w,7);c.fillStyle=e.kind==="boss"?"#c86c62":"#c983b2";c.fillRect(e.x,e.y-17,e.w*clamp(e.hp/e.maxHp,0,1),7)}
    };

    const drawPlayer = (c:CanvasRenderingContext2D,p:Player) => {
      if(heroArt.complete&&heroArt.naturalWidth){
        let frame=0;
        if(p.dodgeTimer>2.82)frame=7;
        else if(p.skillPoseTimer>0)frame=p.skillPose;
        else if(p.attackTimer>0){const progress=1-clamp(p.attackTimer/p.attackDuration,0,1);frame=progress<.43?4:5;}
        else if(!p.grounded)frame=3;
        else if(Math.abs(p.vx)>30)frame=1+(Math.floor(state.time*10)%2);
        const cellW=Math.floor(heroArt.naturalWidth/4),cellH=Math.floor(heroArt.naturalHeight/2);
        const sourceY=Math.floor(frame/4)===0?0:heroArt.naturalHeight-cellH;
        const dw=154,dh=174,dx=-dw/2,dy=-dh+101;
        c.save();c.translate(p.x+p.w/2,p.y+p.h/2);c.scale(p.facing,1);
        if(p.hp<=0)c.globalAlpha=.35;else if(p.invincible>0&&Math.floor(state.time*20)%2===0)c.globalAlpha=.45;
        c.drawImage(heroArt,(frame%4)*cellW,sourceY,cellW,cellH,dx,dy,dw,dh);
        c.restore();c.globalAlpha=1;
        if(p.shield>0){c.strokeStyle="#70dafa";c.lineWidth=3;c.beginPath();c.arc(p.x+p.w/2,p.y+p.h/2,48,0,Math.PI*2);c.stroke()}
        return;
      }
      const moving=Math.abs(p.vx)>30&&p.grounded;const step=moving?Math.sin(state.time*15+p.id)*7:0;const bob=moving?Math.abs(Math.sin(state.time*15))*2:0;
      const attacking=p.attackTimer>0;const progress=attacking?1-clamp(p.attackTimer/p.attackDuration,0,1):0;const windup=progress<.34;const swordAngle=attacking?(windup?-2.35+progress*1.5:-1.84+(progress-.34)*4.3):-.72;
      if(p.hp<=0)c.globalAlpha=.35;c.save();c.translate(p.x+p.w/2,p.y+p.h/2+bob);c.scale(p.facing,1);if(p.invincible>0&&Math.floor(state.time*20)%2===0)c.globalAlpha=.45;c.lineJoin="round";c.strokeStyle="#142329";c.lineWidth=4;
      c.strokeStyle="#18262a";c.lineWidth=8;c.beginPath();c.moveTo(-8,24);c.lineTo(-10+step,37);c.moveTo(8,24);c.lineTo(10-step,37);c.stroke();
      c.strokeStyle=p.id===0?"#157d80":"#3e75a7";c.lineWidth=6;c.beginPath();c.moveTo(-15,-15);c.quadraticCurveTo(-35-Math.abs(p.vx)*.04,-18+Math.sin(state.time*8)*4,-48-Math.abs(p.vx)*.05,-7);c.stroke();
      c.fillStyle="#f1ede0";c.beginPath();c.roundRect(-18,-20,36,46,9);c.fill();c.strokeStyle="#46382d";c.lineWidth=4;c.stroke();c.fillStyle=p.id===0?"#b68137":"#3d78a6";c.fillRect(-18,5,36,12);c.strokeRect(-18,5,36,12);c.fillStyle="#d7af59";c.beginPath();c.moveTo(-18,-17);c.lineTo(0,-27);c.lineTo(18,-17);c.lineTo(13,-2);c.lineTo(-13,-2);c.closePath();c.fill();c.stroke();
      c.fillStyle="#f2c89d";c.beginPath();c.arc(0,-34,17,0,Math.PI*2);c.fill();c.stroke();c.fillStyle="#5a3427";c.beginPath();c.moveTo(-18,-39);c.lineTo(-8,-54);c.lineTo(-3,-45);c.lineTo(7,-57);c.lineTo(9,-45);c.lineTo(21,-48);c.lineTo(14,-31);c.quadraticCurveTo(0,-43,-18,-32);c.closePath();c.fill();c.stroke();c.fillStyle="#fff4c0";c.beginPath();c.arc(7,-35,3,0,Math.PI*2);c.fill();c.fillStyle="#25323a";c.beginPath();c.arc(8,-35,1.5,0,Math.PI*2);c.fill();
      c.save();c.translate(10,-5);c.rotate(swordAngle);c.strokeStyle="#4a3028";c.lineWidth=8;c.beginPath();c.moveTo(0,0);c.lineTo(14,0);c.stroke();const blade=c.createLinearGradient(12,0,62,0);blade.addColorStop(0,"#6f8791");blade.addColorStop(.45,"#eaf9f3");blade.addColorStop(1,p.moduleIndex===2?"#67e5ff":p.moduleIndex===1?"#ffc37c":"#fff1aa");c.fillStyle=blade;c.strokeStyle="#26353b";c.lineWidth=3;c.beginPath();c.moveTo(10,-7);c.lineTo(62,-4);c.lineTo(74,0);c.lineTo(62,5);c.lineTo(10,7);c.closePath();c.fill();c.stroke();c.fillStyle="#c59a43";c.fillRect(7,-12,6,24);c.restore();
      c.restore();c.globalAlpha=1;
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
        <div className="combat-rack">
          <div className="module-chip"><kbd>C</kbd><span>{["疾风连刃","破岩重刃","奥术剑锋"][hud.players[0].moduleIndex]}</span></div>
          <div className="rack-slots">
            <div className="rack-slot basic"><kbd>J</kbd><strong>斩</strong><small>连击</small></div>
            <div className="rack-slot gold"><i style={{height:`${clamp(hud.players[0].skillTimers[0]/.65,0,1)*100}%`}}/><kbd>U</kbd><strong>弧</strong><small>{hud.players[0].skillTimers[0]>0?hud.players[0].skillTimers[0].toFixed(1):"10 MP"}</small></div>
            <div className="rack-slot mint"><i style={{height:`${clamp(hud.players[0].skillTimers[1]/1.5,0,1)*100}%`}}/><kbd>I</kbd><strong>旋</strong><small>{hud.players[0].skillTimers[1]>0?hud.players[0].skillTimers[1].toFixed(1):"18 MP"}</small></div>
            <div className="rack-slot blue"><i style={{height:`${clamp(hud.players[0].skillTimers[2]/5,0,1)*100}%`}}/><kbd>O</kbd><strong>盾</strong><small>{hud.players[0].skillTimers[2]>0?hud.players[0].skillTimers[2].toFixed(1):"24 MP"}</small></div>
            <div className="rack-slot dodge"><i style={{height:`${clamp(hud.players[0].dodgeTimer/3.2,0,1)*100}%`}}/><kbd>K</kbd><strong>闪</strong><small>{hud.players[0].dodgeTimer>0?hud.players[0].dodgeTimer.toFixed(1):"就绪"}</small></div>
            <div className="quick-potions"><span className="hp-vial"><kbd>1</kbd> ×{hud.players[0].hpPotions}</span><span className="mp-vial"><kbd>2</kbd> ×{hud.players[0].mpPotions}</span></div>
          </div>
        </div>
        <button className="pause-button" onClick={onSettings}>Ⅱ</button>
      </div>}
      {intro&&<div className="story-overlay"><section><p className="eyebrow">第一章</p><h1>晨曦低语森林</h1><p>森林核心正在被荆棘吞噬。越过溪谷与古树，找到腐化源头。</p><div className="control-guide"><span><kbd>A D</kbd>移动</span><span><kbd>W</kbd>二段跳</span><span><kbd>J</kbd>连击</span><span><kbd>C</kbd>切换攻击模组</span><span><kbd>U I O</kbd>连续技能</span><span><kbd>K</kbd>闪避</span></div><button className="primary" onClick={()=>{setIntro(false);tone(420,.2,"sine")}}>开始冒险</button></section></div>}
      {help&&!intro&&!gameOver&&!victory&&<div className="help-toast">按 C 切换三套攻击模组 · 技能可在魔法充足时快速衔接 <button onClick={()=>setHelp(false)}>知道了</button></div>}
      {gameOver&&<div className="story-overlay"><section><p className="eyebrow warning">冒险暂歇</p><h1>勇者倒下了</h1><p>失败不会损失等级和装备。重整旗鼓，再试一次。</p><button className="primary" onClick={restart}>从检查点重试</button><button className="text-button" onClick={onExit}>返回主菜单</button></section></div>}
      {victory&&<div className="story-overlay victory"><section><p className="eyebrow">森林重现晨光</p><h1>第一章完成</h1><p>森冠守卫恢复了神智。第二章「沉没水晶遗迹」将在后续版本开放。</p><div className="reward-line"><span>章节通关</span><strong>进度已自动保存</strong></div><button className="primary" onClick={onExit}>返回主菜单</button></section></div>}
      <div className="touch-controls"><div className="touch-move">{touchButton("left","◀")}{touchButton("right","▶")}</div><div className="touch-actions">{touchButton("skill1","技")}{touchButton("dodge","闪")}{touchButton("attack","斩")}{touchButton("jump","跃")}</div></div>
      {settingsOpen&&<><SettingsModal settings={settings} update={updateSettings} close={closeSettings}/><button className="exit-in-settings" onClick={onExit}>保存并返回主菜单</button></>}
    </main>
  );
}
