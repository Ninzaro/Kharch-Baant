/**
 * Keeps secrets in page addresses out of Sentry.
 *
 * Invite links carry their token in the path (/invite/<token>), and sign-in
 * callbacks carry Clerk's one-time values in the query and hash. Sentry sends the
 * page address with errors, performance data, breadcrumbs and replays, so every
 * string it sends goes through scrubUrl first.
 */

const INVITE_TOKEN = /(\/|%2F)invite(\/|%2F)[^/?#\s"'&%]+/gi;
const SIGN_IN_MARKER = /sso-callback|native-sso|__clerk_|__session|rotating_token/i;
const QUERY_OR_HASH = /[?#][^\s"']*/g;

/** Replaces invite tokens with :token and drops the query and hash of sign-in addresses. */
export function scrubUrl(value: string): string {
  let out = value.replace(INVITE_TOKEN, (_m, a: string, b: string) => `${a}invite${b}:token`);
  if (SIGN_IN_MARKER.test(out)) {
    out = out.replace(QUERY_OR_HASH, '');
  }
  return out;
}

const MAX_DEPTH = 8;

/** Returns a copy of value with every string passed through scrubUrl. */
export function scrubDeep<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return scrubUrl(value) as unknown as T;
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    return value.map((item) => scrubDeep(item, depth + 1)) as unknown as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = scrubDeep(item, depth + 1);
  }
  return out as T;
}
