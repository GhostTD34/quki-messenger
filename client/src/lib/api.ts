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
  private pingWorker: Worker | null = null;
  private manualClose = false;
  private lifecycleBound = false;

  private startHeartbeat() {
    this.stopHeartbeat();
    // Web Worker timer resists Chrome background-tab timer throttling!
    try {
      const code = `setInterval(() => postMessage('tick'), 12000);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      const w = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      w.onmessage = () => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.send({ type: 'ping' });
        } else if (!this.manualClose && getToken()) {
          this.ensureConnected();
        }
      };
      this.pingWorker = w;
      return;
    } catch {}

    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping' });
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.pingWorker) {
      try {
        this.pingWorker.terminate();
      } catch {}
      this.pingWorker = null;
    }
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private bindLifecycle() {
    if (this.lifecycleBound) return;
    this.lifecycleBound = true;
    window.addEventListener('online', () => this.ensureConnected());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        this.ensureConnected();
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.send({ type: 'ping' });
        }
      }
    });
  }

  ensureConnected() {
    if (this.manualClose || !getToken()) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.connect();
  }

  connect() {
    const token = getToken();
    if (!token) return;
    this.manualClose = false;
    this.bindLifecycle();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {}
    }
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.startHeartbeat();
    };
    ws.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data);
        this.listeners.forEach((fn) => fn(parsed));
      } catch {}
    };
    ws.onclose = () => {
      this.stopHeartbeat();
      if (!this.manualClose && getToken()) {
        if (this.timer) window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.connect(), 700);
      }
    };
  }

  disconnect() {
    this.manualClose = true;
    if (this.timer) window.clearTimeout(this.timer);
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.onclose = null;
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
