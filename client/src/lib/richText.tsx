import React from 'react';

interface Props {
  text: string;
  onMentionClick?: (username: string) => void;
  onHashtagClick?: (tag: string) => void;
  className?: string;
}

const TOKEN_RE = /(https?:\/\/[^\s<>"']+|@[a-zA-Z0-9_]{2,24}|#[a-zA-Zа-яА-ЯёЁ0-9_]{2,32})/g;

export const RichText: React.FC<Props> = ({
  text,
  onMentionClick,
  onHashtagClick,
  className = '',
}) => {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token}`;

    if (token.startsWith('http://') || token.startsWith('https://')) {
      parts.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-tg-accent underline underline-offset-2 hover:brightness-110 break-all"
        >
          {token}
        </a>
      );
    } else if (token.startsWith('@')) {
      const uname = token.slice(1);
      parts.push(
        <button
          key={key}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMentionClick?.(uname);
          }}
          className="text-tg-accent font-medium hover:underline inline"
        >
          {token}
        </button>
      );
    } else if (token.startsWith('#')) {
      parts.push(
        <button
          key={key}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onHashtagClick?.(token);
          }}
          className="text-tg-accent font-medium hover:underline inline"
        >
          {token}
        </button>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <span className={className}>{parts}</span>;
};
