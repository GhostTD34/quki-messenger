const TOKEN_KEY = 'quki_token_v2';

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(t: string) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T = any>(path: string, options: RequestInit & { json?: any } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers as Record<string, string>) };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let body = options.body;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }

  const res = await fetch(path, { ...options, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Ошибка ${res.status}`);
  }
  return data as T;
}

type WsListener = (event: any) => void;

class SocketHub {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private timer: number | null = null;
  private pingTimer: number | null = null;
  private manualClose = false;

  connect() {
    const token = getToken();
    if (!token) return;
    this.manualClose = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping' });
      }, 25000);
    };
    ws.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data);
        this.listeners.forEach((fn) => fn(parsed));
      } catch {}
    };
    ws.onclose = () => {
      if (this.pingTimer) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!this.manualClose && getToken()) {
        if (this.timer) window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.connect(), 2000);
      }
    };
  }

  disconnect() {
    this.manualClose = true;
    if (this.timer) window.clearTimeout(this.timer);
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  get bufferedAmount(): number {
    return this.ws ? this.ws.bufferedAmount : 0;
  }

  send(payload: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  subscribe(fn: WsListener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const socket = new SocketHub();
