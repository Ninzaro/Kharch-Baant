/**
 * Pure helpers for the group invite email. No Deno or network imports, so the
 * app's unit tests can load this file too.
 *
 * The email's wording comes only from the database (group name, inviter name,
 * invite link and expiry). Nothing the caller types reaches the email except
 * which invite to send.
 */

export const INVITE_ORIGIN = 'https://www.motamaati.in';
const APPROVED_INVITE_URL_PREFIXES = [
  'https://www.motamaati.in/invite/',
  'https://motamaati.in/invite/',
];

const TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;

/** Invite token from an approved invite link, or null. */
export function inviteTokenFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const raw = url.trim();
  const prefix = APPROVED_INVITE_URL_PREFIXES.find((p) => raw.startsWith(p));
  if (!prefix) return null;
  const token = raw.slice(prefix.length).split(/[/?#]/)[0];
  return TOKEN_RE.test(token) ? token : null;
}

export function isInviteToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function escapeHtml(value: unknown): string {
  return asText(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Strings and numbers as text; anything else (objects, null) as ''. */
function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

// Control characters, zero-width marks and bidirectional overrides, written as
// escapes so the source file itself holds none of them.
const UNSAFE_CHARS = new RegExp(
  '[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069]',
  'g',
);

/** Strip characters that could break a mail header or hide text. */
function plain(value: unknown, max: number): string {
  return asText(value)
    .replace(UNSAFE_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Whole days left until the invite expires, at least 1. */
export function daysLeft(expiresAt: string | null | undefined, now: Date): number | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(1, Math.ceil(ms / 86_400_000));
}

export interface InviteEmailFacts {
  fromEmail: string;
  to: string;
  inviterName: string;
  groupName: string;
  token: string;
  expiresAt: string | null;
  now: Date;
}

export function buildInviteEmail(f: InviteEmailFacts): Record<string, unknown> {
  const inviter = plain(f.inviterName, 80) || 'A friend';
  const group = plain(f.groupName, 80) || 'a group';
  const link = `${INVITE_ORIGIN}/invite/${encodeURIComponent(f.token)}`;
  const days = daysLeft(f.expiresAt, f.now);
  let expiryHtml = '';
  let expiryText = '';
  if (days) {
    const unit = days === 1 ? 'day' : 'days';
    expiryHtml = `<p style="color:#666;font-size:14px">Invite expires in ${days} ${unit}.</p>`;
    expiryText = ` The invite expires in ${days} ${unit}.`;
  }
  return {
    sender: { email: f.fromEmail, name: 'SplitFool' },
    to: [{ email: f.to }],
    subject: `${inviter} invited you to join "${group}" on SplitFool`,
    htmlContent:
      `<p><strong>${escapeHtml(inviter)}</strong> invited you to <strong>"${escapeHtml(group)}"</strong>.</p>` +
      `<p><a href="${escapeHtml(link)}">Join group</a></p>${expiryHtml}`,
    textContent: `${inviter} invited you to "${group}". Join: ${link}.${expiryText}`,
  };
}
