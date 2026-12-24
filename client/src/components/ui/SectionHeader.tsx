import React from 'react';

export const SectionLabel: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`text-[11.5px] font-semibold uppercase tracking-[0.05em] text-tg-muted ${className}`}
  >
    {children}
  </div>
);

interface PageHeaderProps {
  children: React.ReactNode;
  maxWidthClass?: string;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  children,
  maxWidthClass = 'max-w-[820px]',
  className = '',
}) => (
  <header
    className={`sticky top-0 z-30 pt-[env(safe-area-inset-top)] px-4 glass-bar border-b shrink-0 ${className}`}
  >
    <div className={`${maxWidthClass} w-full mx-auto h-[56px] flex items-center justify-between gap-2`}>
      {children}
    </div>
  </header>
);
