import React from 'react';

interface Props {
  size?: number;
  className?: string;
}

/**
 * Ultra-minimalist flat geometric Quki brand mark:
 * clean Swiss ring "Q" with a sharp Telegram-style paper-plane tail cut.
 */
export const QukiLogo: React.FC<Props> = ({ size = 32, className = '' }) => {
  return (
    <img
      src="/assets/quki-logo.png"
      alt="Quki"
      width={size}
      height={size}
      className={`rounded-xl object-cover select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
