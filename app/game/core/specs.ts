export const PLAYER_MAX_HP = 120;
export const PLAYER_MAX_MP = 80;
export const FIXED_STEP = 1 / 60;
export const MAX_CATCH_UP_STEPS = 4;

export const BASIC_SWORD = {
  powers: [0.72, 0.78, 0.9, 1.3],
  durations: [0.3, 0.32, 0.36, 0.46],
  activeAt: [0.38, 0.4, 0.43, 0.48],
  bufferMs: 120,
  bufferOpen: 0.55,
  resetSeconds: 0.62,
  finalKnockback: 120,
  range: 92,
} as const;

export const PLAYER_SKILLS = [
  { id: "impact", name: "冲击斩", mp: 12, cooldown: 6, power: 1.75 },
  { id: "spin", name: "旋转斩", mp: 22, cooldown: 8, power: 0.62 },
  { id: "wave", name: "冲击波", mp: 18, cooldown: 7, power: 1.45 },
  { id: "quake", name: "大地震动", mp: 30, cooldown: 13, power: 2.35 },
] as const;

export type EnemyKind = "slime" | "wolf" | "spore" | "beetle" | "elite" | "boss";
export type AttackRole = "melee" | "ranged" | "defense" | "weakness";
export type EnemyAttackSpec = {
  id: string; name: string; role: AttackRole; range: number; prep: number; active: number; recover: number;
  cooldown: number; damageRatio: number; knockback?: number; tracking?: boolean; major?: boolean;
};

export const ATTACK_COLORS: Record<AttackRole, string> = {
  melee: "#ff6b32", ranged: "#b34cff", defense: "#c99a43", weakness: "#b8df45",
};

export const ENEMY_ATTACKS: Record<EnemyKind, EnemyAttackSpec[]> = {
  slime: [
    { id:"pounce", name:"弹身扑击", role:"melee", range:145, prep:.72, active:.22, recover:.72, cooldown:2.4, damageRatio:.065, knockback:75 },
    { id:"gel", name:"晨露胶痕", role:"ranged", range:180, prep:.85, active:.2, recover:.65, cooldown:5, damageRatio:.025 },
  ],
  wolf: [
    { id:"bite", name:"撕咬", role:"melee", range:82, prep:.48, active:.18, recover:.62, cooldown:2.1, damageRatio:.08, knockback:80 },
    { id:"wolfCharge", name:"伏低冲刺", role:"melee", range:350, prep:.9, active:.72, recover:.8, cooldown:5.2, damageRatio:.1, knockback:120 },
    { id:"sideHop", name:"侧跃换位", role:"defense", range:180, prep:.3, active:.35, recover:.45, cooldown:4.2, damageRatio:0 },
  ],
  spore: [
    { id:"arcSpore", name:"抛物线孢子", role:"ranged", range:620, prep:1.05, active:.2, recover:.8, cooldown:3.6, damageRatio:.075 },
    { id:"backPowder", name:"后跳孢粉", role:"ranged", range:145, prep:.55, active:.25, recover:.7, cooldown:4.8, damageRatio:.055, knockback:70 },
  ],
  beetle: [
    { id:"shellLift", name:"甲壳震顶", role:"melee", range:105, prep:.78, active:.22, recover:.82, cooldown:3.4, damageRatio:.09, knockback:110 },
    { id:"beetleCharge", name:"苔角冲撞", role:"melee", range:360, prep:1, active:.78, recover:1, cooldown:5.8, damageRatio:.115, knockback:140 },
  ],
  elite: [
    { id:"spear", name:"菌矛突刺", role:"melee", range:170, prep:.88, active:.2, recover:.85, cooldown:3.2, damageRatio:.12, knockback:130 },
    { id:"counter", name:"菌盾反击", role:"defense", range:125, prep:.72, active:.28, recover:1, cooldown:6.5, damageRatio:.14, knockback:150 },
    { id:"crownWave", name:"赤冠震荡", role:"ranged", range:320, prep:1.25, active:.35, recover:1, cooldown:7.5, damageRatio:.1, major:true },
  ],
  boss: [
    { id:"sweep", name:"木臂横扫", role:"melee", range:300, prep:1.5, active:.25, recover:.9, cooldown:4.5, damageRatio:.14, knockback:150 },
    { id:"slam", name:"双臂砸地", role:"melee", range:300, prep:1.7, active:.75, recover:1.1, cooldown:6, damageRatio:.17, knockback:90, major:true },
    { id:"corePulse", name:"核心直线脉冲", role:"ranged", range:750, prep:1.6, active:.2, recover:.8, cooldown:7, damageRatio:.14 },
    { id:"vines", name:"藤蔓缠地", role:"ranged", range:720, prep:1.5, active:.2, recover:.6, cooldown:8, damageRatio:.03, major:true },
    { id:"antlerSpore", name:"鹿角散射孢枝", role:"ranged", range:760, prep:1.8, active:.3, recover:.7, cooldown:9, damageRatio:.07, major:true },
    { id:"rootBurst", name:"根核爆震", role:"melee", range:780, prep:2, active:1.5, recover:1.5, cooldown:13, damageRatio:.09, major:true },
  ],
};

export const ENEMY_STATS: Record<EnemyKind, { hp:number; speed:number; w:number; h:number; guard?:number }> = {
  slime:{hp:42,speed:78,w:55,h:44}, wolf:{hp:70,speed:128,w:64,h:48}, spore:{hp:55,speed:58,w:50,h:56},
  beetle:{hp:100,speed:64,w:64,h:52}, elite:{hp:330,speed:72,w:82,h:92,guard:100}, boss:{hp:3200,speed:70,w:220,h:178,guard:100},
};

export const BOSS_PHASES = { second: .7, third: .35, staggerSeconds: 1.2, weakMultiplier: 1.15, staggerGrace: 2.5 } as const;

export const difficultyScale = {
  easy:{hp:.82,damage:.75,loot:.9}, normal:{hp:1,damage:1,loot:1}, hard:{hp:1.25,damage:1.15,loot:1.15},
} as const;
