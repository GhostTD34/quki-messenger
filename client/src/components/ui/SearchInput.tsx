import React from 'react';
import { Search, X } from 'lucide-react';

interface SearchInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  autoFocus?: boolean;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Поиск',
  ariaLabel,
  className = '',
  autoFocus = false,
}) => (
  <div className={`h-9 rounded-xl glass-input flex items-center gap-2 px-3 ${className}`}>
    <Search className="w-4 h-4 text-tg-subtle shrink-0" />
    <input
      id={id}
      type="text"
      aria-label={ariaLabel}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full min-w-0 bg-transparent text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
    />
    {value && (
      <button
        type="button"
        aria-label="Очистить поиск"
        onClick={() => onChange('')}
        className="text-tg-subtle hover:text-tg-text shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);
