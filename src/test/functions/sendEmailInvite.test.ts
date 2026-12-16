import { describe, expect, it } from 'vitest';
import {
  buildInviteEmail,
  daysLeft,
  escapeHtml,
  inviteTokenFromUrl,
  isUuid,
} from '../../../supabase/functions/send-email/invite';

const now = new Date('2026-12-16T10:00:00Z');
const base = {
  fromEmail: 'noreply@example.com',
  to: 'friend@example.com',
  inviterName: 'Olivia',
  groupName: 'Goa trip',
  token: 'AbCdEfGh1234_-xyz',
  expiresAt: '2026-12-23T10:00:00Z',
  now,
};

describe('inviteTokenFromUrl', () => {
  it('takes the token from an approved invite link', () => {
    expect(inviteTokenFromUrl('https://www.motamaati.in/invite/AbCdEfGh1234_-xyz')).toBe('AbCdEfGh1234_-xyz');
    expect(inviteTokenFromUrl('https://motamaati.in/invite/AbCdEfGh1234?x=1')).toBe('AbCdEfGh1234');
  });

  it('refuses other sites, other paths and odd tokens', () => {
    expect(inviteTokenFromUrl('https://evil.example/invite/AbCdEfGh1234')).toBeNull();
    expect(inviteTokenFromUrl('https://www.motamaati.in.evil.example/invite/AbCdEfGh1234')).toBeNull();
    expect(inviteTokenFromUrl('https://www.motamaati.in/login')).toBeNull();
    expect(inviteTokenFromUrl('https://www.motamaati.in/invite/<b>hi</b>')).toBeNull();
    expect(inviteTokenFromUrl('https://www.motamaati.in/invite/short')).toBeNull();
    expect(inviteTokenFromUrl(42)).toBeNull();
  });
});

describe('isUuid', () => {
  it('accepts a uuid and nothing else', () => {
    expect(isUuid('0b7a6c1e-3f4d-4a2b-9c8d-1e2f3a4b5c6d')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe('daysLeft', () => {
  it('rounds up and never says zero', () => {
    expect(daysLeft('2026-12-23T10:00:00Z', now)).toBe(7);
    expect(daysLeft('2026-12-16T11:00:00Z', now)).toBe(1);
    expect(daysLeft(null, now)).toBeNull();
  });
});

describe('buildInviteEmail', () => {
  it('builds the mail only from the facts it is given', () => {
    const mail = buildInviteEmail(base) as any;
    expect(mail.to).toEqual([{ email: 'friend@example.com' }]);
    expect(mail.subject).toBe('Olivia invited you to join "Goa trip" on SplitFool');
    expect(mail.htmlContent).toContain('href="https://www.motamaati.in/invite/AbCdEfGh1234_-xyz"');
    expect(mail.htmlContent).toContain('Invite expires in 7 days.');
    expect(mail.textContent).toContain('https://www.motamaati.in/invite/AbCdEfGh1234_-xyz');
  });

  it('escapes names in the html and strips control characters from the subject', () => {
    const mail = buildInviteEmail({
      ...base,
      inviterName: '<a href="https://phish.example">Bank</a>\r\nBcc: x@y.z',
      groupName: `Trip${String.fromCodePoint(0x202e)}`,
    }) as any;
    expect(mail.htmlContent).not.toContain('<a href="https://phish.example">');
    expect(mail.htmlContent).toContain('&lt;a href=&quot;');
    expect(mail.subject).not.toContain(String.fromCodePoint(0x202e));
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('caps long names', () => {
    const mail = buildInviteEmail({ ...base, groupName: 'x'.repeat(500) }) as any;
    expect(mail.subject.length).toBeLessThan(200);
  });

  it('falls back when names are missing', () => {
    const mail = buildInviteEmail({ ...base, inviterName: '', groupName: '' }) as any;
    expect(mail.subject).toBe('A friend invited you to join "a group" on SplitFool');
  });
});

describe('escapeHtml', () => {
  it('escapes the five html characters', () => {
    expect(escapeHtml(`<&>"'`)).toBe('&lt;&amp;&gt;&quot;&#39;');
  });
});
