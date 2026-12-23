export interface User {
  id: number;
  username: string;
  display_name: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  email?: string;
  is_dev?: boolean;
  bio: string;
  avatar_url: string;
  is_verified: boolean;
  theme_accent: string;
  privacy_last_seen?: 'everyone' | 'close_friends' | 'nobody';
  privacy_read_receipts?: boolean;
  privacy_messages?: 'everyone' | 'followers' | 'close_friends' | 'nobody';
  privacy_calls?: 'everyone' | 'followers' | 'close_friends' | 'nobody';
  privacy_groups?: 'everyone' | 'followers' | 'close_friends' | 'nobody';
  privacy_stories?: 'everyone' | 'followers' | 'close_friends';
  privacy_typing?: boolean;
  is_blocked?: boolean;
  last_seen: number;
  online: boolean;
  following?: boolean;
  is_close_friend?: boolean;
  followers_count?: number;
  following_count?: number;
  posts_count?: number;
  is_me?: boolean;
}

export interface Note {
  id: number;
  user_id: number;
  text: string;
  mood_emoji: string;
  close_friends_only?: boolean;
  created_at: number;
  user: User;
}

export interface StoryItem {
  id: number;
  user_id: number;
  media_url: string;
  media_type: 'image' | 'video';
  caption: string;
  close_friends_only?: boolean;
  created_at: number;
  viewed: boolean;
  views_count: number;
}

export interface StoryGroup {
  user: User;
  stories: StoryItem[];
  has_unseen: boolean;
  has_close_friends?: boolean;
}

export interface MediaItem {
  url: string;
  type: 'image' | 'video';
}

export interface Post {
  id: number;
  user_id: number;
  author: User;
  author_following: boolean;
  media_url: string;
  media_type: 'image' | 'video';
  media_items?: MediaItem[];
  caption: string;
  location: string;
  channel_id?: number | null;
  created_at: number;
  likes_count: number;
  liked: boolean;
  bookmarked: boolean;
  comments_count: number;
}

export interface PostComment {
  id: number;
  text: string;
  created_at: number;
  author: User;
}

export interface Reaction {
  emoji: string;
  count: number;
  me: boolean;
}

export interface Message {
  id: number;
  chat_id: number;
  sender_id: number;
  sender: User | null;
  kind:
    | 'text'
    | 'image'
    | 'video'
    | 'voice'
    | 'video_note'
    | 'secret_image'
    | 'shared_post'
    | 'story_reply'
    | 'call';
  text: string;
  media_url: string;
  reply_to: { id: number; text: string; sender_name: string } | null;
  shared_post: Post | null;
  story_preview: {
    id: number;
    media_url: string;
    media_type?: 'image' | 'video';
    caption: string;
    username: string;
    display_name: string;
    avatar_url: string;
  } | null;
  is_burned: boolean;
  is_deleted?: boolean;
  edited_at?: number;
  forwarded_from?: string;
  duration_sec: number;
  reactions: Reaction[];
  is_read: boolean;
  created_at: number;
}

export interface LinkedChannel {
  id: number;
  title: string;
  description: string;
  members_count: number;
  is_member: boolean;
  messages: Message[];
}

export interface Chat {
  id: number;
  type: 'dm' | 'group' | 'channel';
  title: string;
  description: string;
  avatar_url: string;
  theme: 'obsidian' | 'neon' | 'aurora' | 'sunset';
  pinned: boolean;
  muted?: boolean;
  is_saved?: boolean;
  pinned_message?: Message | null;
  linked_user_id?: number | null;
  role: string;
  online: boolean;
  is_verified: boolean;
  other_user: User | null;
  members_count: number;
  members: User[];
  last_message: Message | null;
  unread_count: number;
  updated_at: number;
}

export interface NotificationItem {
  id: number;
  kind: 'like' | 'comment' | 'follow' | 'story_reply' | string;
  entity_id: number;
  text: string;
  is_read: boolean;
  created_at: number;
  actor: User | null;
}

export interface StoryViewerItem {
  user: User;
  viewed_at: number;
}

export interface SessionItem {
  id: string;
  device_name: string;
  ip_address: string;
  created_at: number;
  last_active_at: number;
  is_current: boolean;
}

export type MainTab = 'chats' | 'feed' | 'clips' | 'explore' | 'profile' | 'settings';
export type ChatFolder = 'all' | 'dm' | 'group' | 'channel';
