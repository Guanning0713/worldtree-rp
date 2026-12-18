import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Modern theme-aware CustomSelect (replaces dated native browser <select>).
 */
export default function CustomSelect({ value, options = [], onChange, placeholder = '请选择…', disabled = false }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const normalized = options.map((opt) =>
    typeof opt === 'object' && opt !== null
      ? { value: String(opt.value), label: opt.label }
      : { value: String(opt), label: String(opt) }
  );
  const current = normalized.find((o) => o.value === String(value ?? ''));

  return (
    <div className="custom-select-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`custom-select-trigger ${open ? 'open' : ''}`}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="custom-select-label">{current ? current.label : placeholder}</span>
        <ChevronDown size={13} className="custom-select-chev" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="custom-select-menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
          >
            {normalized.map((opt) => {
              const selected = opt.value === String(value ?? '');
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`custom-select-option ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="custom-select-opt-text">{opt.label}</span>
                  {selected && <Check size={13} className="text-accent" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
