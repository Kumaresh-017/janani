/** Keep coordinates (and any other query value) out of logs, on the server and in the app. */

// Query keys whose values are safe to log. Everything else (lat/lng today, anything added later) is hidden.
const SAFE_QUERY = new Set(['kind']);

/** "/onboarding/place?lat=10.03&lng=78.33" → "/onboarding/place?lat=…&lng=…": keep the path, hide query values. */
export function scrubUrl(url: string): string {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const parts = url.slice(q + 1).split('&').filter(Boolean).map((kv) => {
    const eq = kv.indexOf('=');
    const key = eq < 0 ? kv : kv.slice(0, eq);
    let name = key;
    try { name = decodeURIComponent(key); } catch { /* keep it raw */ }
    return eq < 0 || SAFE_QUERY.has(name) ? kv : `${key}=…`;
  });
  return `${url.slice(0, q)}?${parts.join('&')}`;
}
