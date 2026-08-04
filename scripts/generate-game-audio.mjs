import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const RATE = 22050;
const TAU = Math.PI * 2;

function note(name) {
  const names = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
  const match = name.match(/^([A-G]#?)(\d)$/);
  return 440 * Math.pow(2, ((match ? names[match[1]] + (Number(match[2]) + 1) * 12 : 69) - 69) / 12);
}

function makeTrack(seconds) { return new Float32Array(Math.ceil(seconds * RATE)); }
function mix(buffer, time, duration, frequency, volume, type = "pluck") {
  const start = Math.floor(time * RATE), count = Math.floor(duration * RATE);
  for (let i = 0; i < count && start + i < buffer.length; i++) {
    const t = i / RATE, phase = TAU * frequency * t;
    const attack = Math.min(1, t / .018), release = Math.min(1, (duration - t) / .08);
    let wave = 0;
    if (type === "pluck") wave = (Math.sin(phase) + .36 * Math.sin(phase * 2) + .16 * Math.sin(phase * 3)) * Math.exp(-3.8 * t / duration);
    if (type === "flute") wave = Math.sin(phase + .04 * Math.sin(TAU * 5.2 * t)) + .18 * Math.sin(phase * 2);
    if (type === "bass") wave = Math.sin(phase) + .25 * Math.sin(phase * .5);
    if (type === "bell") wave = Math.sin(phase) + .42 * Math.sin(phase * 2.01) + .22 * Math.sin(phase * 3.98);
    buffer[start + i] += wave * volume * attack * Math.max(0, release);
  }
}
function noise(buffer, time, duration, volume, decay = 16) {
  const start = Math.floor(time * RATE), count = Math.floor(duration * RATE);
  let seed = 1234567 + start;
  for (let i = 0; i < count && start + i < buffer.length; i++) {
    seed = (seed * 16807) % 2147483647;
    buffer[start + i] += ((seed / 2147483647) * 2 - 1) * volume * Math.exp(-decay * i / RATE);
  }
}
function chord(buffer, time, duration, notes, volume = .08) { notes.forEach((n, i) => mix(buffer, time + i * .018, duration, note(n), volume, "flute")); }
function finish(buffer) {
  let peak = .001;
  for (const v of buffer) peak = Math.max(peak, Math.abs(v));
  const gain = .86 / peak;
  for (let i = 0; i < buffer.length; i++) buffer[i] = Math.tanh(buffer[i] * gain * 1.15) * .88;
  return buffer;
}
function wav(buffer) {
  const out = Buffer.alloc(44 + buffer.length * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + buffer.length * 2, 4); out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(buffer.length * 2, 40);
  for (let i = 0; i < buffer.length; i++) out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(buffer[i] * 32767))), 44 + i * 2);
  return out;
}
function save(path, buffer) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, wav(finish(buffer))); }

function song({ bpm, bars, progression, melody, energetic = false }) {
  const beat = 60 / bpm, total = bars * 4 * beat, b = makeTrack(total + .05);
  for (let bar = 0; bar < bars; bar++) {
    const t = bar * 4 * beat, ch = progression[bar % progression.length];
    chord(b, t, 3.92 * beat, ch, energetic ? .07 : .055);
    mix(b, t, 1.4 * beat, ch[0].replace(/\d/, energetic ? "2" : "3"), energetic ? .14 : .1, "bass");
    mix(b, t + 2 * beat, 1.2 * beat, ch[0].replace(/\d/, energetic ? "2" : "3"), energetic ? .12 : .08, "bass");
    for (let k = 0; k < 8; k++) mix(b, t + k * beat / 2, beat * .38, note(ch[k % ch.length]) * (k % 2 ? 2 : 1), energetic ? .075 : .06, "pluck");
    for (let k = 0; k < 4; k++) {
      const n = melody[(bar * 4 + k) % melody.length];
      mix(b, t + k * beat, beat * .82, note(n), energetic ? .12 : .105, k % 3 === 0 ? "bell" : "flute");
      if (energetic || k === 0 || k === 2) noise(b, t + k * beat, .07, energetic ? .045 : .022, 26);
    }
  }
  return b.subarray(0, Math.floor(total * RATE));
}

