// Small helper for Meta's Graph API, used with the Page access token saved in Settings.
export async function graph(settings, path, params = {}) {
  if (!settings.metaPageToken) throw new Error('No Page access token saved yet.');
  const url = new URL(`https://graph.facebook.com/${settings.graphVersion || 'v23.0'}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', settings.metaPageToken);
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `Meta answered ${res.status}.`);
  return data;
}
