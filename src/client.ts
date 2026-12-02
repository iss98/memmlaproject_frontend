import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const firebaseApp = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'configure-me',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'configure-me.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'configure-me',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || 'configure-me',
});
export const auth = getAuth(firebaseApp);
const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiBase}${path}`, { ...options, headers });
  if (!response.ok) {
    let message = `요청에 실패했습니다 (${response.status}).`;
    try { const data = await response.json(); message = data.detail || message; } catch { /* retain status */ }
    throw new Error(message);
  }
  return response.json();
}

export function post<T = any>(path: string, data: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: JSON.stringify(data) });
}

export function userEmail(username: string) {
  return `${username.trim().toLowerCase()}@experiment.example.com`;
}

export async function imageBlob(assetId: string): Promise<Blob> {
  const token = await auth.currentUser?.getIdToken();
  const response = await fetch(`${apiBase}/assets/${encodeURIComponent(assetId)}`, {
    headers: { Authorization: `Bearer ${token || ''}` },
  });
  if (!response.ok) throw new Error('이미지를 불러올 수 없습니다.');
  return response.blob();
}
