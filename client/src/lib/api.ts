const TOKEN_KEY = 'quki_token_v2';

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(t: string) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T = any>(path: string, options: RequestInit & { json?: any } = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let body = options.body;
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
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
  private reconnectAttempt = 0;
  private lastPongAt = 0;

  private startHeartbeat() {
    this.stopHeartbeat();
    const tick = () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        if (!this.manualClose && getToken()) this.ensureConnected();
        return;
      }
      // Detect half-open mobile TCP sockets after Wi-Fi -> 4G transitions
      if (this.lastPongAt && Date.now() - this.lastPongAt > 30000) {
        try {
          this.ws.close();
        } catch {}
        return;
      }
      this.send({ type: 'ping' });
    };

    try {
      const code = `setInterval(() => postMessage('tick'), 12000);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      const w = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      w.onmessage = tick;
      this.pingWorker = w;
      return;
    } catch {}

    this.pingTimer = window.setInterval(tick, 15000);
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
    if (this.timer) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.manualClose = false;
    this.bindLifecycle();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onclose = null;
        this.ws.onmessage = null;
        this.ws.close();
      } catch {}
    }
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.lastPongAt = Date.now();
      this.startHeartbeat();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let parsed: any;
      try {
        parsed = JSON.parse(e.data);
      } catch {
        return;
      }
      if (parsed?.type === 'pong') {
        this.lastPongAt = Date.now();
      }
      this.listeners.forEach((fn) => {
        try {
          fn(parsed);
        } catch {}
      });
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.stopHeartbeat();
      if (ev.code === 4001) return;
      if (!this.manualClose && getToken()) {
        if (this.timer) window.clearTimeout(this.timer);
        const delay = Math.min(8000, Math.round(700 * Math.pow(1.6, this.reconnectAttempt)));
        this.reconnectAttempt += 1;
        this.timer = window.setTimeout(() => this.connect(), delay);
      }
    };
  }

  disconnect() {
    this.manualClose = true;
    if (this.timer) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onclose = null;
        this.ws.onmessage = null;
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
