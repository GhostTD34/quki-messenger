import React from 'react';
import { Plus } from 'lucide-react';
import type { Note, StoryGroup, User } from '../types';

interface Props {
  me: User;
  storyGroups: StoryGroup[];
  notes: Note[];
  variant?: 'sidebar' | 'feed';
  onOpenStory: (groupIndex: number) => void;
  onCreateStory: () => void;
  onEditNote: () => void;
  onInspectNote: (note: Note) => void;
  onOpenProfile: (username: string) => void;
}

export const StoriesStrip: React.FC<Props> = ({
  me,
  storyGroups,
  notes,
  variant = 'sidebar',
  onOpenStory,
  onCreateStory,
  onEditNote,
  onInspectNote,
  onOpenProfile,
}) => {
  const myGroupIdx = storyGroups.findIndex((g) => g.user.id === me.id);
  const myGroup = myGroupIdx >= 0 ? storyGroups[myGroupIdx] : null;
  const myNote = notes.find((n) => n.user_id === me.id);

  const others: Array<{
    user: User;
    groupIdx: number;
    hasUnseen: boolean;
    hasCloseFriends: boolean;
    note?: Note;
  }> = [];
  const seenIds = new Set<number>([me.id]);

  storyGroups.forEach((g, idx) => {
    if (g.user.id === me.id) return;
    seenIds.add(g.user.id);
    others.push({
      user: g.user,
      groupIdx: idx,
      hasUnseen: g.has_unseen,
      hasCloseFriends: Boolean(g.has_close_friends),
      note: notes.find((n) => n.user_id === g.user.id),
    });
  });

  notes.forEach((n) => {
    if (seenIds.has(n.user_id)) return;
    seenIds.add(n.user_id);
    others.push({ user: n.user, groupIdx: -1, hasUnseen: false, hasCloseFriends: false, note: n });
  });

  const isFeed = variant === 'feed';
  const ringBgBorder = isFeed ? 'border-tg-feedBg' : 'border-tg-sidebar';
  const avatarSize = isFeed ? 'w-[60px] h-[60px]' : 'w-[52px] h-[52px]';
  const colWidth = isFeed ? 'w-[80px]' : 'w-[76px]';

  return (
    <div
      className={`flex items-end gap-2.5 overflow-x-auto no-scrollbar shrink-0 ${
        isFeed
          ? 'px-3 sm:px-2 pt-3 pb-3 border-b border-black/5 dark:border-white/10'
          : 'px-3 pt-3 pb-2.5 border-b border-black/5 dark:border-white/10'
      }`}
    >
      {/* Current User + Liquid Glass 2-Line Instagram Note Bubble */}
      <div className={`flex flex-col items-center ${colWidth} shrink-0 relative`}>
        <button
          type="button"
          onClick={onEditNote}
          title={myNote ? `${myNote.mood_emoji} ${myNote.text}` : 'Поставить заметку на 24ч'}
          className={`relative mb-1.5 z-10 w-full min-h-[26px] px-2 py-1 rounded-2xl glass-card text-[10.5px] leading-[1.2] text-tg-text text-center hover:border-tg-accent transition-colors ${
            myNote?.close_friends_only ? '!border-emerald-500/70' : ''
          }`}
        >
          <span className="line-clamp-2 break-words">
            {myNote ? `${myNote.mood_emoji} ${myNote.text}` : 'Заметка...'}
          </span>
          {/* Subtle speech tail dot */}
          <span
            aria-hidden="true"
            className="absolute -bottom-1 left-4 w-2 h-2 rounded-full bg-tg-surface border-r border-b border-tg-border"
          />
        </button>

        <div className="relative">
          {myGroup ? (
            <>
              <button
                type="button"
                onClick={() => onOpenStory(myGroupIdx)}
                aria-label="Ваша сторис"
                className={`${avatarSize} rounded-full p-[2px] flex items-center justify-center transition-transform active:scale-95 ${
                  myGroup.has_close_friends
                    ? 'bg-emerald-500'
                    : myGroup.has_unseen
                    ? 'ig-ring-unseen'
                    : 'bg-tg-border'
                }`}
              >
                <img
                  src={me.avatar_url}
                  alt=""
                  className={`w-full h-full rounded-full object-cover border-[2px] ${ringBgBorder}`}
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCreateStory();
                }}
                aria-label="Добавить сторис"
                title="Добавить сторис"
                className={`absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-tg-accent text-white border-2 ${ringBgBorder} flex items-center justify-center hover:brightness-110`}
              >
                <Plus className="w-3 h-3 stroke-[2.8]" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onCreateStory}
              aria-label="Добавить сторис"
              title="Добавить сторис"
              className="relative block transition-transform active:scale-95"
            >
              <span className={`${avatarSize} rounded-full p-[2px] flex items-center justify-center bg-tg-border`}>
                <img
                  src={me.avatar_url}
                  alt=""
                  className={`w-full h-full rounded-full object-cover border-[2px] ${ringBgBorder}`}
                />
              </span>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-tg-accent text-white border-2 ${ringBgBorder} flex items-center justify-center`}
              >
                <Plus className="w-3 h-3 stroke-[2.8]" />
              </span>
            </button>
          )}
        </div>
        <span className="mt-1 text-[11px] text-tg-muted text-center truncate w-full">Вы</span>
      </div>

      {/* Others */}
      {others.map((item) => (
        <div
          key={item.user.id}
          className={`flex flex-col items-center ${colWidth} shrink-0 relative group`}
        >
          {item.note && (
            <button
              type="button"
              onClick={() => onInspectNote(item.note!)}
              title={item.note.text}
              className={`relative mb-1.5 z-10 w-full min-h-[26px] px-2 py-1 rounded-2xl glass-card text-[10.5px] leading-[1.2] text-tg-text text-center hover:border-tg-accent transition-colors ${
                item.note.close_friends_only ? '!border-emerald-500/70' : ''
              }`}
            >
              <span className="line-clamp-2 break-words">
                {item.note.mood_emoji} {item.note.text}
              </span>
              <span
                aria-hidden="true"
                className="absolute -bottom-1 left-4 w-2 h-2 rounded-full bg-tg-surface border-r border-b border-tg-border"
              />
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              item.groupIdx >= 0 ? onOpenStory(item.groupIdx) : onOpenProfile(item.user.username)
            }
            aria-label={`Сторис ${item.user.display_name}`}
            className={`${avatarSize} rounded-full p-[2px] flex items-center justify-center transition-transform group-active:scale-95 ${
              item.groupIdx >= 0
                ? item.hasUnseen
                  ? item.hasCloseFriends
                    ? 'bg-emerald-500'
                    : 'ig-ring-unseen'
                  : 'bg-tg-border dark:bg-[#3A3A3C]'
                : 'bg-tg-border'
            }`}
          >
            <img
              src={item.user.avatar_url}
              alt=""
              className={`w-full h-full rounded-full object-cover border-[2px] ${ringBgBorder}`}
            />
          </button>
          <span className="mt-1 text-[11px] text-tg-muted group-hover:text-tg-text text-center truncate w-full">
            {item.user.display_name.split(' ')[0]}
          </span>
        </div>
      ))}
    </div>
  );
};
