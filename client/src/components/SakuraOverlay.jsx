import React, { useEffect, useRef } from 'react';

const SAKURA_TARGET_SELECTOR =
  '.branch-card, .log-card, .connect-card, .config-section, .config-accordion, .flyout-trigger, .block-card, .drawer, .empty-monitor';

const PETAL_PALETTE = [
  '232, 146, 170', // soft sakura blush
  '242, 178, 196', // pale cherry blossom pink
  '214, 122, 148', // gentle rose-sakura accent
  '247, 204, 216', // airy snow-blush petal
];

export default function SakuraOverlay({ density = 1, speed = 1, effectRef = null }) {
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

    // Ambient tumbling sakura petals
    const basePetalCount = width < 768 ? 28 : 48;
    const makePetal = (randomY = false) => {
      const depth = Math.random();
      return {
        x: Math.random() * (width + 160) - 40,
        y: randomY ? Math.random() * height : -18 - Math.random() * 90,
        size: 4.5 + depth * 5.2,
        vx: -(0.45 + depth * 0.7),
        vy: 0.65 + depth * 0.95,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.04,
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 0.03 + Math.random() * 0.035,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.4 + depth * 0.65,
        alpha: 0.38 + depth * 0.5,
        tint: PETAL_PALETTE[Math.floor(Math.random() * PETAL_PALETTE.length)],
      };
    };

    const initDensity = effectRef?.current?.density ?? densityRef.current;
    const petals = Array.from({ length: Math.round(basePetalCount * initDensity) }, () => makePetal(true));

    // Interactive swirling petals scattered when hovering/clicking cards
    const swirlPetals = [];
    const MAX_SWIRL = 110;

    const spawnSwirl = (rect, intensity = 1) => {
      const count = Math.min(14, Math.max(5, Math.round(7 * intensity)));
      for (let i = 0; i < count; i++) {
        if (swirlPetals.length >= MAX_SWIRL) swirlPetals.shift();
        swirlPetals.push({
          x: rect.left + 12 + Math.random() * Math.max(12, rect.width - 24),
          y: rect.top + (Math.random() - 0.25) * 10,
          size: 4 + Math.random() * 4.8,
          vx: (Math.random() - 0.65) * (3.0 * intensity),
          vy: -(0.9 + Math.random() * 1.8) * intensity,
          gravity: 0.048 + Math.random() * 0.03,
          drag: 0.982,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.14,
          flip: Math.random() * Math.PI * 2,
          flipSpeed: 0.08 + Math.random() * 0.06,
          life: 1,
          decay: 0.011 + Math.random() * 0.009,
          tint: PETAL_PALETTE[Math.floor(Math.random() * PETAL_PALETTE.length)],
        });
      }
    };

    const lastMap = new WeakMap();
    const triggerSwirl = (el, intensity = 1, isClick = false) => {
      if (!el || !(el instanceof HTMLElement)) return;
      const now = performance.now();
      const prev = lastMap.get(el) || 0;
      if (now - prev < (isClick ? 190 : 480)) return;
      lastMap.set(el, now);

      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.bottom < 0 || rect.top > height) return;
      spawnSwirl(rect, intensity);
    };

    const handlePointerEnter = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(SAKURA_TARGET_SELECTOR)) {
        triggerSwirl(target, 0.95, false);
      }
    };

    const handlePointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const card = target.closest(SAKURA_TARGET_SELECTOR);
      if (card) triggerSwirl(card, 1.35, true);
    };

    let breezeBias = 0;
    let lastMouseX = null;
    const handlePointerMove = (e) => {
      if (lastMouseX !== null) {
        breezeBias = Math.max(-1.4, Math.min(1.4, breezeBias + (e.clientX - lastMouseX) * 0.008));
      }
      lastMouseX = e.clientX;
    };

    window.addEventListener('resize', resize);
    document.addEventListener('pointerenter', handlePointerEnter, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    // Authentic notched cherry blossom petal silhouette with 3D flip
    const drawSakuraPetal = (x, y, size, angle, flip, tint, alpha) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const scaleY = 0.3 + Math.abs(Math.cos(flip)) * 0.7;
      ctx.scale(1, scaleY);

      ctx.beginPath();
      ctx.moveTo(0, size * 0.65);
      ctx.bezierCurveTo(-size * 0.85, size * 0.15, -size * 0.65, -size * 0.75, -size * 0.16, -size * 0.62);
      ctx.lineTo(0, -size * 0.36); // characteristic sakura petal notch
      ctx.lineTo(size * 0.16, -size * 0.62);
      ctx.bezierCurveTo(size * 0.65, -size * 0.75, size * 0.85, size * 0.15, 0, size * 0.65);
      ctx.closePath();

      ctx.fillStyle = `rgba(${tint}, ${alpha.toFixed(3)})`;
      ctx.fill();
      ctx.restore();
    };

    let rafId = 0;
    let tick = 0;
    let lastTime = performance.now();

    const render = (now) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      const dt = Math.min(2.2, Math.max(0.3, (now - lastTime) / 16.667));
      lastTime = now;
      tick += 1;
      breezeBias *= 0.96;

      const curDensity = Math.max(0.2, Math.min(2.5, Number(effectRef?.current?.density ?? densityRef.current) || 1));
      const curSpeed = Math.max(0.3, Math.min(2.5, Number(effectRef?.current?.speed ?? speedRef.current) || 1));
      const targetCount = Math.round(basePetalCount * curDensity);
      while (petals.length < targetCount) petals.push(makePetal(true));
      if (petals.length > targetCount) petals.length = targetCount;

      ctx.clearRect(0, 0, width, height);

      const step = curSpeed * dt;

      // 1. Ambient drifting sakura petals
      for (let i = 0; i < petals.length; i++) {
        const p = petals[i];
        p.x += (p.vx + Math.sin(tick * 0.022 + p.swayPhase) * p.swayAmp) * step + breezeBias * 0.4;
        p.y += p.vy * step;
        p.angle += p.spin * step;
        p.flip += p.flipSpeed * step;

        if (p.y > height + 24 || p.x < -40) {
          petals[i] = makePetal(false);
          continue;
        }
        if (p.x > width + 60) p.x = -20;

        drawSakuraPetal(p.x, p.y, p.size, p.angle, p.flip, p.tint, p.alpha);
      }

      // 2. Interactive breeze-swirled petals
      for (let i = swirlPetals.length - 1; i >= 0; i--) {
        const s = swirlPetals[i];
        s.vy += s.gravity * dt;
        s.vx *= s.drag;
        s.x += (s.vx + breezeBias * 0.3) * dt;
        s.y += s.vy * dt;
        s.angle += s.spin * dt;
        s.flip += s.flipSpeed * dt;
        s.life -= s.decay * dt;

        if (s.life <= 0 || s.y > height + 24) {
          swirlPetals.splice(i, 1);
          continue;
        }
        drawSakuraPetal(s.x, s.y, s.size, s.angle, s.flip, s.tint, s.life * 0.9);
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
