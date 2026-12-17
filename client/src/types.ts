export interface User {
  id: number;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string;
  is_verified: boolean;
  theme_accent: string;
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
    | 'story_reply';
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

export type MainTab = 'chats' | 'feed' | 'clips' | 'explore' | 'profile';
export type ChatFolder = 'all' | 'dm' | 'group' | 'channel';
