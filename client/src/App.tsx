import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setOnAuthExpired, setToken, socket } from './lib/api';
import { playMessageReceived, primeCallSounds } from './lib/callSounds';
import {
  applyPrefsToDom,
  clearAllDrafts,
  getAllDrafts,
  getPrefs,
  isDndActive,
  resetPrefs,
  updatePrefs,
  type AccentKey,
  type QukiPrefs,
} from './lib/prefs';
import { parseRoute, syncBrowserUrl, type AppRoute } from './lib/router';
import { subscribeWebPush, unsubscribeWebPush } from './lib/push';
import type {
  Chat,
  ChatFolder,
  MainTab,
  Message,
  Note,
  NotificationItem,
  Post,
  StoryGroup,
  User,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { AppNav } from './components/AppNav';
import { ChatSidebar } from './components/ChatSidebar';
import { ChatWindow } from './components/ChatWindow';
import { FeedView, MinimalPostItem } from './components/FeedView';
import type { CallSession } from './components/CallOverlay';

const ClipsView = React.lazy(() => import('./components/ClipsView').then((m) => ({ default: m.ClipsView })));
const ExploreView = React.lazy(() => import('./components/ExploreView').then((m) => ({ default: m.ExploreView })));
const ProfileView = React.lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
const SettingsView = React.lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const StoryViewer = React.lazy(() => import('./components/StoryViewer').then((m) => ({ default: m.StoryViewer })));
const CallOverlay = React.lazy(() => import('./components/CallOverlay').then((m) => ({ default: m.CallOverlay })));
const WatchTogetherOverlay = React.lazy(() =>
  import('./components/WatchTogetherOverlay').then((m) => ({ default: m.WatchTogetherOverlay }))
);

const LazyFallback = () => (
  <div className="flex-1 flex items-center justify-center">
    <div className="w-5 h-5 rounded-full border-2 border-tg-border border-t-tg-accent animate-spin" />
  </div>
);
import {
  CloseFriendsModal,
  CommentsModal,
  CreatePostModal,
  CreateStoryModal,
  EditPostModal,
  EditProfileModal,
  ForwardMessageModal,
  GroupInfoModal,
  ModalShell,
  NewChatModal,
  NoteModal,
  NotePreviewModal,
  NotificationsModal,
  QuickCreateModal,
  ReportModal,
  SharePostModal,
  UserListModal,
} from './components/Modals';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);

  const initialRouteRef = useRef<AppRoute>(
    typeof window !== 'undefined'
      ? parseRoute(window.location.pathname, window.location.search)
      : { tab: 'chats', chatId: null }
  );
  const isPoppingRef = useRef(false);
  const hasSyncedUrlRef = useRef(false);

  const [prefs, setPrefs] = useState<QukiPrefs>(() => getPrefs());
  const [dark, setDark] = useState<boolean>(() => applyPrefsToDom(getPrefs()));
  const [activeTab, setActiveTab] = useState<MainTab>(initialRouteRef.current.tab);
  const [prevTab, setPrevTab] = useState<MainTab>('feed');
  const [feedMode, setFeedMode] = useState<'feed' | 'following'>('feed');
  const [profileUsername, setProfileUsername] = useState<string>(
    initialRouteRef.current.username || ''
  );
  const [profileInitialTab, setProfileInitialTab] = useState<'posts' | 'channel' | 'saved'>(
    initialRouteRef.current.profileTab || 'posts'
  );
  const [exploreInitialQuery, setExploreInitialQuery] = useState<string>(
    initialRouteRef.current.exploreQuery || ''
  );
  const [folder, setFolder] = useState<ChatFolder>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [draftsByChat, setDraftsByChat] = useState<Record<number, string>>(() => getAllDrafts());

  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<number | null>(
    initialRouteRef.current.chatId ?? null
  );
  const [messagesByChat, setMessagesByChat] = useState<Record<number, Message[]>>({});
  const [hasMoreByChat, setHasMoreByChat] = useState<Record<number, boolean>>({});
  const [onlineUsers, setOnlineUsers] = useState<Set<number>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<number, Record<number, string>>>({});
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  const [posts, setPosts] = useState<Post[]>([]);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Overlays / Modals
  const [storyViewerIdx, setStoryViewerIdx] = useState<number | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userListModal, setUserListModal] = useState<{ title: string; endpoint: string } | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [createPostMode, setCreatePostMode] = useState<'post' | 'clip' | null>(null);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [inspectNote, setInspectNote] = useState<Note | null>(null);
  const [groupInfoChatId, setGroupInfoChatId] = useState<number | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [commentsPost, setCommentsPost] = useState<Post | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [editPostModal, setEditPostModal] = useState<Post | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: 'user' | 'post' | 'comment' | 'message' | 'story' | 'chat';
    id: number;
    label: string;
  } | null>(null);
  const [lightboxPost, setLightboxPost] = useState<Post | null>(null);
  const [zoomImg, setZoomImg] = useState<string | null>(null);
  const [secretViewUrl, setSecretViewUrl] = useState<string | null>(null);
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const earlyIceRef = useRef<Record<number, RTCIceCandidateInit[]>>({});
  const typingExpireTimersRef = useRef<Record<string, number>>({});
  const toastTimersRef = useRef<Set<number>>(new Set());
  const loadingOlderRef = useRef(false);
  const bootedRef = useRef(false);
  const [watchTogetherChatId, setWatchTogetherChatId] = useState<number | null>(null);
  const [watchInitialIdx, setWatchInitialIdx] = useState<number>(0);
  const [editProfileState, setEditProfileState] = useState<{
    profile: User;
    onDone: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);
  const [wsReconnecting, setWsReconnecting] = useState(false);
  const [appLocked, setAppLocked] = useState<boolean>(() => Boolean(getPrefs().appLockPin));
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());

  // Fresh refs for WebSocket callback & async handlers
  const userRef = useRef<User | null>(null);
  const activeChatRef = useRef<number | null>(null);
  const activeTabRef = useRef<MainTab>('chats');
  const feedModeRef = useRef<'feed' | 'following'>('feed');
  const callSessionRef = useRef<CallSession | null>(null);
  const chatsRef = useRef<Chat[]>([]);
  userRef.current = user;
  activeChatRef.current = activeChatId;
  activeTabRef.current = activeTab;
  feedModeRef.current = feedMode;
  callSessionRef.current = callSession;
  chatsRef.current = chats;

  const handleUpdatePrefs = useCallback((patch: Partial<QukiPrefs>) => {
    const next = updatePrefs(patch);
    setPrefs(next);
    setDark(applyPrefsToDom(next));
  }, []);

  useEffect(() => {
    setDark(applyPrefsToDom(prefs));
    if (prefs.themeMode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setDark(applyPrefsToDom(getPrefs()));
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [prefs]);

  // Keep Web Audio unlocked across taps & background returns for incoming call ringtones
  useEffect(() => {
    const unlock = () => primeCallSounds();
    window.addEventListener('touchend', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('touchend', unlock);
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      toastTimersRef.current.forEach((id) => window.clearTimeout(id));
      Object.values(typingExpireTimersRef.current).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    const tid = window.setTimeout(() => {
      toastTimersRef.current.delete(tid);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
    toastTimersRef.current.add(tid);
  }, []);

  const refreshChats = useCallback(async () => {
    const res = await api<{ chats: Chat[] }>('/api/chats');
    setChats(res.chats || []);
    return res.chats || [];
  }, []);

  const refreshPostsSeqRef = useRef(0);
  const loadingMorePostsRef = useRef(false);
  const refreshPosts = useCallback(async (mode?: 'feed' | 'following') => {
    const seq = ++refreshPostsSeqRef.current;
    const targetMode = mode ?? feedModeRef.current;
    const res = await api<{ posts: Post[]; has_more?: boolean }>(`/api/posts?tab=${targetMode}&limit=40`);
    if (seq === refreshPostsSeqRef.current) {
      setPosts(res.posts || []);
      setPostsHasMore(Boolean(res.has_more));
    }
  }, []);

  const loadMorePosts = useCallback(async () => {
    if (loadingMorePostsRef.current) return;
    const oldest = posts[posts.length - 1];
    if (!oldest) return;
    loadingMorePostsRef.current = true;
    setLoadingMorePosts(true);
    const targetMode = feedModeRef.current;
    try {
      const res = await api<{ posts: Post[]; has_more?: boolean }>(
        `/api/posts?tab=${targetMode}&before_id=${oldest.id}&limit=40`
      );
      if (targetMode !== feedModeRef.current) return;
      const incoming = res.posts || [];
      setPosts((prev) => {
        const ids = new Set(prev.map((p) => p.id));
        const unique = incoming.filter((p) => !ids.has(p.id));
        return [...prev, ...unique];
      });
      setPostsHasMore(Boolean(res.has_more));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      loadingMorePostsRef.current = false;
      setLoadingMorePosts(false);
    }
  }, [posts, showToast]);

  const openPostById = useCallback(
    async (postId: number, withComments = false) => {
      try {
        const res = await api<{ post: Post }>(`/api/posts/${postId}`);
        if (res.post) {
          setLightboxPost(res.post);
          if (withComments) setCommentsPost(res.post);
        }
      } catch (err: any) {
        showToast(err.message || 'Публикация не найдена');
      }
    },
    [showToast]
  );

  const appendMessageLocally = useCallback((chatId: number, message: Message) => {
    setMessagesByChat((prev) => {
      const list = prev[chatId] || [];
      if (list.some((m) => m.id === message.id)) return prev;
      return { ...prev, [chatId]: [...list, message] };
    });
    setChats((prev) => {
      const updated = prev.map((c) =>
        c.id === chatId
          ? { ...c, last_message: message, updated_at: message.created_at, unread_count: 0 }
          : c
      );
      return updated.sort(
        (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated_at - a.updated_at
      );
    });
  }, []);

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

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await api<{ notifications: NotificationItem[]; unread_count: number }>('/api/notifications');
      setNotifications(res.notifications || []);
      setUnreadNotifs(res.unread_count || 0);
    } catch {}
  }, []);

  const selectChat = useCallback(
    async (chatId: number) => {
      setActiveTab('chats');
      activeChatRef.current = chatId;
      setActiveChatId(chatId);
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread_count: 0 } : c)));
      try {
        const res = await api<{ messages: Message[]; has_more: boolean }>(
          `/api/chats/${chatId}/messages?limit=50`
        );
        const fetched = res.messages || [];
        setMessagesByChat((prev) => {
          const existing = prev[chatId] || [];
          const maxFetchedId = fetched.length ? fetched[fetched.length - 1].id : 0;
          const newerRealtime = existing.filter(
            (m) => m.id > maxFetchedId && !fetched.some((f) => f.id === m.id)
          );
          return { ...prev, [chatId]: [...fetched, ...newerRealtime] };
        });
        setHasMoreByChat((prev) => ({ ...prev, [chatId]: Boolean(res.has_more) }));
        if (activeChatRef.current === chatId) {
          api(`/api/chats/${chatId}/read`, { method: 'POST' }).catch(() => {});
        }
      } catch (err: any) {
        showToast(err.message);
      }
    },
    [showToast]
  );

  const loadOlderMessages = useCallback(async () => {
    if (!activeChatId || loadingOlderRef.current) return;
    const current = messagesByChat[activeChatId] || [];
    if (!current.length) return;
    loadingOlderRef.current = true;
    const oldestId = current[0].id;
    const targetChatId = activeChatId;
    try {
      const res = await api<{ messages: Message[]; has_more: boolean }>(
        `/api/chats/${targetChatId}/messages?before_id=${oldestId}&limit=50`
      );
      const older = res.messages || [];
      setMessagesByChat((prev) => {
        const cur = prev[targetChatId] || [];
        const existingIds = new Set(cur.map((m) => m.id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
        return { ...prev, [targetChatId]: [...uniqueOlder, ...cur] };
      });
      setHasMoreByChat((prev) => ({ ...prev, [targetChatId]: Boolean(res.has_more) }));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      loadingOlderRef.current = false;
    }
  }, [activeChatId, messagesByChat, showToast]);

  const bootstrapUser = useCallback(
    async (u: User) => {
      userRef.current = u;
      setUser(u);
      if (!initialRouteRef.current.username) {
        setProfileUsername(u.username);
      }
      if (u.theme_accent && u.theme_accent !== getPrefs().accent) {
        const next = updatePrefs({ accent: u.theme_accent as AccentKey });
        setPrefs(next);
        setDark(applyPrefsToDom(next));
      }
      socket.connect();
      if (
        getPrefs().webNotifications &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        subscribeWebPush().catch(() => {});
      }
      const results = await Promise.allSettled([
        refreshChats(),
        refreshPosts('feed'),
        refreshStories(),
        refreshNotes(),
        refreshUsers(),
        refreshNotifications(),
      ]);
      const loadedChats = results[0].status === 'fulfilled' ? results[0].value : [];
      const initRoute = initialRouteRef.current;
      if (typeof initRoute.postId === 'number' && initRoute.postId > 0) {
        setActiveTab('feed');
        await openPostById(initRoute.postId);
      } else if (initRoute.tab === 'chats') {
        if (initRoute.chatId && loadedChats.some((c) => c.id === initRoute.chatId)) {
          await selectChat(initRoute.chatId);
        } else if (loadedChats.length > 0 && window.innerWidth >= 768) {
          await selectChat(loadedChats[0].id);
        } else {
          setActiveChatId(null);
        }
      }
    },
    [refreshChats, refreshPosts, refreshStories, refreshNotes, refreshUsers, refreshNotifications, selectChat, openPostById]
  );

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    (async () => {
      if (getToken()) {
        try {
          const me = await api<{ user: User }>('/api/auth/me');
          await bootstrapUser(me.user);
        } catch {
          setToken('');
          userRef.current = null;
          setUser(null);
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

      if (ev.type === 'ws:status') {
        setWsReconnecting(ev.status === 'reconnecting');
        return;
      }
      if (ev.type === 'ws:reconnected') {
        setWsReconnecting(false);
        setTypingByChat({});
        refreshChats().catch(() => {});
        refreshPosts().catch(() => {});
        refreshStories().catch(() => {});
        refreshNotes().catch(() => {});
        refreshNotifications().catch(() => {});
        const cid = activeChatRef.current;
        if (cid) {
          api<{ messages: Message[]; has_more: boolean }>(`/api/chats/${cid}/messages?limit=50`)
            .then((res) => {
              const fetched = res.messages || [];
              setMessagesByChat((prev) => {
                const existing = prev[cid] || [];
                const maxFetchedId = fetched.length ? fetched[fetched.length - 1].id : 0;
                const newerRealtime = existing.filter(
                  (m) => m.id > maxFetchedId && !fetched.some((f) => f.id === m.id)
                );
                return { ...prev, [cid]: [...fetched, ...newerRealtime] };
              });
              setHasMoreByChat((prev) => ({ ...prev, [cid]: Boolean(res.has_more) }));
              if (activeTabRef.current === 'chats' && activeChatRef.current === cid) {
                setChats((prev) => prev.map((c) => (c.id === cid ? { ...c, unread_count: 0 } : c)));
                api(`/api/chats/${cid}/read`, { method: 'POST' }).catch(() => {});
              }
            })
            .catch(() => {});
        }
        return;
      }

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
        const key = `${ev.chat_id}:${ev.user_id}`;
        if (typingExpireTimersRef.current[key]) {
          window.clearTimeout(typingExpireTimersRef.current[key]);
          delete typingExpireTimersRef.current[key];
        }
        setTypingByChat((prev) => {
          const copy = { ...(prev[ev.chat_id] || {}) };
          if (ev.is_typing) copy[ev.user_id] = ev.display_name || 'Собеседник';
          else delete copy[ev.user_id];
          return { ...prev, [ev.chat_id]: copy };
        });
        if (ev.is_typing) {
          typingExpireTimersRef.current[key] = window.setTimeout(() => {
            delete typingExpireTimersRef.current[key];
            setTypingByChat((prev) => {
              const cur = prev[ev.chat_id];
              if (!cur || !cur[ev.user_id]) return prev;
              const copy = { ...cur };
              delete copy[ev.user_id];
              return { ...prev, [ev.chat_id]: copy };
            });
          }, 4200);
        }
      } else if (ev.type === 'message:new') {
        const { chat_id, message } = ev as { chat_id: number; message: Message };
        const tkey = `${chat_id}:${message.sender_id}`;
        if (typingExpireTimersRef.current[tkey]) {
          window.clearTimeout(typingExpireTimersRef.current[tkey]);
          delete typingExpireTimersRef.current[tkey];
        }
        setTypingByChat((prev) => {
          const cur = prev[chat_id];
          if (!cur || !cur[message.sender_id]) return prev;
          const copy = { ...cur };
          delete copy[message.sender_id];
          return { ...prev, [chat_id]: copy };
        });
        setMessagesByChat((prev) => {
          const list = prev[chat_id];
          if (!list || list.some((m) => m.id === message.id)) return prev;
          return { ...prev, [chat_id]: [...list, message] };
        });

        const viewingThis = activeChatRef.current === chat_id && activeTabRef.current === 'chats';
        const chatObj = chatsRef.current.find((c) => c.id === chat_id);
        const isMuted = Boolean(chatObj?.muted);

        if (message.sender_id !== me.id) {
          const p = getPrefs();
          const typeAllowed =
            chatObj?.type === 'group'
              ? p.notifyGroups !== false
              : chatObj?.type === 'channel'
              ? p.notifyChannels !== false
              : p.notifyDm !== false;
          const dndOn = isDndActive(p);
          const previewText = p.hideNotifPreview
            ? 'Новое сообщение'
            : message.text || 'Медиа';
          if (!isMuted && typeAllowed && !dndOn) {
            playMessageReceived();
            if (document.hidden && p.webNotifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification(
                  p.hideNotifPreview ? 'Quki' : message.sender?.display_name || chatObj?.title || 'Quki',
                  { body: previewText }
                );
              } catch {}
            }
          }
          if (viewingThis) {
            api(`/api/chats/${chat_id}/read`, { method: 'POST' }).catch(() => {});
          } else if (!isMuted && typeAllowed && !dndOn) {
            showToast(`${message.sender?.display_name || 'Новое сообщение'}: ${previewText}`);
          }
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
          prev.map((c) => {
            if (c.id !== ev.chat_id) return c;
            const nextLast =
              c.last_message && c.last_message.id === ev.message_id
                ? { ...c.last_message, text: ev.text, edited_at: ev.edited_at }
                : c.last_message;
            const nextPin =
              c.pinned_message && c.pinned_message.id === ev.message_id
                ? { ...c.pinned_message, text: ev.text, edited_at: ev.edited_at }
                : c.pinned_message;
            return { ...c, last_message: nextLast, pinned_message: nextPin };
          })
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
        setChats((prev) =>
          prev.map((c) =>
            c.id === ev.chat_id && c.last_message && c.last_message.id === ev.message_id
              ? { ...c, last_message: { ...c.last_message, is_burned: true, media_url: '' } }
              : c
          )
        );
      } else if (ev.type === 'chat:theme') {
        setChats((prev) =>
          prev.map((c) => (c.id === ev.chat_id ? { ...c, theme: ev.theme } : c))
        );
      } else if (ev.type === 'chat:cleared') {
        setMessagesByChat((prev) => ({ ...prev, [ev.chat_id]: [] }));
        setChats((prev) =>
          prev.map((c) =>
            c.id === ev.chat_id
              ? { ...c, last_message: null, pinned_message: null, unread_count: 0 }
              : c
          )
        );
      } else if (ev.type === 'notification:new' && ev.notification) {
        setNotifications((prev) => [ev.notification, ...prev.slice(0, 49)]);
        const curPrefs = getPrefs();
        if (curPrefs.notifySocial && !isDndActive(curPrefs)) {
          setUnreadNotifs((c) => c + 1);
        }
      } else if (ev.type === 'chat:created' || ev.type === 'chat:updated' || ev.type === 'chat:member_left') {
        refreshChats();
      } else if (ev.type === 'post:new') {
        if (
          feedModeRef.current === 'feed' ||
          ev.post?.author?.id === me.id ||
          ev.post?.author_following
        ) {
          setPosts((prev) => (prev.some((p) => p.id === ev.post.id) ? prev : [ev.post, ...prev]));
        }
      } else if (ev.type === 'post:updated' && ev.post) {
        setPosts((prev) => prev.map((p) => (p.id === ev.post.id ? { ...p, ...ev.post } : p)));
        setLightboxPost((cur) => (cur?.id === ev.post.id ? { ...cur, ...ev.post } : cur));
        setCommentsPost((cur) => (cur?.id === ev.post.id ? { ...cur, ...ev.post } : cur));
        setSharePost((cur) => (cur?.id === ev.post.id ? { ...cur, ...ev.post } : cur));
      } else if (ev.type === 'post:deleted') {
        setPosts((prev) => prev.filter((p) => p.id !== ev.post_id));
        setLightboxPost((cur) => (cur?.id === ev.post_id ? null : cur));
        setCommentsPost((cur) => (cur?.id === ev.post_id ? null : cur));
        setSharePost((cur) => (cur?.id === ev.post_id ? null : cur));
      } else if (ev.type === 'story:new') {
        refreshStories();
      } else if (ev.type === 'note:updated') {
        refreshNotes();
      } else if (ev.type === 'call:ice' && ev.from_user_id && ev.candidate && !callSessionRef.current) {
        const list = earlyIceRef.current[ev.from_user_id] || [];
        if (list.length < 30) {
          list.push(ev.candidate);
          earlyIceRef.current[ev.from_user_id] = list;
        }
      } else if ((ev.type === 'call:end' || ev.type === 'call:reject') && ev.from_user_id && !callSessionRef.current) {
        delete earlyIceRef.current[ev.from_user_id];
      } else if (ev.type === 'call:offer' && ev.from_user) {
        const activeCall = callSessionRef.current;
        if (!activeCall) {
          setCallSession({
            direction: 'incoming',
            peer: ev.from_user,
            video: Boolean(ev.video),
            offer: ev.offer,
          });
        } else if (activeCall.peer.id === ev.from_user.id && activeCall.direction === 'outgoing') {
          // Simultaneous call glare tie-breaker: smaller user.id accepts incoming offer
          if (me.id < ev.from_user.id) {
            setCallSession({
              direction: 'incoming',
              peer: ev.from_user,
              video: Boolean(ev.video),
              offer: ev.offer,
            });
          }
        } else {
          socket.send({
            type: 'call:reject',
            target_user_id: ev.from_user.id,
            reason: 'busy',
          });
          showToast(`Пропущенный звонок: ${ev.from_user.display_name} (линия занята)`);
        }
      } else if (ev.type === 'watch:start' && ev.chat_id) {
        setWatchInitialIdx(typeof ev.index === 'number' ? ev.index : 0);
        setWatchTogetherChatId(ev.chat_id);
        showToast(`${ev.from_name || 'Собеседник'} запустил(а) Watch Together Qukis`);
      }
    });
  }, [refreshChats, refreshNotes, refreshStories, showToast]);

  const totalUnread = useMemo(
    () =>
      chats.reduce((acc, c) => {
        if (!prefs.countMutedInBadge && c.muted) return acc;
        return acc + (c.unread_count || 0);
      }, 0),
    [chats, prefs.countMutedInBadge]
  );

  // Auto-lock timer when App Lock PIN is set
  useEffect(() => {
    if (!user || !prefs.appLockPin) {
      setAppLocked(false);
      return;
    }
    const touch = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch, { passive: true });
    window.addEventListener('touchstart', touch, { passive: true });
    const interval = window.setInterval(() => {
      const mins = prefs.appLockTimeoutMin;
      if (mins > 0 && Date.now() - lastActivityRef.current >= mins * 60_000) {
        setAppLocked(true);
        setPinEntry('');
      }
    }, 15_000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('touchstart', touch);
      window.clearInterval(interval);
    };
  }, [user, prefs.appLockPin, prefs.appLockTimeoutMin]);

  // Sync app navigation state -> browser URL (History API)
  useEffect(() => {
    if (!user) return;
    if (isPoppingRef.current) {
      isPoppingRef.current = false;
      return;
    }
    const replace = !hasSyncedUrlRef.current;
    hasSyncedUrlRef.current = true;
    syncBrowserUrl(
      {
        tab: activeTab,
        chatId: activeChatId,
        postId: lightboxPost?.id ?? null,
        username: profileUsername || user.username,
        profileTab: profileInitialTab,
        exploreQuery: exploreInitialQuery,
      },
      replace
    );
  }, [user, activeTab, activeChatId, lightboxPost?.id, profileUsername, profileInitialTab, exploreInitialQuery]);

  // Handle browser Back / Forward buttons
  useEffect(() => {
    if (!user) return;
    const onPopState = () => {
      isPoppingRef.current = true;
      const route = parseRoute(window.location.pathname, window.location.search);
      if (typeof route.postId === 'number' && route.postId > 0) {
        void openPostById(route.postId);
        return;
      }
      setLightboxPost(null);
      if (route.tab === 'chats') {
        if (typeof route.chatId === 'number' && route.chatId > 0) {
          void selectChat(route.chatId);
        } else {
          activeChatRef.current = null;
          setActiveChatId(null);
          setActiveTab('chats');
        }
      } else if (route.tab === 'profile') {
        setProfileUsername(route.username || userRef.current?.username || '');
        setProfileInitialTab(route.profileTab || 'posts');
        setActiveTab('profile');
      } else if (route.tab === 'explore') {
        setExploreInitialQuery(route.exploreQuery || '');
        setActiveTab('explore');
      } else {
        setActiveTab(route.tab);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, selectChat, openPostById]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    if (!user || appLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveTab('chats');
        window.setTimeout(() => {
          const el = document.getElementById('quki-chat-search') as HTMLInputElement | null;
          el?.focus();
        }, 40);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !isEditing) {
        if (e.key === '1') { e.preventDefault(); setActiveTab('chats'); }
        else if (e.key === '2') { e.preventDefault(); setActiveTab('feed'); }
        else if (e.key === '3') { e.preventDefault(); setActiveTab('clips'); }
        else if (e.key === '4') { e.preventDefault(); setExploreInitialQuery(''); setActiveTab('explore'); }
        else if (e.key === '5') { e.preventDefault(); setProfileUsername(user.username); setActiveTab('profile'); }
        else if (e.key === '6') { e.preventDefault(); setActiveTab('settings'); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, appLocked]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  // Mark currently open chat as read whenever switching back from Social Mode to Chats
  useEffect(() => {
    if (activeTab === 'chats' && activeChat && activeChat.unread_count > 0) {
      const cid = activeChat.id;
      setChats((prev) => prev.map((c) => (c.id === cid ? { ...c, unread_count: 0 } : c)));
      api(`/api/chats/${cid}/read`, { method: 'POST' }).catch(() => {});
    }
  }, [activeTab, activeChat?.id, activeChat?.unread_count]);

  const groupInfoChat = useMemo(
    () => chats.find((c) => c.id === groupInfoChatId) || null,
    [chats, groupInfoChatId]
  );

  const ownedChannels = useMemo(
    () => chats.filter((c) => c.type === 'channel' && c.role === 'owner'),
    [chats]
  );

  const watchChat = useMemo(
    () => chats.find((c) => c.id === watchTogetherChatId) || null,
    [chats, watchTogetherChatId]
  );

  const handleLogout = useCallback(() => {
    if (getToken()) {
      unsubscribeWebPush().catch(() => {});
      api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    socket.disconnect();
    setWsReconnecting(false);
    setToken('');
    userRef.current = null;
    clearAllDrafts();
    setDraftsByChat({});
    Object.values(typingExpireTimersRef.current).forEach((t) => window.clearTimeout(t));
    typingExpireTimersRef.current = {};
    setUser(null);
    setChats([]);
    setActiveChatId(null);
    setMessagesByChat({});
    setHasMoreByChat({});
    setPosts([]);
    setPostsHasMore(false);
    setLoadingMorePosts(false);
    setStoryGroups([]);
    setNotes([]);
    setUsers([]);
    setOnlineUsers(new Set());
    setTypingByChat({});
    setNotifications([]);
    setUnreadNotifs(0);
    setActiveTab('chats');
    setFeedMode('feed');
    setFolder('all');
    setChatSearch('');
    setStoryViewerIdx(null);
    setQuickCreateOpen(false);
    setNotificationsOpen(false);
    setUserListModal(null);
    setNewChatOpen(false);
    setCloseFriendsOpen(false);
    setCreatePostMode(null);
    setCreateStoryOpen(false);
    setNoteModalOpen(false);
    setInspectNote(null);
    setGroupInfoChatId(null);
    setForwardMsg(null);
    setCommentsPost(null);
    setSharePost(null);
    setEditPostModal(null);
    setReportTarget(null);
    setLightboxPost(null);
    setZoomImg(null);
    setSecretViewUrl(null);
    setCallSession(null);
    setWatchTogetherChatId(null);
    setEditProfileState(null);
    earlyIceRef.current = {};
    hasSyncedUrlRef.current = false;
    initialRouteRef.current = { tab: 'chats', chatId: null };
    if (typeof window !== 'undefined' && window.history) {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  useEffect(() => {
    setOnAuthExpired(() => {
      if (getToken()) {
        handleLogout();
        showToast('Сессия истекла — войдите заново');
      }
    });
    return () => setOnAuthExpired(null);
  }, [handleLogout, showToast]);

  const openProfile = (uname: string, tab: 'posts' | 'channel' | 'saved' = 'posts') => {
    if (activeTab !== 'profile') setPrevTab(activeTab);
    setProfileUsername(uname);
    setProfileInitialTab(tab);
    setActiveTab('profile');
  };

  const openSavedMessages = async () => {
    try {
      const res = await api<{ chat: Chat }>('/api/chats/saved', { method: 'POST' });
      await refreshChats();
      await selectChat(res.chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleOpenHashtag = (tag: string) => {
    setExploreInitialQuery(tag);
    setActiveTab('explore');
  };

  const handleCallLog = async (peerId: number, text: string, durationSec: number) => {
    try {
      const res = await api<{ chat: Chat }>('/api/chats/dm', {
        method: 'POST',
        json: { user_id: peerId },
      });
      const fd = new FormData();
      fd.append('kind', 'call');
      fd.append('text', text);
      fd.append('duration_sec', String(durationSec));
      await api(`/api/chats/${res.chat.id}/messages`, { method: 'POST', body: fd });
      refreshChats();
    } catch {}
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
    const cid = activeChatRef.current;
    try {
      const res = await api<{ media_url: string; burned: boolean }>(`/api/messages/${msgId}/burn`, {
        method: 'POST',
      });
      if (res.media_url) setSecretViewUrl(res.media_url);
      if (cid) {
        setMessagesByChat((prev) => ({
          ...prev,
          [cid]: (prev[cid] || []).map((m) =>
            m.id === msgId ? { ...m, is_burned: true, media_url: '' } : m
          ),
        }));
        setChats((prev) =>
          prev.map((c) =>
            c.id === cid && c.last_message?.id === msgId
              ? { ...c, last_message: { ...c.last_message, is_burned: true, media_url: '' } }
              : c
          )
        );
      }
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const updatePostInState = (updated: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setLightboxPost((cur) => (cur?.id === updated.id ? updated : cur));
    setCommentsPost((cur) => (cur?.id === updated.id ? updated : cur));
  };

  const deletePostInState = (postId: number) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    setLightboxPost((cur) => (cur?.id === postId ? null : cur));
    setCommentsPost((cur) => (cur?.id === postId ? null : cur));
    setSharePost((cur) => (cur?.id === postId ? null : cur));
  };

  const updateFollowInPosts = (uid: number, following: boolean) => {
    setPosts((prev) =>
      prev.map((p) => (p.user_id === uid ? { ...p, author_following: following } : p))
    );
    setUsers((prev) =>
      prev.map((u) => (u.id === uid ? { ...u, following } : u))
    );
    setLightboxPost((cur) =>
      cur && cur.user_id === uid ? { ...cur, author_following: following } : cur
    );
  };

  const handleFeedModeChange = async (mode: 'feed' | 'following') => {
    setFeedMode(mode);
    await refreshPosts(mode);
  };

  const handleStartWatchTogether = (chat: Chat) => {
    if (!posts.length) {
      return showToast('Пока нет Qukis для совместного просмотра');
    }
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
          onAuthenticated={(u) => bootstrapUser(u)}
          onToast={showToast}
        />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const isTelegramMode = activeTab === 'chats';
  const showSidebarOnMobile = isTelegramMode && activeChatId === null;
  const hideNavOnMobile = (isTelegramMode && activeChatId !== null) || (activeTab === 'clips' && Boolean(commentsPost));

  return (
    <div className="h-full w-full flex flex-col md:flex-row overflow-hidden quki-ambient relative">
      {wsReconnecting && (
        <div
          role="status"
          className="fixed top-[max(10px,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[70] px-3.5 py-1.5 rounded-full glass-popover text-[12px] font-medium text-amber-600 dark:text-amber-400 flex items-center gap-2 pointer-events-none"
        >
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          <span>Переподключение...</span>
        </div>
      )}
      {/* Unified Primary Nav: Left vertical rail on Desktop + Single Constant 5-slot Dock on Mobile */}
      <AppNav
        me={user}
        activeTab={activeTab}
        isOwnProfile={!profileUsername || profileUsername === user.username}
        totalUnread={totalUnread}
        unreadNotifs={unreadNotifs}
        hideOnMobile={hideNavOnMobile}
        onSelectTab={(t) => {
          if (t === 'chats' && activeTab === 'chats' && window.innerWidth < 768) {
            setActiveChatId(null);
            return;
          }
          if (t === 'profile') {
            setProfileUsername(user.username);
            setProfileInitialTab('posts');
          }
          if (t === 'explore') setExploreInitialQuery('');
          setActiveTab(t);
        }}
        onOpenCreate={() => setQuickCreateOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
      />

      {/* Main Stage */}
      <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden relative bg-transparent">
        {isTelegramMode ? (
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
                draftsByChat={draftsByChat}
                unreadNotifs={unreadNotifs}
                onSelectChat={selectChat}
                onOpenNotifications={() => setNotificationsOpen(true)}
                onOpenSaved={openSavedMessages}
                onFolderChange={setFolder}
                onSearchChange={setChatSearch}
                onNewChat={() => setNewChatOpen(true)}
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
                onMessageSent={appendMessageLocally}
                onDraftChange={(cid, val) =>
                  setDraftsByChat((prev) => {
                    const copy = { ...prev };
                    if (val.trim()) copy[cid] = val;
                    else delete copy[cid];
                    return copy;
                  })
                }
                onOpenProfile={(uname) => openProfile(uname)}
                onOpenGroupInfo={(c) => setGroupInfoChatId(c.id)}
                onOpenPostModal={(p) => setLightboxPost(p)}
                onForwardMessage={(m) => setForwardMsg(m)}
                onStartCall={(peer, video) => setCallSession({ direction: 'outgoing', peer, video })}
                onStartWatchTogether={handleStartWatchTogether}
                onHashtagClick={handleOpenHashtag}
                onNewChat={() => setNewChatOpen(true)}
                onOpenSaved={openSavedMessages}
                onOpenFeed={() => setActiveTab('feed')}
                onOpenSettings={() => {
                  setPrevTab('chats');
                  setActiveTab('settings');
                }}
                onBurnPhoto={handleBurnPhoto}
                onZoomImage={(url) => setZoomImg(url)}
                onToast={showToast}
              />
            </main>
          </div>
        ) : (
          <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden relative bg-transparent">
            {activeTab === 'feed' && (
              <FeedView
                me={user}
                users={users}
                posts={posts}
                feedMode={feedMode}
                storyGroups={storyGroups}
                notes={notes}
                unreadNotifs={unreadNotifs}
                hasMore={postsHasMore}
                loadingMore={loadingMorePosts}
                onLoadMore={loadMorePosts}
                onFeedModeChange={handleFeedModeChange}
                onOpenNotifications={() => setNotificationsOpen(true)}
                onOpenCreate={() => setQuickCreateOpen(true)}
                onCreatePost={() => setCreatePostMode('post')}
                onUpdatePost={updatePostInState}
                onDeletePost={deletePostInState}
                onEditPost={(p) => setEditPostModal(p)}
                onReportPost={(p) =>
                  setReportTarget({
                    type: 'post',
                    id: p.id,
                    label: `Публикация @${p.author.username}`,
                  })
                }
                onFollowToggle={updateFollowInPosts}
                onOpenProfile={(uname) => openProfile(uname)}
                onOpenComments={(p) => setCommentsPost(p)}
                onOpenLikes={(p) =>
                  setUserListModal({
                    title: 'Нравится',
                    endpoint: `/api/posts/${p.id}/likes`,
                  })
                }
                onHashtagClick={handleOpenHashtag}
                onShareToChat={(p) => setSharePost(p)}
                onOpenExplore={() => {
                  setExploreInitialQuery('');
                  setActiveTab('explore');
                }}
                onOpenStory={(idx) => setStoryViewerIdx(idx)}
                onCreateStory={() => setCreateStoryOpen(true)}
                onEditNote={() => setNoteModalOpen(true)}
                onInspectNote={(n) => setInspectNote(n)}
                onToast={showToast}
              />
            )}

            {activeTab === 'clips' && (
              <React.Suspense fallback={<LazyFallback />}>
                <ClipsView
                  me={user}
                  posts={posts}
                  onUpdatePost={updatePostInState}
                  onFollowToggle={updateFollowInPosts}
                  onOpenProfile={(uname) => openProfile(uname)}
                  onOpenComments={(p) => setCommentsPost(p)}
                  onShareToChat={(p) => setSharePost(p)}
                  onCreateClip={() => setCreatePostMode('clip')}
                  onToast={showToast}
                />
              </React.Suspense>
            )}

            {activeTab === 'explore' && (
              <React.Suspense fallback={<LazyFallback />}>
                <ExploreView
                  me={user}
                  users={users}
                  posts={posts}
                  initialQuery={exploreInitialQuery}
                  onBackToFeed={() => setActiveTab('feed')}
                  onRefreshUsers={refreshUsers}
                  onFollowToggle={updateFollowInPosts}
                  onStartDm={startDm}
                  onOpenProfile={(uname) => openProfile(uname)}
                  onOpenPostModal={(p) => setLightboxPost(p)}
                  onToast={showToast}
                />
              </React.Suspense>
            )}

            {activeTab === 'profile' && (
              <React.Suspense fallback={<LazyFallback />}>
                <ProfileView
                  username={profileUsername || user.username}
                  initialTab={profileInitialTab}
                  globalPosts={posts}
                  storyGroups={storyGroups}
                  unreadNotifs={unreadNotifs}
                  onBack={() => setActiveTab(prevTab)}
                  onOpenNotifications={() => setNotificationsOpen(true)}
                  onOpenSettings={() => {
                    setPrevTab('profile');
                    setActiveTab('settings');
                  }}
                  onOpenStory={(idx) => setStoryViewerIdx(idx)}
                  onOpenFollowers={(uname) =>
                    setUserListModal({
                      title: 'Подписчики',
                      endpoint: `/api/users/${encodeURIComponent(uname)}/followers`,
                    })
                  }
                  onOpenFollowing={(uname) =>
                    setUserListModal({
                      title: 'Подписки',
                      endpoint: `/api/users/${encodeURIComponent(uname)}/following`,
                    })
                  }
                  onStartDm={startDm}
                  onOpenChannel={async (cid) => {
                    await refreshChats();
                    await selectChat(cid);
                  }}
                  onOpenPostModal={(p) => setLightboxPost(p)}
                  onEditProfile={(prof, onDone) => setEditProfileState({ profile: prof, onDone })}
                  onReportUser={(prof) =>
                    setReportTarget({
                      type: 'user',
                      id: prof.id,
                      label: `Профиль @${prof.username}`,
                    })
                  }
                  onOpenCreate={() => setQuickCreateOpen(true)}
                  onToast={showToast}
                />
              </React.Suspense>
            )}

            {activeTab === 'settings' && (
              <React.Suspense fallback={<LazyFallback />}>
                <SettingsView
                  me={user}
                  prefs={prefs}
                  chats={chats}
                  onBack={() => setActiveTab(prevTab)}
                  onUpdatePrefs={handleUpdatePrefs}
                  onUserUpdated={(updated) => setUser(updated)}
                  onEditProfile={() =>
                    setEditProfileState({
                      profile: user,
                      onDone: () => {
                        refreshChats();
                        refreshPosts();
                      },
                    })
                  }
                  onOpenCloseFriends={() => setCloseFriendsOpen(true)}
                  onOpenSavedTab={() => openProfile(user.username, 'saved')}
                  onRefreshChats={refreshChats}
                  onClearDrafts={() => {
                    setDraftsByChat(clearAllDrafts());
                    showToast('Локальные черновики очищены');
                  }}
                  onResetPrefs={() => {
                    const next = resetPrefs();
                    setPrefs(next);
                    setDark(applyPrefsToDom(next));
                    setAppLocked(false);
                    showToast('Настройки сброшены');
                  }}
                  onLockApp={() => {
                    setPinEntry('');
                    setPinError(false);
                    setAppLocked(true);
                  }}
                  onLogout={handleLogout}
                  onToast={showToast}
                />
              </React.Suspense>
            )}
          </div>
        )}
      </div>

      {/* App Lock PIN Overlay */}
      {user && appLocked && prefs.appLockPin && (
        <div className="fixed inset-0 z-[120] bg-tg-bg/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 select-none">
          <img
            src={user.avatar_url}
            alt=""
            className="w-16 h-16 rounded-full object-cover border border-black/10 dark:border-white/15 mb-3"
          />
          <div className="text-[17px] font-semibold text-tg-text">
            Введите код-пароль
          </div>
          <div className="text-[12.5px] text-tg-muted mt-0.5 mb-5">
            @{user.username}
          </div>

          <div className={`flex items-center gap-3.5 mb-7 ${pinError ? 'animate-pulse' : ''}`}>
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`w-3.5 h-3.5 rounded-full border transition-all ${
                  i < pinEntry.length
                    ? pinError
                      ? 'bg-rose-500 border-rose-500 scale-110'
                      : 'bg-tg-accent border-tg-accent scale-110'
                    : 'border-tg-muted/50'
                }`}
              />
            ))}
          </div>

          <div className="grid grid-cols-3 gap-3 w-[240px]">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => {
                  if (pinEntry.length >= 4) return;
                  const next = pinEntry + digit;
                  setPinError(false);
                  setPinEntry(next);
                  if (next.length === 4) {
                    if (next === prefs.appLockPin) {
                      lastActivityRef.current = Date.now();
                      setAppLocked(false);
                      setPinEntry('');
                    } else {
                      setPinError(true);
                      window.setTimeout(() => {
                        setPinEntry('');
                        setPinError(false);
                      }, 450);
                    }
                  }
                }}
                className="h-14 rounded-2xl glass-btn text-[20px] font-medium text-tg-text active:scale-95 transition"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={handleLogout}
              className="h-14 rounded-2xl text-[12px] font-medium text-rose-500 hover:bg-rose-500/10"
            >
              Выйти
            </button>
            <button
              type="button"
              onClick={() => {
                if (pinEntry.length >= 4) return;
                const next = pinEntry + '0';
                setPinError(false);
                setPinEntry(next);
                if (next.length === 4) {
                  if (next === prefs.appLockPin) {
                    lastActivityRef.current = Date.now();
                    setAppLocked(false);
                    setPinEntry('');
                  } else {
                    setPinError(true);
                    window.setTimeout(() => {
                      setPinEntry('');
                      setPinError(false);
                    }, 450);
                  }
                }
              }}
              className="h-14 rounded-2xl glass-btn text-[20px] font-medium text-tg-text active:scale-95 transition"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPinEntry((v) => v.slice(0, -1))}
              className="h-14 rounded-2xl glass-btn text-[14px] font-medium text-tg-muted hover:text-tg-text active:scale-95 transition"
            >
              ⌫
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Overlays */}
      {storyViewerIdx !== null && storyGroups.length > 0 && (
        <React.Suspense fallback={null}>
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
        </React.Suspense>
      )}

      {callSession && (
        <React.Suspense fallback={null}>
          <CallOverlay
            key={`${callSession.peer.id}-${callSession.direction}-${callSession.video ? 'v' : 'a'}`}
            session={callSession}
            initialIce={
              callSession.direction === 'incoming' ? earlyIceRef.current[callSession.peer.id] || [] : []
            }
            onClose={() => {
              delete earlyIceRef.current[callSession.peer.id];
              setCallSession(null);
            }}
            onCallLog={handleCallLog}
            onToast={showToast}
          />
        </React.Suspense>
      )}

      {watchChat && posts.length > 0 && (
        <React.Suspense fallback={null}>
          <WatchTogetherOverlay
            me={user}
            chat={watchChat}
            posts={posts}
            messages={messagesByChat[watchChat.id] || []}
            initialIndex={watchInitialIdx}
            onClose={() => setWatchTogetherChatId(null)}
            onToast={showToast}
          />
        </React.Suspense>
      )}

      {/* Modals */}
      {quickCreateOpen && (
        <QuickCreateModal
          onClose={() => setQuickCreateOpen(false)}
          onPickPost={() => setCreatePostMode('post')}
          onPickClip={() => setCreatePostMode('clip')}
          onPickStory={() => setCreateStoryOpen(true)}
          onPickNote={() => setNoteModalOpen(true)}
          onPickChat={() => setNewChatOpen(true)}
        />
      )}

      {notificationsOpen && (
        <NotificationsModal
          notifications={notifications}
          onClose={() => setNotificationsOpen(false)}
          onMarkAllRead={() => {
            setUnreadNotifs(0);
            setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
            api('/api/notifications/read', { method: 'POST' }).catch(() => {});
          }}
          onOpenProfile={(uname) => openProfile(uname)}
          onOpenChatId={(cid) => selectChat(cid)}
          onOpenPostId={(pid) => openPostById(pid, true)}
        />
      )}

      {userListModal && (
        <UserListModal
          title={userListModal.title}
          endpoint={userListModal.endpoint}
          onClose={() => setUserListModal(null)}
          onOpenProfile={(uname) => openProfile(uname)}
          onToast={showToast}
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
          users={users}
          onClose={() => setGroupInfoChatId(null)}
          onOpenProfile={openProfile}
          onRefreshChats={refreshChats}
          onLeftChat={(cid) => {
            if (activeChatRef.current === cid) {
              activeChatRef.current = null;
              setActiveChatId(null);
            }
            setChats((prev) => prev.filter((c) => c.id !== cid));
            refreshChats();
          }}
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
          onOpenSaved={openSavedMessages}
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

      {lightboxPost && (
        <ModalShell
          title={`@${lightboxPost.author.username}`}
          onClose={() => setLightboxPost(null)}
          maxWidth="max-w-[500px]"
        >
          <MinimalPostItem
            key={lightboxPost.id}
            me={user}
            post={lightboxPost}
            compact
            onUpdatePost={updatePostInState}
            onDeletePost={deletePostInState}
            onEditPost={(p) => setEditPostModal(p)}
            onReportPost={(p) =>
              setReportTarget({
                type: 'post',
                id: p.id,
                label: `Публикация @${p.author.username}`,
              })
            }
            onFollowToggle={updateFollowInPosts}
            onOpenProfile={(uname) => {
              setLightboxPost(null);
              openProfile(uname);
            }}
            onOpenComments={(p) => setCommentsPost(p)}
            onOpenLikes={(p) =>
              setUserListModal({
                title: 'Нравится',
                endpoint: `/api/posts/${p.id}/likes`,
              })
            }
            onHashtagClick={(tag) => {
              setLightboxPost(null);
              handleOpenHashtag(tag);
            }}
            onShareToChat={(p) => {
              setLightboxPost(null);
              setSharePost(p);
            }}
            onToast={showToast}
          />
        </ModalShell>
      )}

      {commentsPost && (
        <CommentsModal
          post={commentsPost}
          meId={user.id}
          drawer={activeTab === 'clips'}
          onClose={() => setCommentsPost(null)}
          onCountChange={(count) => {
            const targetId = commentsPost.id;
            setPosts((prev) =>
              prev.map((p) => (p.id === targetId ? { ...p, comments_count: count } : p))
            );
            setLightboxPost((cur) =>
              cur?.id === targetId ? { ...cur, comments_count: count } : cur
            );
            setCommentsPost((cur) =>
              cur?.id === targetId ? { ...cur, comments_count: count } : cur
            );
          }}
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

      {editPostModal && (
        <EditPostModal
          post={editPostModal}
          onClose={() => setEditPostModal(null)}
          onSaved={(updated) => {
            updatePostInState(updated);
            setSharePost((cur) => (cur?.id === updated.id ? updated : cur));
          }}
          onToast={showToast}
        />
      )}

      {reportTarget && (
        <ReportModal
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetLabel={reportTarget.label}
          onClose={() => setReportTarget(null)}
          onToast={showToast}
        />
      )}

      {editProfileState && (
        <EditProfileModal
          profile={editProfileState.profile}
          onClose={() => setEditProfileState(null)}
          onSaved={(updatedUser) => {
            const oldUname = editProfileState.profile.username;
            setUser(updatedUser);
            userRef.current = updatedUser;
            if (!profileUsername || profileUsername === oldUname) {
              setProfileUsername(updatedUser.username);
            }
            refreshChats();
            refreshPosts();
            refreshStories();
            refreshNotes();
            refreshUsers();
            if (updatedUser.username === oldUname) {
              editProfileState.onDone();
            }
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
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[calc(12px+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[80] flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-[380px]"
    >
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
