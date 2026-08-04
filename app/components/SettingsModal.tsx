"use client";

export type GameSettings = { music: boolean; musicVolume: number; soundVolume: number; controls: "modern" | "classic" };

export default function SettingsModal({ settings, update, close }: { settings: GameSettings; update: (value: GameSettings) => void; close: () => void }) {
  return (
    <div className="modal-backdrop">
      <section className="modal settings-modal panel">
        <p className="eyebrow">冒险设置</p>
        <h2>声音</h2>
        <label className="toggle-row">
          <span><strong>背景音乐</strong><small>即时开启或关闭</small></span>
          <button className={settings.music ? "toggle on" : "toggle"} onClick={() => update({ ...settings, music: !settings.music })}><i /></button>
        </label>
        <label className="range-row">
          <span>音乐音量</span><output>{settings.musicVolume}%</output>
          <input aria-label="音乐音量" type="range" min="0" max="100" value={settings.musicVolume} onChange={(e) => update({ ...settings, musicVolume: Number(e.target.value) })} />
        </label>
        <label className="range-row">
          <span>音效音量</span><output>{settings.soundVolume}%</output>
          <input aria-label="音效音量" type="range" min="0" max="100" value={settings.soundVolume} onChange={(e) => update({ ...settings, soundVolume: Number(e.target.value) })} />
        </label>
        <h2>操作预设</h2>
        <div className="choice-grid two control-presets">
          <button className={settings.controls === "modern" ? "difficulty active" : "difficulty"} onClick={() => update({ ...settings, controls: "modern" })}><strong>改良操作</strong><small>W 跳跃 · K 闪避</small></button>
          <button className={settings.controls === "classic" ? "difficulty active" : "difficulty"} onClick={() => update({ ...settings, controls: "classic" })}><strong>经典 4399</strong><small>K 跳跃 · Shift 闪避</small></button>
        </div>
        <button className="primary wide" onClick={close}>返回冒险</button>
      </section>
    </div>
  );
}
