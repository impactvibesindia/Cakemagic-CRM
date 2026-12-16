let onUnauthorized = () => {};

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

// Every request goes through here: JSON in, JSON out, and a readable error message on failure.
export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = { 'X-Requested-With': 'CakeMagic' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      signal,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Cannot reach the Cake Magic server. Check that it is running.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    const error = new Error(data?.error || `Something went wrong (${res.status}).`);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

api.get = (path, options) => api(path, { ...options, method: 'GET' });
api.post = (path, body) => api(path, { method: 'POST', body: body ?? {} });
api.put = (path, body) => api(path, { method: 'PUT', body });
api.patch = (path, body) => api(path, { method: 'PATCH', body });
api.del = (path, body) => api(path, { method: 'DELETE', body: body ?? {} });

export function query(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
