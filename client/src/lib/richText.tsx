import React from 'react';

interface Props {
  text: string;
  onMentionClick?: (username: string) => void;
  onHashtagClick?: (tag: string) => void;
  className?: string;
  inverted?: boolean;
}

function splitTrailingPunctuation(rawUrl: string): [string, string] {
  let url = rawUrl;
  let trail = '';
  while (url.length > 0 && /[.,!?;:)\]]$/.test(url)) {
    const ch = url[url.length - 1];
    if (ch === ')') {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes <= opens) break;
    }
    trail = ch + trail;
    url = url.slice(0, -1);
  }
  return [url, trail];
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const RichText: React.FC<Props> = ({
  text,
  onMentionClick,
  onHashtagClick,
  className = '',
  inverted = false,
}) => {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const tokenRe = /(https?:\/\/[^\s<>"']+|@[a-zA-Z0-9_]{2,32}|#[a-zA-Zа-яА-ЯёЁ0-9_]{2,32})/g;
  let match: RegExpExecArray | null;

  const linkCls = inverted
    ? 'text-[var(--tg-bubble-out-text)] font-medium underline underline-offset-2 decoration-current/70 hover:decoration-current break-all'
    : 'text-tg-accent underline underline-offset-2 hover:brightness-110 break-all';
  const tokenCls = inverted
    ? 'text-[var(--tg-bubble-out-text)] font-semibold underline decoration-current/60 hover:decoration-current inline'
    : 'text-tg-accent font-medium hover:underline inline';

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token}`;

    if (token.startsWith('http://') || token.startsWith('https://')) {
      const [cleanUrl, trailing] = splitTrailingPunctuation(token);
      if (isSafeHttpUrl(cleanUrl)) {
        parts.push(
          <a
            key={key}
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={linkCls}
          >
            {cleanUrl}
          </a>
        );
        if (trailing) parts.push(trailing);
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('@')) {
      const uname = token.slice(1);
      if (onMentionClick) {
        parts.push(
          <button
            key={key}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMentionClick(uname);
            }}
            className={tokenCls}
          >
            {token}
          </button>
        );
      } else {
        parts.push(
          <span key={key} className={inverted ? 'font-semibold' : 'text-tg-accent font-medium'}>
            {token}
          </span>
        );
      }
    } else if (token.startsWith('#')) {
      if (onHashtagClick) {
        parts.push(
          <button
            key={key}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onHashtagClick(token);
            }}
            className={tokenCls}
          >
            {token}
          </button>
        );
      } else {
        parts.push(
          <span key={key} className={inverted ? 'font-semibold' : 'text-tg-accent font-medium'}>
            {token}
          </span>
        );
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <span className={className}>{parts}</span>;
};