const root = process.cwd();
save(join(root, "游戏音乐/主菜单/menu_morning_departure_v1.wav"), song({ bpm: 90, bars: 16, progression: [["C4","E4","G4"],["G3","B3","D4"],["A3","C4","E4"],["F3","A3","C4"]], melody: ["E5","G5","A5","G5","D5","E5","G5","E5","C5","E5","A5","G5","F5","E5","D5","G5"] }));
save(join(root, "游戏音乐/第一章地图/ch01_singing_forest_v1.wav"), song({ bpm: 112, bars: 24, progression: [["D4","F#4","A4"],["A3","C#4","E4"],["B3","D4","F#4"],["G3","B3","D4"]], melody: ["F#5","A5","B5","A5","E5","F#5","A5","F#5","D5","F#5","B5","A5","G5","F#5","E5","A5"] }));
save(join(root, "游戏音乐/BOSS战/ch01_forest_crown_trial_v1.wav"), song({ bpm: 126, bars: 20, energetic: true, progression: [["E3","G3","B3"],["C3","E3","G3"],["D3","F#3","A3"],["B2","D#3","F#3"]], melody: ["B4","E5","G5","F#5","E5","B4","D5","E5","G5","A5","G5","E5","F#5","E5","D5","B4"] }));

function sfx(path, duration, parts, burst) { const b = makeTrack(duration); parts.forEach(p => mix(b, ...p)); if (burst) noise(b, ...burst); save(join(root, path), b); }
sfx("游戏音乐/结算与短旋律/victory_v1.wav", 4.2, [[0,.5,note("C5"),.2,"bell"],[.45,.5,note("E5"),.2,"bell"],[.9,.6,note("G5"),.22,"bell"],[1.45,1.2,note("C6"),.25,"bell"]]);
sfx("游戏音乐/结算与短旋律/level_up_v1.wav", 2.2, [[0,.35,note("D5"),.2,"bell"],[.28,.35,note("F#5"),.2,"bell"],[.56,.35,note("A5"),.22,"bell"],[.84,.8,note("D6"),.25,"bell"]]);
sfx("游戏音效/掉落拾取/pickup_xp_v1.wav", .65, [[0,.25,note("E6"),.18,"bell"],[.18,.35,note("A6"),.2,"bell"]]);
sfx("游戏音效/掉落拾取/pickup_hp_v1.wav", .7, [[0,.5,note("C5"),.17,"flute"],[.16,.48,note("E5"),.15,"bell"]]);
sfx("游戏音效/掉落拾取/pickup_mp_v1.wav", .75, [[0,.5,note("D5"),.16,"bell"],[.2,.5,note("A5"),.18,"bell"]]);
sfx("游戏音效/掉落拾取/pickup_gear_v1.wav", .8, [[0,.55,note("G5"),.17,"bell"],[.22,.55,note("D6"),.2,"bell"]], [0,.08,.035,30]);
sfx("游戏音效/主角动作/dodge_v1.wav", .3, [[0,.22,note("A4"),.12,"pluck"]], [0,.18,.05,18]);
sfx("游戏音效/战斗命中/light_hit_v1.wav", .24, [[0,.16,note("E4"),.1,"pluck"]], [0,.12,.08,25]);
sfx("游戏音效/战斗命中/heavy_hit_v1.wav", .38, [[0,.3,note("A2"),.18,"bass"]], [0,.22,.13,14]);
sfx("游戏音效/怪物/warning_v1.wav", .7, [[0,.55,note("D4"),.12,"bell"],[.22,.38,note("D5"),.09,"bell"]]);

