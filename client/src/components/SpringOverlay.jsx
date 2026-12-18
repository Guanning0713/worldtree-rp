import React, { useEffect, useRef } from 'react';

const SPRING_TARGET_SELECTOR =
  '.branch-card, .log-card, .connect-card, .config-section, .config-accordion, .flyout-trigger, .block-card, .drawer, .empty-monitor';

const LEAF_PALETTE = [
  '46, 158, 79',   // vibrant fresh spring green
  '74, 184, 82',   // sunlit meadow leaf green
  '122, 201, 67',  // warm sunlit sprout lime
  '34, 139, 73',   // crisp foliage emerald
];

export default function SpringOverlay({ density = 1, speed = 1, effectRef = null }) {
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

    // Ambient drifting tender bamboo/spring leaves
    const baseLeafCount = width < 768 ? 22 : 38;
    const makeLeaf = (randomY = false) => {
      const depth = Math.random();
      return {
        x: Math.random() * (width + 120) - 40,
        y: randomY ? Math.random() * height : -18 - Math.random() * 80,
        len: 7 + depth * 9,
        wid: 2.3 + depth * 2.4,
        vx: -(0.35 + depth * 0.55),
        vy: 0.55 + depth * 0.85,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.035,
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 0.025 + Math.random() * 0.03,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.35 + depth * 0.55,
        alpha: 0.32 + depth * 0.48,
        tint: LEAF_PALETTE[Math.floor(Math.random() * LEAF_PALETTE.length)],
      };
    };

    // Soft sunlit pollen / spring mist motes
    const baseMoteCount = width < 768 ? 24 : 44;
    const makeMote = () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 1.6,
      vx: (Math.random() - 0.5) * 0.22 - 0.08,
      vy: (Math.random() - 0.5) * 0.18 - 0.06,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.38,
    });

    const initDensity = effectRef?.current?.density ?? densityRef.current;
    const leaves = Array.from({ length: Math.round(baseLeafCount * initDensity) }, () => makeLeaf(true));
    const motes = Array.from({ length: Math.round(baseMoteCount * initDensity) }, makeMote);

    // Interactive breeze-fluttered leaves & sunlit pollen on card hover/click
    const burstLeaves = [];
    const MAX_BURST = 90;

    const spawnBreezeFlutter = (rect, intensity = 1) => {
      const count = Math.min(10, Math.max(4, Math.round(5 * intensity)));
      for (let i = 0; i < count; i++) {
        if (burstLeaves.length >= MAX_BURST) burstLeaves.shift();
        burstLeaves.push({
          x: rect.left + 12 + Math.random() * Math.max(12, rect.width - 24),
          y: rect.top + (Math.random() - 0.2) * 8,
          len: 6 + Math.random() * 7,
          wid: 2.0 + Math.random() * 2.0,
          vx: (Math.random() - 0.65) * (2.6 * intensity),
          vy: -(0.6 + Math.random() * 1.5) * intensity,
          gravity: 0.045 + Math.random() * 0.025,
          drag: 0.982,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.11,
          flip: Math.random() * Math.PI * 2,
          flipSpeed: 0.07 + Math.random() * 0.05,
          life: 1,
          decay: 0.011 + Math.random() * 0.009,
          tint: LEAF_PALETTE[Math.floor(Math.random() * LEAF_PALETTE.length)],
        });
      }
    };

    const lastMap = new WeakMap();
    const triggerFlutter = (el, intensity = 1, isClick = false) => {
      if (!el || !(el instanceof HTMLElement)) return;
      const now = performance.now();
      const prev = lastMap.get(el) || 0;
      if (now - prev < (isClick ? 200 : 520)) return;
      lastMap.set(el, now);

      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.bottom < 0 || rect.top > height) return;
      spawnBreezeFlutter(rect, intensity);
    };

    const handlePointerEnter = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(SPRING_TARGET_SELECTOR)) {
        triggerFlutter(target, 0.9, false);
      }
    };

    const handlePointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const card = target.closest(SPRING_TARGET_SELECTOR);
      if (card) triggerFlutter(card, 1.35, true);
    };

    let breezeBias = 0;
    let lastMouseX = null;
    const handlePointerMove = (e) => {
      if (lastMouseX !== null) {
        breezeBias = Math.max(-1.2, Math.min(1.2, breezeBias + (e.clientX - lastMouseX) * 0.007));
      }
      lastMouseX = e.clientX;
    };

    window.addEventListener('resize', resize);
    document.addEventListener('pointerenter', handlePointerEnter, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const drawBambooLeaf = (x, y, len, wid, angle, flip, tint, alpha) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const scaleY = 0.28 + Math.abs(Math.cos(flip)) * 0.72;
      ctx.scale(1, scaleY);

      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.quadraticCurveTo(0, -wid, len * 0.5, 0);
      ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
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

      const targetLeaves = Math.round(baseLeafCount * curDensity);
      while (leaves.length < targetLeaves) leaves.push(makeLeaf(true));
      if (leaves.length > targetLeaves) leaves.length = targetLeaves;

      const targetMotes = Math.round(baseMoteCount * curDensity);
      while (motes.length < targetMotes) motes.push(makeMote());
      if (motes.length > targetMotes) motes.length = targetMotes;

      ctx.clearRect(0, 0, width, height);

      const step = curSpeed * dt;

      // 1. Batched sunlit pollen motes
      ctx.beginPath();
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x += (m.vx + Math.sin(tick * 0.015 + m.phase) * 0.16) * step + breezeBias * 0.18;
        m.y += m.vy * step;
        if (m.x < -10) m.x = width + 8;
        if (m.x > width + 10) m.x = -8;
        if (m.y < -10) m.y = height + 8;
        if (m.y > height + 10) m.y = -8;
        ctx.moveTo(m.x + m.r, m.y);
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(250, 204, 21, 0.42)';
      ctx.fill();

      // 2. Ambient drifting tender bamboo leaves
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        l.x += (l.vx + Math.sin(tick * 0.02 + l.swayPhase) * l.swayAmp) * step + breezeBias * 0.35;
        l.y += l.vy * step;
        l.angle += l.spin * step;
        l.flip += l.flipSpeed * step;

        if (l.y > height + 24 || l.x < -40) {
          leaves[i] = makeLeaf(false);
          continue;
        }
        if (l.x > width + 60) l.x = -20;

        drawBambooLeaf(l.x, l.y, l.len, l.wid, l.angle, l.flip, l.tint, l.alpha);
      }

      // 3. Interactive breeze-fluttered leaves
      for (let i = burstLeaves.length - 1; i >= 0; i--) {
        const b = burstLeaves[i];
        b.vy += b.gravity * dt;
        b.vx *= b.drag;
        b.x += (b.vx + breezeBias * 0.25) * dt;
        b.y += b.vy * dt;
        b.angle += b.spin * dt;
        b.flip += b.flipSpeed * dt;
        b.life -= b.decay * dt;

        if (b.life <= 0 || b.y > height + 24) {
          burstLeaves.splice(i, 1);
          continue;
        }
        drawBambooLeaf(b.x, b.y, b.len, b.wid, b.angle, b.flip, b.tint, b.life * 0.85);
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
