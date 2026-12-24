import type { MainTab } from '../types';

export interface AppRoute {
  tab: MainTab;
  chatId?: number | null;
  postId?: number | null;
  username?: string;
  profileTab?: 'posts' | 'channel' | 'saved';
  exploreQuery?: string;
}

const VALID_PROFILE_TABS = new Set(['posts', 'channel', 'saved']);

export function parseRoute(pathname: string, search = ''): AppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  const postMatch = cleanPath.match(/^\/(?:post|p)\/(\d+)$/);
  if (postMatch) {
    const id = Number(postMatch[1]);
    if (Number.isInteger(id) && id > 0) {
      return { tab: 'feed', postId: id };
    }
  }

  const chatMatch = cleanPath.match(/^\/chat\/(\d+)$/);
  if (chatMatch) {
    const id = Number(chatMatch[1]);
    if (Number.isInteger(id) && id > 0) {
      return { tab: 'chats', chatId: id };
    }
  }

  if (cleanPath === '/' || cleanPath === '/chats') {
    return { tab: 'chats', chatId: null };
  }

  if (cleanPath === '/feed') {
    return { tab: 'feed' };
  }

  if (cleanPath === '/qukis' || cleanPath === '/clips') {
    return { tab: 'clips' };
  }

  if (cleanPath === '/explore') {
    return { tab: 'explore', exploreQuery: params.get('q') || '' };
  }

  const profileMatch = cleanPath.match(/^\/u\/([^/]+)$/);
  if (profileMatch) {
    const rawTab = params.get('tab') || 'posts';
    const profileTab = VALID_PROFILE_TABS.has(rawTab)
      ? (rawTab as 'posts' | 'channel' | 'saved')
      : 'posts';
    let username = profileMatch[1];
    try {
      username = decodeURIComponent(username);
    } catch {}
    return { tab: 'profile', username, profileTab };
  }

  if (cleanPath === '/settings' || cleanPath.startsWith('/settings/')) {
    return { tab: 'settings' };
  }

  return { tab: 'chats', chatId: null };
}

export function buildRouteUrl(route: AppRoute): string {
  if (typeof route.postId === 'number' && route.postId > 0) {
    return `/post/${route.postId}`;
  }
  switch (route.tab) {
    case 'chats':
      return typeof route.chatId === 'number' && route.chatId > 0
        ? `/chat/${route.chatId}`
        : '/chats';
    case 'feed':
      return '/feed';
    case 'clips':
      return '/qukis';
    case 'explore':
      return route.exploreQuery
        ? `/explore?q=${encodeURIComponent(route.exploreQuery)}`
        : '/explore';
    case 'profile': {
      const uname = encodeURIComponent(route.username || '');
      const tab =
        route.profileTab && route.profileTab !== 'posts'
          ? `?tab=${route.profileTab}`
          : '';
      return uname ? `/u/${uname}${tab}` : '/feed';
    }
    case 'settings':
      return '/settings';
    default:
      return '/chats';
  }
}

export function syncBrowserUrl(route: AppRoute, replace = false): void {
  if (typeof window === 'undefined' || !window.history) return;
  const next = buildRouteUrl(route);
  const current = window.location.pathname + window.location.search;
  if (next === current) return;
  if (replace) {
    window.history.replaceState(null, '', next);
  } else {
    window.history.pushState(null, '', next);
  }
}
