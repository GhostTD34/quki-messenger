import { api } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export async function subscribeWebPush(): Promise<'subscribed' | 'unconfigured' | 'unsupported'> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }
  const cfg = await api<{ enabled: boolean; public_key: string }>('/api/push/vapid-public-key');
  if (!cfg.enabled || !cfg.public_key) {
    return 'unconfigured';
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.public_key) as BufferSource,
    });
  }
  const json = sub.toJSON();
  const endpoint = json.endpoint || '';
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';
  if (!endpoint || !p256dh || !auth) return 'unsupported';
  await api('/api/push/subscribe', {
    method: 'POST',
    json: { endpoint, p256dh, auth },
  });
  return 'subscribed';
}

export async function unsubscribeWebPush(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await api('/api/push/subscribe', {
    method: 'DELETE',
    json: { endpoint },
  }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
