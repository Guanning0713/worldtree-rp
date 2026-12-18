import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

const EASE_OUT = [0.22, 1, 0.36, 1];

/**
 * Reusable glass SideFlyout panel:
 * - side="right" (default): slides out from left sidebar toward the right
 * - side="left": slides out from right sidebar toward the left
 * - Automatically becomes a swipe-down Bottom Sheet on screens < 1024px
 */
export default function SideFlyout({
  openKey,
  title,
  badge,
  anchorRect,
  side = 'right',
  width = 380,
  ignoreSelector = '.flyout-trigger',
  onClose,
  children,
}) {
  const panelRef = useRef(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [panelHeight, setPanelHeight] = useState(360);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => {
    if (!openKey || !panelRef.current) return;
    const h = panelRef.current.offsetHeight;
    if (h > 40) setPanelHeight(h);
  }, [openKey, children]);

  useEffect(() => {
    if (!openKey) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointerDown = (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (panelRef.current?.contains(target)) return;
      if (ignoreSelector && target.closest(ignoreSelector)) return;
      if (target.closest('.custom-select-menu')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openKey, onClose, ignoreSelector]);

  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const maxH = Math.round(vh * 0.84);
  const effectiveH = Math.min(panelHeight, maxH);
  const rawTop = anchorRect ? anchorRect.top - 10 : 72;
  const clampedTop = Math.max(14, Math.min(rawTop, vh - effectiveH - 16));

  const isLeft = side === 'left';
  const leftPos = isLeft
    ? Math.max(14, (anchorRect ? anchorRect.left : vw - 404) - width - 14)
    : Math.min((anchorRect ? anchorRect.right : 338) + 14, vw - width - 14);

  const arrowY = anchorRect
    ? Math.max(22, Math.min(effectiveH - 22, anchorRect.top + anchorRect.height / 2 - clampedTop))
    : 28;
  const enterX = isLeft ? 16 : -16;

  const content = (
    <AnimatePresence>
      {openKey && isMobile && (
        <motion.div
          key={`flyout-mobile-${side}`}
          className="sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            ref={panelRef}
            className="bottom-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 75 || info.velocity.y > 400) onClose();
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle-wrap">
              <div className="sheet-handle" />
            </div>
            <div className="flyout-head">
              <div className="row-xs">
                <span className="flyout-title">{title}</span>
                {badge}
              </div>
              <button type="button" className="ghost icon-btn" onClick={onClose} aria-label="关闭">
                <X size={15} />
              </button>
            </div>
            <div className="flyout-scroll">
              <AnimatePresence mode="wait">
                <motion.div
                  key={openKey}
                  className="flyout-body stack-sm"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: EASE_OUT }}
                >
                  {children}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}

      {openKey && !isMobile && (
        <motion.aside
          key={`flyout-desktop-${side}`}
          ref={panelRef}
          className={`side-flyout ${isLeft ? 'from-right' : 'from-left'}`}
          style={{ left: leftPos, width }}
          initial={{ opacity: 0, x: enterX, scale: 0.98, top: clampedTop }}
          animate={{ opacity: 1, x: 0, scale: 1, top: clampedTop }}
          exit={{ opacity: 0, x: enterX, scale: 0.98, transition: { duration: 0.18, ease: EASE_OUT } }}
          transition={{ duration: 0.26, ease: EASE_OUT }}
          role="dialog"
          aria-label={title}
        >
          <motion.span
            className={`flyout-pointer ${isLeft ? 'right' : 'left'}`}
            animate={{ top: arrowY }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
          />
          <div className="flyout-head">
            <div className="row-xs">
              <span className="flyout-title">{title}</span>
              {badge}
            </div>
            <button type="button" className="ghost icon-btn" onClick={onClose} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
          <div className="flyout-scroll">
            <AnimatePresence mode="wait">
              <motion.div
                key={openKey}
                className="flyout-body stack-sm"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
