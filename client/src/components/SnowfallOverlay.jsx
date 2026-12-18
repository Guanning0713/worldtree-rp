import React, { useEffect, useRef } from 'react';

const SNOW_TARGET_SELECTOR =
  '.branch-card, .log-card, .connect-card, .config-section, .config-accordion, .flyout-trigger, .block-card, .drawer';

const BINS = 26;
const MAX_SNOW_HEIGHT = 8.5;

export default function SnowfallOverlay({ density = 1, speed = 1, effectRef = null }) {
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

    // Per-card snow pile heightfield stored in a WeakMap (auto-GC'd when DOM nodes unmount)
    const pileMap = new WeakMap();
    const getOrCreatePile = (el) => {
      let pile = pileMap.get(el);
      if (!pile) {
        const bins = new Float32Array(BINS);
        // Start with a light organic dusting (0.8 ~ 2.0px) that visibly thickens as flakes land
        for (let i = 1; i < BINS - 1; i++) {
          const edgeFade = Math.sin((i / (BINS - 1)) * Math.PI);
          bins[i] = (0.7 + Math.random() * 1.1) * Math.pow(edgeFade, 0.55);
        }
        pile = { bins, lastShake: 0 };
        pileMap.set(el, pile);
      }
      return pile;
    };

    // Cached visible card bounds (refreshed periodically and on scroll/resize)
    let visibleCards = [];
    const refreshVisibleCards = () => {
      const els = document.querySelectorAll(SNOW_TARGET_SELECTOR);
      const next = [];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 16) continue;
        if (rect.bottom < 0 || rect.top > height + 10) continue;

        // Respect parent .scroll container bounds so snow never draws over panel headers
        const scrollParent = el.closest('.scroll');
        let clipTop = 0;
        let clipBottom = height;
        if (scrollParent) {
          const sRect = scrollParent.getBoundingClientRect();
          clipTop = sRect.top;
          clipBottom = sRect.bottom;
        }
        if (rect.top < clipTop - 2 || rect.top > clipBottom - 4) continue;

        next.push({
          el,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          width: rect.width,
          pile: getOrCreatePile(el),
        });
      }
      visibleCards = next;
    };
    refreshVisibleCards();

    // Ambient falling snowflakes (dynamically scaled by intensityRef)
    const baseFlakeCount = width < 768 ? 64 : 115;
    const makeFlake = (randomY = false) => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 50,
        r: 0.9 + depth * 2.1,
        vy: 0.5 + depth * 1.05,
        vx: (Math.random() - 0.5) * 0.32,
        phase: Math.random() * Math.PI * 2,
        swayAmp: 0.22 + depth * 0.48,
        swayFreq: 0.009 + Math.random() * 0.012,
        alpha: 0.32 + depth * 0.6,
      };
    };
    const initDensity = effectRef?.current?.density ?? densityRef.current;
    const flakes = Array.from({ length: Math.round(baseFlakeCount * initDensity) }, () => makeFlake(true));

    // Shaken-off snow particles (tumbling clumps & powder)
    const burstParticles = [];
    const MAX_BURST = 320;

    // Knock accumulated snow off a card into falling particles
    const shakeCardSnow = (el, intensity = 1, forceCooldown = 320) => {
      if (!el || !(el instanceof HTMLElement)) return;
      const pile = getOrCreatePile(el);
      const now = performance.now();
      if (now - pile.lastShake < forceCooldown) return;
      pile.lastShake = now;

      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.top < 0 || rect.top > height) return;

      const bins = pile.bins;
      const padX = 7;
      const usableW = Math.max(10, rect.width - padX * 2);
      const dropRatio = Math.min(0.95, 0.72 * intensity);
      let totalShaken = 0;

      for (let i = 1; i < BINS - 1; i++) {
        const h = bins[i];
        if (h <= 0.18) continue;
        const shed = h * dropRatio;
        bins[i] = Math.max(0, h - shed);
        totalShaken += shed;

        // Convert real shed snow volume into tumbling snow particles at this exact X
        const spawnCount = Math.min(4, Math.max(1, Math.round(shed * 0.9)));
        const binX = rect.left + padX + (i / (BINS - 1)) * usableW;
        for (let k = 0; k < spawnCount; k++) {
          if (burstParticles.length >= MAX_BURST) burstParticles.shift();
          burstParticles.push({
            x: binX + (Math.random() - 0.5) * (usableW / BINS),
            y: rect.top - Math.random() * Math.min(4, h),
            vx: (Math.random() - 0.5) * (2.2 * intensity),
            vy: 0.4 + Math.random() * (1.5 * intensity),
            gravity: 0.22 + Math.random() * 0.14,
            drag: 0.99,
            r: 1.1 + Math.random() * Math.min(2.6, 1.0 + h * 0.25),
            alpha: 0.86 + Math.random() * 0.14,
            life: 1,
            decay: 0.016 + Math.random() * 0.014,
            wobble: Math.random() * Math.PI * 2,
          });
        }
      }

      // Even if pile was thin, emit a light powder puff so interaction always feels responsive
      if (totalShaken < 2) {
        for (let k = 0; k < 8; k++) {
          if (burstParticles.length >= MAX_BURST) burstParticles.shift();
          burstParticles.push({
            x: rect.left + padX + Math.random() * usableW,
            y: rect.top,
            vx: (Math.random() - 0.5) * 1.8,
            vy: 0.5 + Math.random() * 1.2,
            gravity: 0.2 + Math.random() * 0.1,
            drag: 0.99,
            r: 1.0 + Math.random() * 1.5,
            alpha: 0.78,
            life: 1,
            decay: 0.02 + Math.random() * 0.012,
            wobble: Math.random() * Math.PI * 2,
          });
        }
      }

      // Only apply horizontal shudder to non-sidebar cards (left sidebar cards gently lift on hover instead)
      if (!el.closest('.sidebar')) {
        el.classList.remove('frost-shaken');
        void el.offsetWidth;
        el.classList.add('frost-shaken');
        setTimeout(() => el.classList.remove('frost-shaken'), 380);
      }
    };

    const handlePointerEnter = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.matches(SNOW_TARGET_SELECTOR)) {
        shakeCardSnow(target, 1.0, 420);
      }
    };

    const handlePointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const card = target.closest(SNOW_TARGET_SELECTOR);
      if (card) shakeCardSnow(card, 1.35, 160);
    };

    // Scrolling shakes snow gently off cards inside the scrolled panel & immediately refreshes positions
    let scrollTimer = 0;
    const handleScroll = (e) => {
      refreshVisibleCards();
      const target = e.target;
      if (target instanceof HTMLElement && !scrollTimer) {
        scrollTimer = window.setTimeout(() => {
          scrollTimer = 0;
        }, 260);
        const cards = target.querySelectorAll?.(SNOW_TARGET_SELECTOR);
        if (cards && cards.length > 0) {
          for (let i = 0; i < Math.min(cards.length, 6); i++) {
            shakeCardSnow(cards[i], 0.65, 500);
          }
        }
      }
    };

    // Subtle pointer breeze
    let windBias = 0;
    let lastMouseX = null;
    const handlePointerMove = (e) => {
      if (lastMouseX !== null) {
        const dx = e.clientX - lastMouseX;
        windBias = Math.max(-1.1, Math.min(1.1, windBias + dx * 0.007));
      }
      lastMouseX = e.clientX;
    };

    const handleResize = () => {
      resize();
      refreshVisibleCards();
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('pointerenter', handlePointerEnter, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    let rafId = 0;
    let tick = 0;

    const depositSnow = (card, x, flakeRadius) => {
      const padX = 7;
      const usableW = Math.max(10, card.width - padX * 2);
      const norm = (x - (card.left + padX)) / usableW;
      const idx = Math.max(1, Math.min(BINS - 2, Math.round(norm * (BINS - 1))));
      const bins = card.pile.bins;
      const amount = 0.55 + flakeRadius * 0.35;

      bins[idx] = Math.min(MAX_SNOW_HEIGHT, bins[idx] + amount);
      if (idx > 1) bins[idx - 1] = Math.min(MAX_SNOW_HEIGHT, bins[idx - 1] + amount * 0.5);
      if (idx < BINS - 2) bins[idx + 1] = Math.min(MAX_SNOW_HEIGHT, bins[idx + 1] + amount * 0.5);
      if (idx > 2) bins[idx - 2] = Math.min(MAX_SNOW_HEIGHT, bins[idx - 2] + amount * 0.18);
      if (idx < BINS - 3) bins[idx + 2] = Math.min(MAX_SNOW_HEIGHT, bins[idx + 2] + amount * 0.18);
    };

    const drawSnowbank = (card) => {
      const bins = card.pile.bins;
      let maxH = 0;
      for (let i = 1; i < BINS - 1; i++) {
        if (bins[i] > maxH) maxH = bins[i];
      }
      if (maxH < 0.22) return;

      const padX = 7;
      const startX = card.left + padX;
      const endX = card.right - padX;
      const usableW = endX - startX;
      if (usableW <= 12) return;

      const baseY = card.top + 1.2;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(startX, baseY);

      // Smooth quadratic curve across heightfield bins
      for (let i = 0; i < BINS - 1; i++) {
        const x1 = startX + (i / (BINS - 1)) * usableW;
        const y1 = baseY - bins[i];
        const x2 = startX + ((i + 1) / (BINS - 1)) * usableW;
        const y2 = baseY - bins[i + 1];
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;
        ctx.quadraticCurveTo(x1, y1, mx, my);
      }
      ctx.lineTo(endX, baseY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, baseY - maxH - 1, 0, baseY + 1);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      grad.addColorStop(0.65, 'rgba(232, 245, 255, 0.92)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0.55)');

      ctx.shadowColor = 'rgba(186, 230, 253, 0.45)';
      ctx.shadowBlur = 5;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    };

    const render = () => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;
      tick += 1;
      windBias *= 0.97;

      // Keep card rects fresh when accordions open/close or logs update
      if (tick % 14 === 0) {
        refreshVisibleCards();
      }

      // Live independent density & speed scaling
      const curDensity = Math.max(0.2, Math.min(2.5, Number(effectRef?.current?.density ?? densityRef.current) || 1));
      const curSpeed = Math.max(0.3, Math.min(2.5, Number(effectRef?.current?.speed ?? speedRef.current) || 1));
      const targetCount = Math.round(baseFlakeCount * curDensity);
      while (flakes.length < targetCount) flakes.push(makeFlake(true));
      if (flakes.length > targetCount) flakes.length = targetCount;

      ctx.clearRect(0, 0, width, height);

      // 1. Update & draw ambient snowflakes + real landing/accumulation on card tops
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        const prevY = f.y;
        f.x += (f.vx + Math.sin(tick * f.swayFreq + f.phase) * f.swayAmp) * (0.65 + curSpeed * 0.35) + windBias * (f.r * 0.16);
        f.y += f.vy * curSpeed;

        // Check if this snowflake crossed any visible card's top edge
        let landed = false;
        for (let c = 0; c < visibleCards.length; c++) {
          const card = visibleCards[c];
          if (
            f.x >= card.left + 6 &&
            f.x <= card.right - 6 &&
            prevY <= card.top + 2 &&
            f.y >= card.top - 1
          ) {
            // 52% catch rate so top cards pile up visibly while lower cards still receive snow
            if (Math.random() < 0.52) {
              depositSnow(card, f.x, f.r);
              flakes[i] = makeFlake(false);
              landed = true;
              break;
            }
          }
        }
        if (landed) continue;

        if (f.y > height + 10) {
          flakes[i] = makeFlake(false);
          continue;
        }
        if (f.x < -12) f.x = width + 10;
        if (f.x > width + 12) f.x = -10;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(238, 248, 255, ${f.alpha.toFixed(3)})`;
        ctx.fill();
      }

      // 2. Draw dynamically accumulated snowbanks perched on every visible card
      for (let c = 0; c < visibleCards.length; c++) {
        drawSnowbank(visibleCards[c]);
      }

      // 3. Update & draw shaken-off falling snow clumps
      for (let i = burstParticles.length - 1; i >= 0; i--) {
        const p = burstParticles[i];
        p.vy += p.gravity;
        p.vx *= p.drag;
        p.wobble += 0.12;
        p.x += p.vx + Math.sin(p.wobble) * 0.22 + windBias * 0.18;
        p.y += p.vy;
        p.life -= p.decay;

        if (p.life <= 0 || p.y > height + 16) {
          burstParticles.splice(i, 1);
          continue;
        }

        const a = Math.max(0, p.alpha * p.life);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      if (scrollTimer) clearTimeout(scrollTimer);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('pointerenter', handlePointerEnter, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall-canvas" aria-hidden="true" />;
}
