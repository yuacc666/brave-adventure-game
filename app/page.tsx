"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import GameCanvas, { type Difficulty, type GameMode, type SaveData } from "./game/GameCanvas";
import SettingsModal, { type GameSettings } from "./components/SettingsModal";
import { LEGACY_SAVE_KEY, SAVE_KEY_V2, migrateSave } from "./game/core/save.mjs";
import menuMusicUrl from "../游戏音乐/主菜单/menu_morning_departure_v1.wav?url";

const SETTINGS_KEY = "hero-adventure-settings-v1";
const defaultSettings: GameSettings = { music: true, musicVolume: 45, soundVolume: 70, controls: "modern" };

function readSave(): SaveData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY_V2) ?? localStorage.getItem(LEGACY_SAVE_KEY);
    if (!raw) return null;
    const migrated = migrateSave(JSON.parse(raw)) as SaveData | null;
    if (migrated) localStorage.setItem(SAVE_KEY_V2, JSON.stringify(migrated));
    return migrated;
  } catch {
    return null;
  }
}

export default function Home() {
  const [screen, setScreen] = useState<"menu" | "setup" | "game">("menu");
  const [mode, setMode] = useState<GameMode>("single");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [save, setSave] = useState<SaveData | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(defaultSettings);
  const menuMusicRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setSave(readSave());
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) setSettings({ ...defaultSettings, ...JSON.parse(raw) });
      } catch {
        // Keep safe defaults when browser storage is unavailable.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    if (!menuMusicRef.current) { const audio=new Audio(menuMusicUrl);audio.loop=true;menuMusicRef.current=audio; }
    const audio=menuMusicRef.current;audio.volume=Math.min(1,settings.musicVolume/100*.62);
    const shouldPlay=screen!=="game"&&settings.music;
    const start=()=>{if(shouldPlay)void audio.play().catch(()=>undefined)};
    if(!shouldPlay)audio.pause();else start();
    window.addEventListener("pointerdown",start,{once:true});window.addEventListener("keydown",start,{once:true});
    return()=>{window.removeEventListener("pointerdown",start);window.removeEventListener("keydown",start);if(screen==="game")audio.pause();};
  },[screen,settings.music,settings.musicVolume]);

  const saveSummary = useMemo(() => {
    if (!save) return "尚未踏上旅途";
    return `Lv.${save.player1.level} · ${save.cleared ? "森林已净化" : "晨曦低语森林"}`;
  }, [save]);

  const begin = (fresh: boolean) => {
    if (fresh) {
      localStorage.removeItem(SAVE_KEY_V2);
      localStorage.removeItem(LEGACY_SAVE_KEY);
      setSave(null);
    }
    setConfirmNew(false);
    setScreen("setup");
  };

  if (screen === "game") {
    return (
      <GameCanvas
        mode={mode}
        difficulty={difficulty}
        initialSave={save}
        settings={settings}
        onSettings={() => setSettingsOpen(true)}
        onSave={(next) => {
          localStorage.setItem(SAVE_KEY_V2, JSON.stringify(next));
          setSave(next);
        }}
        onExit={() => setScreen("menu")}
        settingsOpen={settingsOpen}
        closeSettings={() => setSettingsOpen(false)}
        updateSettings={setSettings}
      />
    );
  }

  if (screen === "setup") {
    return (
      <main className="shell setup-screen">
        <div className="forest-haze" />
        <section className="setup-card panel">
          <button className="back-button" onClick={() => setScreen("menu")}>← 返回</button>
          <p className="eyebrow">第一章 · 出征准备</p>
          <h1>选择冒险方式</h1>
          <div className="choice-grid two">
            <button className={mode === "single" ? "choice active" : "choice"} onClick={() => setMode("single")}>
              <span className="choice-icon">♞</span>
              <strong>单人冒险</strong>
              <small>独自操控一名勇者</small>
            </button>
            <button className={mode === "coop" ? "choice active" : "choice"} onClick={() => setMode("coop")}>
              <span className="choice-icon">♞♞</span>
              <strong>同机双人</strong>
              <small>一台电脑，两套按键</small>
            </button>
          </div>
          <h2>难度</h2>
          <div className="choice-grid three">
            {(["easy", "normal", "hard"] as Difficulty[]).map((item) => (
              <button key={item} className={difficulty === item ? "difficulty active" : "difficulty"} onClick={() => setDifficulty(item)}>
                <strong>{item === "easy" ? "轻松" : item === "normal" ? "普通" : "挑战"}</strong>
                <small>{item === "easy" ? "专注探索" : item === "normal" ? "推荐体验" : "更强敌人"}</small>
              </button>
            ))}
          </div>
          <button className="primary wide" onClick={() => setScreen("game")}>进入晨曦森林</button>
          <p className="setup-tip">单人：A/D移动 · {settings.controls === "classic" ? "K跳跃 · Shift闪避" : "W跳跃 · K闪避"} · J攻击 · S拾取 · 1–4技能 · Q/E药水</p>
        </section>
      </main>
    );
  }

  return (
    <main className="shell menu-screen">
      <div className="sun" />
      <div className="mountains far" />
      <div className="mountains near" />
      <div className="forest-line" />
      <section className="title-area">
        <p className="eyebrow">第一章可玩测试版</p>
        <h1><span>勇者</span>大冒险</h1>
        <p className="subtitle">踏入低语森林，斩断蔓延的腐化</p>
      </section>
      <section className="menu-card panel">
        <button className="primary" disabled={!save} onClick={() => { if (save) { setMode(save.mode ?? "single"); setDifficulty(save.difficulty ?? "normal"); setScreen("game"); } }}>
          <span>继续游戏</span><small>{saveSummary}</small>
        </button>
        <button className="secondary" onClick={() => save ? setConfirmNew(true) : begin(true)}>
          <span>新游戏</span><small>从第一章重新开始</small>
        </button>
        <button className="secondary" onClick={() => setSettingsOpen(true)}>
          <span>设置</span><small>音乐与音效</small>
        </button>
        <button className="locked" disabled><span>在线双人</span><small>正式版前开放</small></button>
      </section>
      <footer>键盘 · 触屏 · 同机双人</footer>

      {confirmNew && (
        <div className="modal-backdrop">
          <section className="modal panel">
            <p className="eyebrow warning">重新开始</p>
            <h2>清除现有冒险进度？</h2>
            <p>等级、装备与第一章进度将被清除，音量设置会保留。</p>
            <div className="modal-actions">
              <button className="secondary" onClick={() => setConfirmNew(false)}>取消</button>
              <button className="danger" onClick={() => begin(true)}>确认新游戏</button>
            </div>
          </section>
        </div>
      )}

      {settingsOpen && <SettingsModal settings={settings} update={setSettings} close={() => setSettingsOpen(false)} />}
    </main>
  );
}
