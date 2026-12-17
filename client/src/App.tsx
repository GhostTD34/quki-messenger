import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken, socket } from './lib/api';
import { primeCallSounds } from './lib/callSounds';
import type { Chat, ChatFolder, MainTab, Message, Note, Post, StoryGroup, User } from './types';
import { AuthScreen } from './components/AuthScreen';
import { ChatSidebar } from './components/ChatSidebar';
import { ChatWindow } from './components/ChatWindow';
import { FeedView, MinimalPostItem } from './components/FeedView';
import { ClipsView } from './components/ClipsView';
import { ExploreView } from './components/ExploreView';
import { ProfileView } from './components/ProfileView';
import { SocialDock } from './components/SocialDock';
import { StoryViewer } from './components/StoryViewer';
import { CallOverlay, type CallSession } from './components/CallOverlay';
import { WatchTogetherOverlay } from './components/WatchTogetherOverlay';
import {
  CloseFriendsModal,
  CommentsModal,
  CreatePostModal,
  CreateStoryModal,
  EditProfileModal,
  ForwardMessageModal,
  GroupInfoModal,
  ModalShell,
  NewChatModal,
  NoteModal,
  NotePreviewModal,
  QuickCreateModal,
  SharePostModal,
} from './components/Modals';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [demoAccounts, setDemoAccounts] = useState<User[]>([]);

  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('quki_dark') !== '0');
  const [activeTab, setActiveTab] = useState<MainTab>('chats');
  const [prevTab, setPrevTab] = useState<MainTab>('feed');
  const [feedMode, setFeedMode] = useState<'feed' | 'following'>('feed');
  const [profileUsername, setProfileUsername] = useState<string>('');
  const [folder, setFolder] = useState<ChatFolder>('all');
  const [chatSearch, setChatSearch] = useState('');

  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [messagesByChat, setMessagesByChat] = useState<Record<number, Message[]>>({});
  const [hasMoreByChat, setHasMoreByChat] = useState<Record<number, boolean>>({});
  const [onlineUsers, setOnlineUsers] = useState<Set<number>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<number, Record<number, string>>>({});

  const [posts, setPosts] = useState<Post[]>([]);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Overlays / Modals
  const [storyViewerIdx, setStoryViewerIdx] = useState<number | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [createPostMode, setCreatePostMode] = useState<'post' | 'clip' | null>(null);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [inspectNote, setInspectNote] = useState<Note | null>(null);
  const [groupInfoChat, setGroupInfoChat] = useState<Chat | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [commentsPost, setCommentsPost] = useState<Post | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [lightboxPost, setLightboxPost] = useState<Post | null>(null);
  const [zoomImg, setZoomImg] = useState<string | null>(null);
  const [secretViewUrl, setSecretViewUrl] = useState<string | null>(null);
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const earlyIceRef = useRef<Record<number, RTCIceCandidateInit[]>>({});
  const [watchTogetherChatId, setWatchTogetherChatId] = useState<number | null>(null);
  const [watchInitialIdx, setWatchInitialIdx] = useState<number>(0);
  const [editProfileState, setEditProfileState] = useState<{
    profile: User;
    onDone: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);

  // Fresh refs for WebSocket callback
  const userRef = useRef<User | null>(null);
  const activeChatRef = useRef<number | null>(null);
  const activeTabRef = useRef<MainTab>('chats');
  const callSessionRef = useRef<CallSession | null>(null);
  userRef.current = user;
  activeChatRef.current = activeChatId;
  activeTabRef.current = activeTab;
  callSessionRef.current = callSession;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('quki_dark', dark ? '1' : '0');
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', dark ? '#0E0E0E' : '#FFFFFF');
  }, [dark]);

  // Prime Web Audio sound context on first tap so incoming call ringtones play on iOS/Android
  useEffect(() => {
    const unlock = () => {
      primeCallSounds();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const refreshChats = useCallback(async () => {
    const res = await api<{ chats: Chat[] }>('/api/chats');
    setChats(res.chats || []);
    return res.chats || [];
  }, []);

  const refreshPosts = useCallback(
    async (mode: 'feed' | 'following' = feedMode) => {
      const res = await api<{ posts: Post[] }>(`/api/posts?tab=${mode}`);
      setPosts(res.posts || []);
    },
    [feedMode]
  );

  const refreshStories = useCallback(async () => {
    const res = await api<{ story_groups: StoryGroup[] }>('/api/stories');
    setStoryGroups(res.story_groups || []);
  }, []);

  const refreshNotes = useCallback(async () => {
    const res = await api<{ notes: Note[] }>('/api/notes');
    setNotes(res.notes || []);
  }, []);

  const refreshUsers = useCallback(async (q = '') => {
    const res = await api<{ users: User[] }>(`/api/users?q=${encodeURIComponent(q)}`);
    setUsers(res.users || []);
  }, []);

  const selectChat = useCallback(
    async (chatId: number) => {
      setActiveTab('chats');
      setActiveChatId(chatId);
      try {
        const res = await api<{ messages: Message[]; has_more: boolean }>(
          `/api/chats/${chatId}/messages?limit=50`
        );
        setMessagesByChat((prev) => ({ ...prev, [chatId]: res.messages || [] }));
        setHasMoreByChat((prev) => ({ ...prev, [chatId]: Boolean(res.has_more) }));
        setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread_count: 0 } : c)));
        api(`/api/chats/${chatId}/read`, { method: 'POST' }).catch(() => {});
      } catch (err: any) {
        showToast(err.message);
      }
    },
    [showToast]
  );

  const loadOlderMessages = useCallback(async () => {
    if (!activeChatId) return;
    const current = messagesByChat[activeChatId] || [];
    if (!current.length) return;
    const oldestId = current[0].id;
    try {
      const res = await api<{ messages: Message[]; has_more: boolean }>(
        `/api/chats/${activeChatId}/messages?before_id=${oldestId}&limit=50`
      );
      setMessagesByChat((prev) => ({
        ...prev,
        [activeChatId]: [...(res.messages || []), ...(prev[activeChatId] || [])],
      }));
      setHasMoreByChat((prev) => ({ ...prev, [activeChatId]: Boolean(res.has_more) }));
    } catch (err: any) {
      showToast(err.message);
    }
  }, [activeChatId, messagesByChat, showToast]);

  const bootstrapUser = useCallback(
    async (u: User) => {
      setUser(u);
      setProfileUsername(u.username);
      socket.connect();
      const [loadedChats] = await Promise.all([
        refreshChats(),
        refreshPosts('feed'),
        refreshStories(),
        refreshNotes(),
        refreshUsers(),
      ]);
      if (loadedChats.length > 0 && window.innerWidth >= 768) {
        await selectChat(loadedChats[0].id);
      }
    },
    [refreshChats, refreshPosts, refreshStories, refreshNotes, refreshUsers, selectChat]
  );

  useEffect(() => {
    (async () => {
      try {
        const demo = await api<{ accounts: User[] }>('/api/demo-accounts');
        setDemoAccounts(demo.accounts || []);
      } catch {}

      if (getToken()) {
        try {
          const me = await api<{ user: User }>('/api/auth/me');
          await bootstrapUser(me.user);
        } catch {
          setToken('');
        }
      }
      setBooting(false);
    })();
  }, [bootstrapUser]);

  // WebSocket live event stream (Chats + Social + Calls + Watch Together)
  useEffect(() => {
    return socket.subscribe((ev) => {
      const me = userRef.current;
      if (!me) return;

      if (ev.type === 'presence:init') {
        setOnlineUsers(new Set(ev.online_user_ids || []));
      } else if (ev.type === 'presence:update') {
        setOnlineUsers((prev) => {
          const next = new Set(prev);
          if (ev.online) next.add(ev.user_id);
          else next.delete(ev.user_id);
          return next;
        });
      } else if (ev.type === 'typing') {
        setTypingByChat((prev) => {
          const copy = { ...(prev[ev.chat_id] || {}) };
          if (ev.is_typing) copy[ev.user_id] = ev.display_name || 'Собеседник';
          else delete copy[ev.user_id];
          return { ...prev, [ev.chat_id]: copy };
        });
      } else if (ev.type === 'message:new') {
        const { chat_id, message } = ev as { chat_id: number; message: Message };
        setMessagesByChat((prev) => {
          const list = prev[chat_id];
          if (!list || list.some((m) => m.id === message.id)) return prev;
          return { ...prev, [chat_id]: [...list, message] };
        });

        const viewingThis = activeChatRef.current === chat_id && activeTabRef.current === 'chats';
        if (viewingThis && message.sender_id !== me.id) {
          api(`/api/chats/${chat_id}/read`, { method: 'POST' }).catch(() => {});
        } else if (message.sender_id !== me.id) {
          showToast(`${message.sender?.display_name || 'Новое сообщение'}: ${message.text || 'Медиа'}`);
        }

        setChats((prev) => {
          const exists = prev.some((c) => c.id === chat_id);
          if (!exists) {
            refreshChats();
            return prev;
          }
          const updated = prev.map((c) =>
            c.id === chat_id
              ? {
                  ...c,
                  last_message: message,
                  updated_at: message.created_at,
                  unread_count:
                    viewingThis || message.sender_id === me.id ? 0 : (c.unread_count || 0) + 1,
                }
              : c
          );
          return updated.sort(
            (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated_at - a.updated_at
          );
        });
      } else if (ev.type === 'message:edited') {
        setMessagesByChat((prev) => {
          const list = prev[ev.chat_id];
          if (!list) return prev;
          return {
            ...prev,
            [ev.chat_id]: list.map((m) =>
              m.id === ev.message_id ? { ...m, text: ev.text, edited_at: ev.edited_at } : m
            ),
          };
        });
        setChats((prev) =>
          prev.map((c) =>
            c.id === ev.chat_id && c.last_message?.id === ev.message_id
              ? { ...c, last_message: { ...c.last_message, text: ev.text, edited_at: ev.edited_at } }
              : c
          )
        );
      } else if (ev.type === 'message:deleted') {
        setMessagesByChat((prev) => {
          const list = prev[ev.chat_id];
          if (!list) return prev;
          return {
            ...prev,
            [ev.chat_id]: list.filter((m) => m.id !== ev.message_id),
          };
        });
        refreshChats();
      } else if (ev.type === 'chat:pinned_msg') {
        setChats((prev) =>
          prev.map((c) =>
            c.id === ev.chat_id ? { ...c, pinned_message: ev.pinned_message || null } : c
          )
        );
      } else if (ev.type === 'chat:read') {
        if (ev.user_id !== me.id) {
          setMessagesByChat((prev) => {
            const list = prev[ev.chat_id];
            if (!list) return prev;
            return {
              ...prev,
              [ev.chat_id]: list.map((m) =>
                m.id <= ev.last_read_msg_id ? { ...m, is_read: true } : m
              ),
            };
          });
          setChats((prev) =>
            prev.map((c) =>
              c.id === ev.chat_id && c.last_message && c.last_message.id <= ev.last_read_msg_id
                ? { ...c, last_message: { ...c.last_message, is_read: true } }
                : c
            )
          );
        }
      } else if (ev.type === 'message:reaction') {
        setMessagesByChat((prev) => {
          const list = prev[ev.chat_id];
          if (!list) return prev;
          return {
            ...prev,
            [ev.chat_id]: list.map((m) =>
              m.id === ev.message_id
                ? {
                    ...m,
                    reactions: (ev.reactions || []).map((r: any) => ({
                      emoji: r.emoji,
                      count: r.user_ids.length,
                      me: r.user_ids.includes(me.id),
                    })),
                  }
                : m
            ),
          };
        });
      } else if (ev.type === 'message:burned') {
        setMessagesByChat((prev) => {
          const list = prev[ev.chat_id];
          if (!list) return prev;
          return {
            ...prev,
            [ev.chat_id]: list.map((m) =>
              m.id === ev.message_id ? { ...m, is_burned: true, media_url: '' } : m
            ),
          };
        });
      } else if (ev.type === 'chat:theme') {
        setChats((prev) =>
          prev.map((c) => (c.id === ev.chat_id ? { ...c, theme: ev.theme } : c))
        );
      } else if (ev.type === 'chat:created') {
        refreshChats();
      } else if (ev.type === 'post:new') {
        setPosts((prev) => (prev.some((p) => p.id === ev.post.id) ? prev : [ev.post, ...prev]));
      } else if (ev.type === 'post:deleted') {
        setPosts((prev) => prev.filter((p) => p.id !== ev.post_id));
      } else if (ev.type === 'story:new') {
        refreshStories();
      } else if (ev.type === 'note:updated') {
        refreshNotes();
      } else if (ev.type === 'call:ice' && ev.from_user_id && ev.candidate && !callSessionRef.current) {
        const list = earlyIceRef.current[ev.from_user_id] || [];
        list.push(ev.candidate);
        earlyIceRef.current[ev.from_user_id] = list;
      } else if (ev.type === 'call:offer' && ev.from_user && !callSessionRef.current) {
        setCallSession({
          direction: 'incoming',
          peer: ev.from_user,
          video: Boolean(ev.video),
          offer: ev.offer,
        });
      } else if (ev.type === 'watch:start' && ev.chat_id) {
        setWatchInitialIdx(typeof ev.index === 'number' ? ev.index : 0);
        setWatchTogetherChatId(ev.chat_id);
        showToast(`${ev.from_name || 'Собеседник'} запустил(а) Watch Together Qukis`);
      }
    });
  }, [refreshChats, refreshNotes, refreshStories, showToast]);

  const totalUnread = useMemo(
    () => chats.reduce((acc, c) => acc + (c.unread_count || 0), 0),
    [chats]
  );

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const ownedChannels = useMemo(
    () => chats.filter((c) => c.type === 'channel' && ['owner', 'admin'].includes(c.role)),
    [chats]
  );

  const watchChat = useMemo(
    () => chats.find((c) => c.id === watchTogetherChatId) || null,
    [chats, watchTogetherChatId]
  );

  const handleLogout = () => {
    socket.disconnect();
    setToken('');
    setUser(null);
    setChats([]);
    setActiveChatId(null);
    setMessagesByChat({});
  };

  const openProfile = (uname: string) => {
    if (activeTab !== 'profile') setPrevTab(activeTab);
    setProfileUsername(uname);
    setActiveTab('profile');
  };

  const startDm = async (targetUserId: number) => {
    try {
      const res = await api<{ chat: Chat }>('/api/chats/dm', {
        method: 'POST',
        json: { user_id: targetUserId },
      });
      await refreshChats();
      await selectChat(res.chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleBurnPhoto = async (msgId: number) => {
    try {
      const res = await api<{ media_url: string; burned: boolean }>(`/api/messages/${msgId}/burn`, {
        method: 'POST',
      });
      if (res.media_url) setSecretViewUrl(res.media_url);
      if (activeChatId) {
        setMessagesByChat((prev) => ({
          ...prev,
          [activeChatId]: (prev[activeChatId] || []).map((m) =>
            m.id === msgId ? { ...m, is_burned: true, media_url: '' } : m
          ),
        }));
      }
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const updatePostInState = (updated: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (lightboxPost?.id === updated.id) setLightboxPost(updated);
  };

  const deletePostInState = (postId: number) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    if (lightboxPost?.id === postId) setLightboxPost(null);
  };

  const updateFollowInPosts = (uid: number, following: boolean) => {
    setPosts((prev) =>
      prev.map((p) => (p.user_id === uid ? { ...p, author_following: following } : p))
    );
  };

  const handleFeedModeChange = async (mode: 'feed' | 'following') => {
    setFeedMode(mode);
    await refreshPosts(mode);
  };

  const handleStartWatchTogether = (chat: Chat) => {
    setWatchInitialIdx(0);
    setWatchTogetherChatId(chat.id);
    socket.send({ type: 'watch:start', chat_id: chat.id, index: 0 });
  };

  if (booting) {
    return (
      <div className="h-full w-full quki-ambient flex items-center justify-center">
        <div className="w-10 h-10 rounded-2xl glass-pill flex items-center justify-center">
          <div className="w-5 h-5 rounded-full border-2 border-tg-border border-t-tg-accent animate-spin" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          demoAccounts={demoAccounts}
          onAuthenticated={(u) => bootstrapUser(u)}
          onToast={showToast}
        />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const isTelegramMode = activeTab === 'chats';
  const showSidebarOnMobile = isTelegramMode && activeChatId === null;

  return (
    <div className="h-full w-full flex flex-col overflow-hidden quki-ambient">
      {isTelegramMode ? (
        /* ==================== MODE 1: TELEGRAM CHATS ==================== */
        <div className="flex-1 min-h-0 w-full flex overflow-hidden">
          <div
            className={`${
              showSidebarOnMobile ? 'flex w-full md:w-auto' : 'hidden md:flex'
            } h-full shrink-0`}
          >
            <ChatSidebar
              me={user}
              chats={chats}
              activeChatId={activeChatId}
              activeTab={activeTab}
              folder={folder}
              search={chatSearch}
              onlineUsers={onlineUsers}
              typingByChat={typingByChat}
              storyGroups={storyGroups}
              notes={notes}
              dark={dark}
              totalUnread={totalUnread}
              onSelectChat={selectChat}
              onTabChange={(t) => {
                if (t === 'profile') setProfileUsername(user.username);
                setActiveTab(t);
              }}
              onFolderChange={setFolder}
              onSearchChange={setChatSearch}
              onToggleTheme={() => setDark((d) => !d)}
              onNewChat={() => setNewChatOpen(true)}
              onCreatePost={() => setCreatePostMode('post')}
              onCreateStory={() => setCreateStoryOpen(true)}
              onEditNote={() => setNoteModalOpen(true)}
              onInspectNote={(n) => setInspectNote(n)}
              onOpenStory={(idx) => setStoryViewerIdx(idx)}
              onOpenProfile={openProfile}
              onLogout={handleLogout}
            />
          </div>

          <main
            className={`${
              showSidebarOnMobile ? 'hidden md:flex' : 'flex'
            } flex-1 min-w-0 h-full flex-col relative`}
          >
            <ChatWindow
              me={user}
              chat={activeChat}
              messages={activeChat ? messagesByChat[activeChat.id] || [] : []}
              hasMore={activeChat ? Boolean(hasMoreByChat[activeChat.id]) : false}
              dark={dark}
              onlineUsers={onlineUsers}
              typingNames={activeChat ? Object.values(typingByChat[activeChat.id] || {}) : []}
              onLoadOlder={loadOlderMessages}
              onBackMobile={() => setActiveChatId(null)}
              onRefreshChats={refreshChats}
              onOpenProfile={openProfile}
              onOpenGroupInfo={(c) => setGroupInfoChat(c)}
              onOpenPostModal={(p) => setLightboxPost(p)}
              onForwardMessage={(m) => setForwardMsg(m)}
              onStartCall={(peer, video) => setCallSession({ direction: 'outgoing', peer, video })}
              onStartWatchTogether={handleStartWatchTogether}
              onBurnPhoto={handleBurnPhoto}
              onZoomImage={(url) => setZoomImg(url)}
              onToast={showToast}
            />
          </main>
        </div>
      ) : (
        /* ==================== MODE 2: MORPHED SOCIAL MODE (FEED / QUKIS / EXPLORE / PROFILE) ==================== */
        <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden relative bg-transparent">
          {activeTab === 'feed' && (
            <FeedView
              me={user}
              posts={posts}
              feedMode={feedMode}
              storyGroups={storyGroups}
              notes={notes}
              dark={dark}
              onFeedModeChange={handleFeedModeChange}
              onToggleTheme={() => setDark((d) => !d)}
              onUpdatePost={updatePostInState}
              onDeletePost={deletePostInState}
              onFollowToggle={updateFollowInPosts}
              onOpenProfile={openProfile}
              onOpenComments={(p) => setCommentsPost(p)}
              onShareToChat={(p) => setSharePost(p)}
              onOpenExplore={() => setActiveTab('explore')}
              onOpenStory={(idx) => setStoryViewerIdx(idx)}
              onCreateStory={() => setCreateStoryOpen(true)}
              onEditNote={() => setNoteModalOpen(true)}
              onInspectNote={(n) => setInspectNote(n)}
              onToast={showToast}
            />
          )}

          {activeTab === 'clips' && (
            <ClipsView
              me={user}
              posts={posts}
              onUpdatePost={updatePostInState}
              onFollowToggle={updateFollowInPosts}
              onOpenProfile={openProfile}
              onOpenComments={(p) => setCommentsPost(p)}
              onShareToChat={(p) => setSharePost(p)}
              onCreateClip={() => setCreatePostMode('clip')}
              onToast={showToast}
            />
          )}

          {activeTab === 'explore' && (
            <ExploreView
              me={user}
              users={users}
              posts={posts}
              onBackToFeed={() => setActiveTab('feed')}
              onRefreshUsers={refreshUsers}
              onFollowToggle={updateFollowInPosts}
              onStartDm={startDm}
              onOpenProfile={openProfile}
              onOpenPostModal={(p) => setLightboxPost(p)}
              onToast={showToast}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              username={profileUsername || user.username}
              globalPosts={posts}
              storyGroups={storyGroups}
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              onBack={() => setActiveTab(prevTab)}
              onOpenStory={(idx) => setStoryViewerIdx(idx)}
              onStartDm={startDm}
              onOpenChannel={async (cid) => {
                await refreshChats();
                await selectChat(cid);
              }}
              onOpenCloseFriends={() => setCloseFriendsOpen(true)}
              onOpenPostModal={(p) => setLightboxPost(p)}
              onEditProfile={(prof, onDone) => setEditProfileState({ profile: prof, onDone })}
              onLogout={handleLogout}
              onToast={showToast}
            />
          )}

          {/* 5-Button Morphed Social Dock: [1: Quki → Чаты] [2: Лента] [3: +] [4: Qukis] [5: Профиль] */}
          <SocialDock
            me={user}
            activeTab={activeTab}
            totalUnread={totalUnread}
            onGoChats={() => setActiveTab('chats')}
            onSelectTab={(t) => {
              if (t === 'profile') setProfileUsername(user.username);
              setActiveTab(t);
            }}
            onOpenCreate={() => setQuickCreateOpen(true)}
          />
        </div>
      )}

      {/* Fullscreen Overlays */}
      {storyViewerIdx !== null && storyGroups.length > 0 && (
        <StoryViewer
          me={user}
          groups={storyGroups}
          startGroupIndex={storyViewerIdx}
          onClose={() => {
            setStoryViewerIdx(null);
            refreshStories();
          }}
          onToast={showToast}
        />
      )}

      {callSession && (
        <CallOverlay
          session={callSession}
          initialIce={earlyIceRef.current[callSession.peer.id] || []}
          onClose={() => {
            delete earlyIceRef.current[callSession.peer.id];
            setCallSession(null);
          }}
          onToast={showToast}
        />
      )}

      {watchChat && posts.length > 0 && (
        <WatchTogetherOverlay
          me={user}
          chat={watchChat}
          posts={posts}
          messages={messagesByChat[watchChat.id] || []}
          initialIndex={watchInitialIdx}
          onClose={() => setWatchTogetherChatId(null)}
          onToast={showToast}
        />
      )}

      {/* Modals */}
      {quickCreateOpen && (
        <QuickCreateModal
          onClose={() => setQuickCreateOpen(false)}
          onPickPost={() => setCreatePostMode('post')}
          onPickClip={() => setCreatePostMode('clip')}
          onPickStory={() => setCreateStoryOpen(true)}
          onPickNote={() => setNoteModalOpen(true)}
        />
      )}

      {closeFriendsOpen && (
        <CloseFriendsModal
          me={user}
          users={users}
          onClose={() => setCloseFriendsOpen(false)}
          onChanged={() => {
            refreshUsers();
            refreshStories();
            refreshNotes();
          }}
          onToast={showToast}
        />
      )}

      {inspectNote && (
        <NotePreviewModal
          note={inspectNote}
          onClose={() => setInspectNote(null)}
          onOpenProfile={openProfile}
          onStartDm={startDm}
        />
      )}

      {groupInfoChat && (
        <GroupInfoModal
          me={user}
          chat={groupInfoChat}
          onClose={() => setGroupInfoChat(null)}
          onOpenProfile={openProfile}
          onRefreshChats={refreshChats}
          onToast={showToast}
        />
      )}

      {forwardMsg && (
        <ForwardMessageModal
          message={forwardMsg}
          chats={chats}
          onClose={() => setForwardMsg(null)}
          onForwarded={(title) => showToast(`Переслано в «${title}»`)}
          onToast={showToast}
        />
      )}

      {newChatOpen && (
        <NewChatModal
          me={user}
          users={users}
          onClose={() => setNewChatOpen(false)}
          onOpenChat={async (cid) => {
            await refreshChats();
            await selectChat(cid);
          }}
          onToast={showToast}
        />
      )}

      {createPostMode && (
        <CreatePostModal
          mode={createPostMode}
          ownedChannels={ownedChannels}
          onClose={() => setCreatePostMode(null)}
          onCreated={() => {
            refreshPosts(feedMode);
            refreshChats();
            setActiveTab(createPostMode === 'clip' ? 'clips' : 'feed');
          }}
          onToast={showToast}
        />
      )}

      {createStoryOpen && (
        <CreateStoryModal
          onClose={() => setCreateStoryOpen(false)}
          onCreated={refreshStories}
          onToast={showToast}
        />
      )}

      {noteModalOpen && (
        <NoteModal
          myNote={notes.find((n) => n.user_id === user.id)}
          onClose={() => setNoteModalOpen(false)}
          onSaved={refreshNotes}
          onToast={showToast}
        />
      )}

      {commentsPost && (
        <CommentsModal
          post={commentsPost}
          drawer={activeTab === 'clips'}
          onClose={() => setCommentsPost(null)}
          onCountChange={(count) => updatePostInState({ ...commentsPost, comments_count: count })}
          onOpenProfile={(uname) => {
            setCommentsPost(null);
            setLightboxPost(null);
            openProfile(uname);
          }}
          onToast={showToast}
        />
      )}

      {sharePost && (
        <SharePostModal
          post={sharePost}
          chats={chats}
          onClose={() => setSharePost(null)}
          onSent={(chatTitle) => showToast(`Отправлено в «${chatTitle}»`)}
          onToast={showToast}
        />
      )}

      {lightboxPost && (
        <ModalShell
          title={`@${lightboxPost.author.username}`}
          onClose={() => setLightboxPost(null)}
          maxWidth="max-w-[500px]"
        >
          <MinimalPostItem
            me={user}
            post={lightboxPost}
            compact
            onUpdatePost={updatePostInState}
            onDeletePost={deletePostInState}
            onFollowToggle={updateFollowInPosts}
            onOpenProfile={(uname) => {
              setLightboxPost(null);
              openProfile(uname);
            }}
            onOpenComments={(p) => setCommentsPost(p)}
            onShareToChat={(p) => {
              setLightboxPost(null);
              setSharePost(p);
            }}
            onToast={showToast}
          />
        </ModalShell>
      )}

      {editProfileState && (
        <EditProfileModal
          profile={editProfileState.profile}
          onClose={() => setEditProfileState(null)}
          onSaved={(updatedUser) => {
            setUser(updatedUser);
            editProfileState.onDone();
          }}
          onToast={showToast}
        />
      )}

      {zoomImg && (
        <ModalShell title="Просмотр" onClose={() => setZoomImg(null)} maxWidth="max-w-[680px]">
          <img src={zoomImg} alt="" className="w-full max-h-[75vh] object-contain rounded-lg" />
        </ModalShell>
      )}

      {secretViewUrl && (
        <ModalShell
          title="Фото (исчезнет после закрытия)"
          onClose={() => setSecretViewUrl(null)}
          maxWidth="max-w-[520px]"
        >
          <img src={secretViewUrl} alt="" className="w-full max-h-[68vh] object-contain rounded-lg" />
          <p className="text-center text-[12px] text-amber-600 dark:text-amber-400">
            После закрытия этого окна фото навсегда сгорит и удалится с диска
          </p>
        </ModalShell>
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}

const ToastStack: React.FC<{ toasts: Array<{ id: number; text: string }> }> = ({ toasts }) => {
  if (!toasts.length) return null;
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[80] flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-[380px]">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="px-4 py-2 rounded-full glass-popover text-[13px] font-medium text-tg-text text-center"
        >
          {t.text}
        </div>
      ))}
    </div>
  );
};
