import React, { useEffect, useRef } from 'react';

const LOFT_TARGET_SELECTOR =
  '.branch-card, .log-card, .connect-card, .config-section, .config-accordion, .flyout-trigger, .block-card, .drawer';

export default function ForgeOverlay({ density = 1, speed = 1, effectRef = null }) {
  const canvasRef = useRef(null);
  const densityRef = useRef(density);
  const speedRef = useRef(speed);
  densityRef.current = density;
  speedRef.current = speed;

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    // Floating warm dust motes suspended in Edison tungsten light beams
    const baseMoteCount = width < 768 ? 36 : 64;
    const makeMote = () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.7 + Math.random() * 1.7,
      vx: (Math.random() - 0.5) * 0.18,
      vy: (Math.random() - 0.5) * 0.14 - 0.04,
      phase: Math.random() * Math.PI * 2,
      swayFreq: 0.006 + Math.random() * 0.01,
      swayAmp: 0.12 + Math.random() * 0.25,
      twinklePhase: Math.random() * Math.PI * 2,
      baseAlpha: 0.18 + Math.random() * 0.45,
    });
    const initDensity = effectRef?.current?.density ?? densityRef.current;
    const motes = Array.from({ length: Math.round(baseMoteCount * initDensity) }, makeMote);

    // Subtle stirred dust puff when hovering/clicking vintage iron shelves (cards)
    const puffMotes = [];
    const MAX_PUFF = 140;

    const spawnDustPuff = (rect, intensity = 1) => {
      const count = Math.min(18, Math.max(8, Math.round(10 * intensity)));
      for (let i = 0; i < count; i++) {
        if (puffMotes.length >= MAX_PUFF) puffMotes.shift();
        puffMotes.push({
          x: rect.left + 10 + Math.random() * Math.max(12, rect.width - 20),
          y: rect.top + (Math.random() - 0.3) * 8,
          vx: (Math.random() - 0.5) * 0.9 * intensity,
          vy: -0.25 - Math.random() * 0.65 * intensity,
          drag: 0.982,
          r: 0.8 + Math.random() * 1.6,
          life: 1,
          decay: 0.01 + Math.random() * 0.01,
          wobble: Math.random() * Math.PI * 2,
        });
      }
    };

    // Subtle Edison filament warmth flicker on click
    let lampPulse = 0;
    const lastMap = new WeakMap();

    const triggerShelfStir = (el, intensity = 1, isClick = false) => {
      if (!el || !(el instanceof HTMLElement)) return;
      const now = performance.now();
      const prev = lastMap.get(el) || 0;
      if (now - prev < (isClick ? 200 : 520)) return;
      lastMap.set(el, now);

      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.bottom < 0 || rect.top > height) return;
      spawnDustPuff(rect, intensity);
      if (isClick) {
        lampPulse = 0.28;
      }
    };

    const handlePointerEnter = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(LOFT_TARGET_SELECTOR)) {
        triggerShelfStir(target, 0.85, false);
      }
    };

    const handlePointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const card = target.closest(LOFT_TARGET_SELECTOR);
      if (card) triggerShelfStir(card, 1.25, true);
    };

    let breezeX = 0;
    let lastMouseX = null;
    const handlePointerMove = (e) => {
      if (lastMouseX !== null) {
        breezeX = Math.max(-0.9, Math.min(0.9, breezeX + (e.clientX - lastMouseX) * 0.005));
      }
      lastMouseX = e.clientX;
    };

    window.addEventListener('resize', resize);
    document.addEventListener('pointerenter', handlePointerEnter, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    let rafId = 0;
    let tick = 0;

    // Warm Edison pendant lamp positions (normalized X)
    const lamps = [0.22, 0.72];

    const render = () => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;
      tick += 1;
      breezeX *= 0.96;
      lampPulse *= 0.92;

      ctx.clearRect(0, 0, width, height);

      // 1. Subtle architectural skylight shaft from top (clean neutral studio light, zero orange)
      const baseStrength = 0.038 + Math.sin(tick * 0.015) * 0.005 + lampPulse * 0.03;
      const coneR = Math.min(width * 0.48, 520);
      const grad = ctx.createRadialGradient(width * 0.5, -20, 20, width * 0.5, height * 0.24, coneR);
      grad.addColorStop(0, `rgba(242, 238, 230, ${(baseStrength * 1.4).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(218, 214, 206, ${(baseStrength * 0.45).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(218, 214, 206, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height * 0.65);

      // 2. Ambient warm dust motes (independent density & speed)
      const curDensity = Math.max(0.2, Math.min(2.5, Number(effectRef?.current?.density ?? densityRef.current) || 1));
      const curSpeed = Math.max(0.3, Math.min(2.5, Number(effectRef?.current?.speed ?? speedRef.current) || 1));
      const targetCount = Math.round(baseMoteCount * curDensity);
      while (motes.length < targetCount) motes.push(makeMote());
      if (motes.length > targetCount) motes.length = targetCount;

      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x += (m.vx + Math.sin(tick * m.swayFreq + m.phase) * m.swayAmp) * curSpeed + breezeX * 0.25;
        m.y += (m.vy + Math.cos(tick * m.swayFreq * 0.8 + m.phase) * 0.08) * curSpeed;

        if (m.x < -10) m.x = width + 8;
        if (m.x > width + 10) m.x = -8;
        if (m.y < -10) m.y = height + 8;
        if (m.y > height + 10) m.y = -8;

        // Calculate illumination from nearest pendant lamp
        let lightBoost = 0.35;
        for (let l = 0; l < lamps.length; l++) {
          const dx = m.x - width * lamps[l];
          const dy = m.y;
          const dist = Math.hypot(dx * 0.9, dy * 0.75);
          const influence = Math.max(0, 1 - dist / 420);
          if (influence > lightBoost) lightBoost = influence;
        }

        const twinkle = 0.7 + Math.sin(tick * 0.05 + m.twinklePhase) * 0.3;
        const a = Math.min(0.85, m.baseAlpha * (0.45 + lightBoost * 1.15) * twinkle);

        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(232, 228, 220, ${(a * 0.65).toFixed(3)})`;
        ctx.fill();
      }

      // 3. Stirred golden dust puffs
      for (let i = puffMotes.length - 1; i >= 0; i--) {
        const p = puffMotes[i];
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.wobble += 0.08;
        p.x += p.vx + Math.sin(p.wobble) * 0.16 + breezeX * 0.2;
        p.y += p.vy;
        p.life -= p.decay;

        if (p.life <= 0) {
          puffMotes.splice(i, 1);
          continue;
        }

        const a = Math.max(0, p.life * 0.72);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(232, 226, 216, ${(a * 0.7).toFixed(3)})`;
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('pointerenter', handlePointerEnter, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall-canvas" aria-hidden="true" />;
}
