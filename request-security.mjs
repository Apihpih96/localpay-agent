const localAuthorities = (port) => new Set([
  new URL(`http://127.0.0.1:${port}`).host.toLowerCase(),
  new URL(`http://localhost:${port}`).host.toLowerCase(),
]);

export function isAllowedLocalRequest(req, port) {
  const host = String(req?.headers?.host || '').toLowerCase();
  const allowed = localAuthorities(port);
  if (!allowed.has(host)) return false;

  const origin = req?.headers?.origin;
  if (origin === undefined) return true; // non-browser local clients may omit Origin
  if (typeof origin !== 'string' || origin === 'null') return false;

  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:'
      && parsed.origin === origin
      && parsed.host.toLowerCase() === host
      && parsed.pathname === '/'
      && parsed.search === ''
      && parsed.hash === ''
      && !parsed.username
      && !parsed.password;
  } catch {
    return false;
  }
}
