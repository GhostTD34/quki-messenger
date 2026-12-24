import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (next: string) => void;
  compact?: boolean;
  className?: string;
  placeholder?: string;
}

export const Select: React.FC<SelectProps> = ({
  label,
  value,
  options,
  onChange,
  compact = false,
  className = '',
  placeholder = 'По умолчанию',
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      {label && <div className="text-[12px] font-medium text-tg-muted mb-1.5">{label}</div>}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full ${
          compact ? 'min-h-[36px] px-2.5 text-[13px]' : 'min-h-[40px] px-3 text-[13px]'
        } rounded-xl glass-input flex items-center justify-between gap-2 text-left text-tg-text`}
      >
        <span className="truncate">{current?.label || placeholder}</span>
        <ChevronDown
          className={`w-4 h-4 text-tg-muted shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 glass-popover rounded-xl p-1 shadow-xl z-40 max-h-56 overflow-y-auto"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value || '__default__'}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-left text-[13px] flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-tg-accent/15 text-tg-accent font-medium'
                    : 'text-tg-text hover:bg-tg-hover'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
