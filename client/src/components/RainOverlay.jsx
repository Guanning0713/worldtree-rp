import React, { useEffect, useRef } from 'react';

const RAIN_TARGET_SELECTOR =
  '.branch-card, .log-card, .connect-card, .config-section, .config-accordion, .flyout-trigger, .block-card, .drawer, .empty-monitor';

export default function RainOverlay({ density = 1, speed = 1, effectRef = null }) {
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

    // Visible cards for raindrop top-edge splashes
    let visibleCards = [];
    const refreshVisibleCards = () => {
      const els = document.querySelectorAll(RAIN_TARGET_SELECTOR);
      const next = [];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 16) continue;
        if (rect.bottom < 0 || rect.top > height + 10) continue;

        const scrollParent = el.closest('.scroll');
        if (scrollParent) {
          const sRect = scrollParent.getBoundingClientRect();
          if (rect.top < sRect.top - 2 || rect.top > sRect.bottom - 4) continue;
        }
        next.push({
          el,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
        });
      }
      visibleCards = next;
    };
    refreshVisibleCards();

    // Faster, denser silver-white rain streaks (dynamically scaled by intensityRef)
    const baseDropCount = width < 768 ? 95 : 165;
    const makeDrop = (randomY = false) => {
      const depth = Math.random();
      const speed = 16 + depth * 13;
      return {
        x: Math.random() * (width + 200) - 40,
        y: randomY ? Math.random() * height : -20 - Math.random() * 160,
        vx: -(2.1 + depth * 1.4),
        vy: speed,
        len: 14 + depth * 18,
        alpha: 0.14 + depth * 0.28,
        width: 0.65 + depth * 0.6,
        tint: '216, 226, 238',
      };
    };
    const initDensity = effectRef?.current?.density ?? densityRef.current;
    const drops = Array.from({ length: Math.round(baseDropCount * initDensity) }, () => makeDrop(true));

    // Micro-splash droplets on card top edges
    const splashes = [];
    const MAX_SPLASHES = 220;
    const spawnSplash = (x, y, tint) => {
      const count = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) {
        if (splashes.length >= MAX_SPLASHES) splashes.shift();
        splashes.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 2.4,
          vy: -(1.1 + Math.random() * 1.9),
          gravity: 0.16,
          r: 0.8 + Math.random() * 0.9,
          life: 1,
          decay: 0.045 + Math.random() * 0.03,
          tint,
        });
      }
    };

    // Running water beads sliding down a card face on hover / click
    const beads = [];
    const MAX_BEADS = 120;
    const spawnGlassBeads = (rect, intensity = 1) => {
      const count = Math.min(14, Math.max(5, Math.round(7 * intensity)));
      for (let i = 0; i < count; i++) {
        if (beads.length >= MAX_BEADS) beads.shift();
        const bx = rect.left + 12 + Math.random() * Math.max(12, rect.width - 24);
        const by = rect.top + 2 + Math.random() * Math.min(24, rect.height * 0.35);
        beads.push({
          x: bx,
          y: by,
          startY: by,
          maxY: Math.min(height, rect.bottom + 36),
          vy: 2.6 + Math.random() * 2.4,
          accel: 0.32 + Math.random() * 0.18,
          r: 1.4 + Math.random() * 1.5,
          wobble: Math.random() * Math.PI * 2,
          life: 1,
        });
      }
    };

    const lastMap = new WeakMap();
    const triggerCardRain = (el, intensity = 1, isClick = false) => {
      if (!el || !(el instanceof HTMLElement)) return;
      const now = performance.now();
      const prev = lastMap.get(el) || 0;
      if (now - prev < (isClick ? 180 : 480)) return;
      lastMap.set(el, now);

      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.bottom < 0 || rect.top > height) return;
      spawnGlassBeads(rect, intensity);
    };

    const handlePointerEnter = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(RAIN_TARGET_SELECTOR)) {
        triggerCardRain(target, 0.9, false);
      }
    };

    const handlePointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const card = target.closest(RAIN_TARGET_SELECTOR);
      if (card) triggerCardRain(card, 1.35, true);
    };

    const handleScroll = () => refreshVisibleCards();
    const handleResize = () => {
      resize();
      refreshVisibleCards();
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('pointerenter', handlePointerEnter, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('scroll', handleScroll, true);

    let rafId = 0;
    let tick = 0;
    let lastTime = performance.now();

    const render = (now) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      // Delta-time normalized to 60fps so 60Hz/120Hz/144Hz monitors all stay silky smooth
      const dt = Math.min(2.2, Math.max(0.3, (now - lastTime) / 16.667));
      lastTime = now;
      tick += 1;

      if (tick % 20 === 0) refreshVisibleCards();

      // Live independent density & speed scaling
      const curDensity = Math.max(0.2, Math.min(2.5, Number(effectRef?.current?.density ?? densityRef.current) || 1));
      const curSpeed = Math.max(0.3, Math.min(2.5, Number(effectRef?.current?.speed ?? speedRef.current) || 1));
      const targetCount = Math.round(baseDropCount * curDensity);
      while (drops.length < targetCount) drops.push(makeDrop(true));
      if (drops.length > targetCount) drops.length = targetCount;

      ctx.clearRect(0, 0, width, height);

      // 1. Batched slanted rain streaks (2 draw calls total instead of 200+ -> huge FPS boost!)
      ctx.lineCap = 'round';
      const step = curSpeed * dt;
      ctx.beginPath();
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        const prevY = d.y;
        d.x += d.vx * step;
        d.y += d.vy * step;

        let hitCard = false;
        for (let c = 0; c < visibleCards.length; c++) {
          const card = visibleCards[c];
          if (
            d.x >= card.left + 6 &&
            d.x <= card.right - 6 &&
            prevY <= card.top + 3 &&
            d.y >= card.top
          ) {
            if (Math.random() < 0.36) {
              spawnSplash(d.x, card.top, d.tint);
              drops[i] = makeDrop(false);
              hitCard = true;
              break;
            }
          }
        }
        if (hitCard) continue;

        if (d.y > height + 30 || d.x < -40) {
          drops[i] = makeDrop(false);
          continue;
        }

        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.vx * (d.len / d.vy), d.y - d.len);
      }
      ctx.strokeStyle = 'rgba(216, 226, 238, 0.28)';
      ctx.lineWidth = 1.05;
      ctx.stroke();

      // 2. Micro-splashes bouncing off card top rims (batched)
      if (splashes.length > 0) {
        ctx.beginPath();
        for (let i = splashes.length - 1; i >= 0; i--) {
          const s = splashes[i];
          s.vy += s.gravity * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.life -= s.decay * dt;
          if (s.life <= 0) {
            splashes.splice(i, 1);
            continue;
          }
          ctx.moveTo(s.x + s.r, s.y);
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        }
        ctx.fillStyle = 'rgba(226, 236, 248, 0.58)';
        ctx.fill();
      }

      // 3. Brisk running glass water beads with subtle wet trail
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i];
        b.vy = Math.min(15, b.vy + b.accel * dt);
        b.wobble += 0.16 * dt;
        b.x += Math.sin(b.wobble) * 0.25 * dt;
        b.y += b.vy * dt;
        if (b.y > b.maxY) {
          b.life -= 0.12 * dt;
        }
        if (b.life <= 0 || b.y > height + 20) {
          beads.splice(i, 1);
          continue;
        }

        const trailLen = Math.min(34, b.y - b.startY);
        if (trailLen > 2) {
          ctx.beginPath();
          ctx.moveTo(b.x, b.y - trailLen);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(216, 230, 245, ${(0.26 * b.life).toFixed(3)})`;
          ctx.lineWidth = b.r * 0.65;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(235, 244, 255, ${(0.78 * b.life).toFixed(3)})`;
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('pointerenter', handlePointerEnter, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('scroll', handleScroll, true);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall-canvas" aria-hidden="true" />;
}
