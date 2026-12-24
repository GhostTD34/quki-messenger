import React from 'react';

export interface SegmentedTabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: number;
}

interface SegmentedTabsProps<T extends string> {
  options: Array<SegmentedTabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  mobileGrid2?: boolean;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  mobileGrid2 = false,
  className = '',
}: SegmentedTabsProps<T>) {
  const heightCls = size === 'sm' ? 'min-h-[30px] px-2.5 text-[12.5px]' : 'min-h-[34px] px-3 text-[13px]';

  return (
    <div
      role="radiogroup"
      className={`seg-track p-[3px] rounded-xl shrink-0 ${
        mobileGrid2
          ? 'grid grid-cols-2 sm:grid-cols-4 gap-0.5 w-full'
          : fullWidth
          ? 'grid w-full gap-0.5'
          : 'inline-grid gap-0.5'
      } ${className}`}
      style={
        mobileGrid2
          ? undefined
          : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
      }
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.id)}
            className={`${heightCls} rounded-[9px] whitespace-nowrap transition-all flex items-center justify-center gap-1.5 min-w-0 ${
              active
                ? 'seg-thumb font-semibold'
                : 'text-tg-muted font-medium hover:text-tg-text'
            }`}
          >
            {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
            <span className="truncate">{opt.label}</span>
            {typeof opt.badge === 'number' && opt.badge > 0 && (
              <span
                className={`min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0 ${
                  active ? 'bg-tg-accent text-white' : 'bg-tg-surface text-tg-muted'
                }`}
              >
                {opt.badge > 99 ? '99+' : opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
