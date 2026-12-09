// The browser calls only our FastAPI backend. Firebase credentials stay there.
const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';
const sessionKey = 'experiment-session';

type Session = { id_token: string; refresh_token: string; expires_at: number };
type TokenResponse = { id_token: string; refresh_token: string; expires_in: number };

function session(): Session | null {
  try {
    const value = sessionStorage.getItem(sessionKey);
    return value ? JSON.parse(value) as Session : null;
  } catch { return null; }
}

function saveSession(tokens: TokenResponse) {
  sessionStorage.setItem(sessionKey, JSON.stringify({
    id_token: tokens.id_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + tokens.expires_in * 1000,
  } satisfies Session));
}

export function hasSession() { return !!session()?.refresh_token; }
export function clearSession() { sessionStorage.removeItem(sessionKey); }
function expireSession() { clearSession(); window.dispatchEvent(new Event('experiment-session-expired')); }

async function errorMessage(response: Response) {
  try { const body = await response.json(); return body.detail || `요청에 실패했습니다 (${response.status}).`; }
  catch { return `요청에 실패했습니다 (${response.status}).`; }
}

export async function login(username: string, password: string) {
  let response: Response;
  try {
    response = await fetch(`${apiBase}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  } catch { throw new Error('백엔드에 연결할 수 없습니다. 잠시 후 다시 시도하세요.'); }
  if (!response.ok) throw new Error(await errorMessage(response));
  saveSession(await response.json() as TokenResponse);
}

let refreshInFlight: Promise<string> | null = null;
async function refreshToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const current = session();
      if (!current) throw new Error('로그인이 필요합니다.');
      const response = await fetch(`${apiBase}/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) expireSession();
        throw new Error(await errorMessage(response));
      }
      const tokens = await response.json() as TokenResponse;
      saveSession(tokens);
      return tokens.id_token;
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

async function token() {
  const current = session();
  if (!current) throw new Error('로그인이 필요합니다.');
  return current.expires_at > Date.now() + 60_000 ? current.id_token : refreshToken();
}

async function authenticatedFetch(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${await token()}`);
  let response = await fetch(`${apiBase}${path}`, { ...options, headers });
  if (response.status === 401 && hasSession()) {
    headers.set('Authorization', `Bearer ${await refreshToken()}`);
    response = await fetch(`${apiBase}${path}`, { ...options, headers });
  }
  if (response.status === 401) expireSession();
  return response;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await authenticatedFetch(path, options);
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.json();
}

export function post<T = any>(path: string, data: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: JSON.stringify(data) });
}

export async function imageBlob(assetId: string): Promise<Blob> {
  const response = await authenticatedFetch(`/assets/${encodeURIComponent(assetId)}`);
  if (!response.ok) throw new Error('이미지를 불러올 수 없습니다.');
  return response.blob();
}

export async function downloadModeling(subgroupIds: string[], problemNumbers: number[]): Promise<Blob> {
  const response = await authenticatedFetch('/modeling/export', {
    method: 'POST', body: JSON.stringify({ subgroup_ids: subgroupIds, problem_numbers: problemNumbers }),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.blob();
}

export async function downloadMccbaExample(): Promise<Blob> {
  const response = await authenticatedFetch('/mccba/schema-example');
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.blob();
}

export async function mccbaAudioBlob(sessionId: string): Promise<Blob> {
  const response = await authenticatedFetch(`/mccba/sessions/${encodeURIComponent(sessionId)}/audio`);
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.blob();
}

export async function mccbaImageBlob(problemId: string): Promise<Blob> {
  const response = await authenticatedFetch(`/mccba/problems/${encodeURIComponent(problemId)}/image`);
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.blob();
}
