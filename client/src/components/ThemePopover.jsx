import React, { useEffect, useRef, useState } from 'react';
import { Palette } from 'lucide-react';

const THEMES = [
  { id: 'linear', icon: '🎨', name: '翡翠暗色', desc: '纯净零动效' },
  { id: 'spring', icon: '🌿', name: '春日竹溪', desc: '明快草木绿 · 落叶拂风' },
  { id: 'sakura', icon: '🌸', name: '白樱轻雪', desc: '素白淡樱 · 花瓣旋舞' },
  { id: 'frost', icon: '❄️', name: '霜雪极夜', desc: '冰晶卡片 · 动态积雪抖雪' },
  { id: 'rain', icon: '🌧️', name: '磨砂雨夜', desc: '熏黑玻璃 · 疾雨溅水花' },
  { id: 'forge', icon: '🏗️', name: '极简工业风', desc: '清水水泥灰 · 原木黑铁' },
];

export default function ThemePopover({
  theme,
  onChangeTheme,
  effectRef,
  initialDensity,
  initialSpeed,
}) {
  const [open, setOpen] = useState(false);
  const [density, setDensity] = useState(initialDensity);
  const [speed, setSpeed] = useState(initialSpeed);
  const wrapRef = useRef(null);
  const saveTimerRef = useRef(null);

  const persistDebounced = (nextD, nextS) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      localStorage.setItem('worldtree_effect_density', String(nextD));
      localStorage.setItem('worldtree_effect_speed', String(nextS));
    }, 200);
  };

  const handleDensity = (val) => {
    effectRef.current.density = val;
    setDensity(val);
    persistDebounced(val, speed);
  };

  const handleSpeed = (val) => {
    effectRef.current.speed = val;
    setSpeed(val);
    persistDebounced(density, val);
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activeTheme = THEMES.find((t) => t.id === theme) || THEMES[0];
  const densityLabel =
    theme === 'frost'
      ? '❄️ 雪量密度'
      : theme === 'rain'
        ? '🌧️ 雨量密度'
        : theme === 'spring'
          ? '🍃 落叶密度'
          : theme === 'sakura'
            ? '🌸 花瓣密度'
            : '💡 微尘数量';
  const speedLabel =
    theme === 'frost'
      ? '🌬️ 飘落速度'
      : theme === 'rain'
        ? '⚡ 疾雨速度'
        : theme === 'spring'
          ? '🍃 微风速度'
          : theme === 'sakura'
            ? '🌬️ 拂风速度'
            : '✨ 漂浮速度';

  const densityPct = ((density - 0.2) / (2.2 - 0.2)) * 100;
  const speedPct = ((speed - 0.3) / (2.2 - 0.3)) * 100;

  return (
    <div className="theme-popover-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`sm theme-trigger-btn ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title={`当前主题：${activeTheme.name}（点击切换与调节特效）`}
      >
        <Palette size={13} />
        <span>主题</span>
      </button>

      <div
        className={`theme-popover ${open ? 'open' : ''}`}
        role="dialog"
        aria-label="主题与特效设置"
        aria-hidden={!open}
      >
          <div className="theme-popover-head">
            <span>界面主题</span>
            <span className="muted-xs">{activeTheme.icon} {activeTheme.name}</span>
          </div>

          <div className="theme-option-list">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`theme-option-item ${theme === t.id ? 'selected' : ''}`}
                onClick={() => onChangeTheme(t.id)}
              >
                <span className="theme-opt-icon">{t.icon}</span>
                <span className="theme-opt-text">
                  <strong>{t.name}</strong>
                  <small>{t.desc}</small>
                </span>
                {theme === t.id && <span className="theme-opt-dot" />}
              </button>
            ))}
          </div>

          {theme !== 'linear' && (
            <div className="theme-sliders">
              <div className="slider-row">
                <div className="slider-meta">
                  <span>{densityLabel}</span>
                  <span className="slider-val">{Math.round(density * 100)}%</span>
                </div>
                <input
                  type="range"
                  className="silky-range"
                  min={0.2}
                  max={2.2}
                  step={0.02}
                  value={density}
                  style={{ '--pct': `${densityPct.toFixed(1)}%` }}
                  onChange={(e) => handleDensity(Number(e.target.value))}
                />
              </div>

              <div className="slider-row">
                <div className="slider-meta">
                  <span>{speedLabel}</span>
                  <span className="slider-val">{speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  className="silky-range"
                  min={0.3}
                  max={2.2}
                  step={0.02}
                  value={speed}
                  style={{ '--pct': `${speedPct.toFixed(1)}%` }}
                  onChange={(e) => handleSpeed(Number(e.target.value))}
                />
              </div>
            </div>
          )}
        </div>
    </div>
  );
}
