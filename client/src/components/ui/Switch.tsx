import React from 'react';

interface SwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel?: string;
  disabled?: boolean;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onToggle,
  ariaLabel,
  disabled = false,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onToggle}
    className={`w-[44px] h-[26px] rounded-full p-[2px] transition-colors shrink-0 disabled:opacity-50 ${
      checked ? 'bg-tg-accent' : 'bg-black/15 dark:bg-white/15'
    }`}
  >
    <span
      className={`block w-[22px] h-[22px] rounded-full shadow transition-transform ${
        checked
          ? 'translate-x-[18px] bg-white'
          : 'translate-x-0 bg-white/90 dark:bg-white/75'
      }`}
    />
  </button>
);

interface SwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}

export const SwitchRow: React.FC<SwitchRowProps> = ({
  label,
  description,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-4 text-left settings-row-interactive"
  >
    <span className="min-w-0">
      <span className="block text-[14px] font-medium text-tg-text leading-[1.3]">
        {label}
      </span>
      {description && (
        <span className="block text-[12px] text-tg-muted leading-[1.35] mt-0.5">
          {description}
        </span>
      )}
    </span>
    <span
      className={`w-[44px] h-[26px] rounded-full p-[2px] transition-colors shrink-0 ${
        checked ? 'bg-tg-accent' : 'bg-black/15 dark:bg-white/15'
      }`}
    >
      <span
        className={`block w-[22px] h-[22px] rounded-full shadow transition-transform ${
          checked
            ? 'translate-x-[18px] bg-white'
            : 'translate-x-0 bg-white/90 dark:bg-white/75'
        }`}
      />
    </span>
  </button>
);
