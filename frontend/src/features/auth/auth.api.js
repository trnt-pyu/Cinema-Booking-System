const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export async function request(path, { method = 'GET', body, token, raw = false, sessionUserId } = {}) {
  const response = await fetch(`${baseURL}${path}`, {
    method,
    credentials: 'include',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(sessionUserId ? { 'X-Session-User': sessionUserId } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error?.message || `HTTP ${response.status}`);
    error.code = result.error?.code;
    error.details = result.error?.details;
    error.status = response.status;
    throw error;
  }
  return raw ? result : result.data;
}
export const authRequest = (path, body, sessionUserId) => request(path, { method: 'POST', body, sessionUserId });
