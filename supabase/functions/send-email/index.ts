/**
 * Supabase Edge Function: Send Email
 *
 * Brevo API key lives only in function secrets (BREVO_API_KEY).
 * Never expose that key to the browser or mobile app.
 *
 * The caller only says WHICH invite to send. The recipient, group name,
 * inviter name, link and expiry are all read from the database, and the
 * caller must be the person who created the invite. This stops the function
 * being used to send our branded mail with someone else's words.
 *
 * Request bodies:
 *   { type: 'group_invite', data: { emailInviteId } }               (current app)
 *   { type: 'group_invite', data: { inviteUrl, inviteeEmail, ... } } (older app
 *     builds; only the token in the link and the email are used to find the row)
 *
 * Deploy:
 *   supabase secrets set BREVO_API_KEY=xkeysib-... BREVO_SENDER_EMAIL=noreply@...
 *   supabase functions deploy send-email
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  corsHeadersFor,
  isValidEmail,
  jsonResponse,
  rateLimit,
  requireAuthSub,
} from '../_shared/auth.ts';
import { buildInviteEmail, inviteTokenFromUrl, isUuid } from './invite.ts';

interface EmailRequest {
  type: 'group_invite';
  data: Record<string, unknown>;
}

// One address gets at most this many invite emails a day, from anyone.
const PER_RECIPIENT_PER_DAY = 3;
// One sender sends at most this many invite emails a day.
const PER_SENDER_PER_DAY = 50;
const DAY_MS = 86_400_000;

/** The rate-limit table keeps a hash of the address, not the address. */
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

serve(async (req) => {
  const cors = corsHeadersFor(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, cors);
  }

  const sub = await requireAuthSub(req);
  if (!sub) {
    return jsonResponse({ error: 'Unauthorized' }, 401, cors);
  }

  if (!(await rateLimit('email', sub, 20, 60_000))) {
    return jsonResponse({ error: 'Rate limit exceeded' }, 429, cors);
  }

  try {
    const { type, data }: EmailRequest = await req.json();

    const brevoApiKey = Deno.env.get('BREVO_API_KEY') || '';
    const fromEmail = Deno.env.get('BREVO_SENDER_EMAIL') || '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    if (!brevoApiKey.startsWith('xkeysib-') || !isValidEmail(fromEmail) || !supabaseUrl || !serviceKey) {
      return jsonResponse({ error: 'Email is not configured on server' }, 503, cors);
    }

    if (type !== 'group_invite') {
      return jsonResponse({ error: 'Unsupported email type' }, 400, cors);
    }
    if (!data || typeof data !== 'object') {
      return jsonResponse({ error: 'Invalid payload' }, 400, cors);
    }

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── Find the email invite row ──────────────────────────────────────────
    const inviteCols = 'id, group_id, group_invite_id, email, invited_by, status';
    let emailInvite: Record<string, any> | null = null;

    if (isUuid(data.emailInviteId)) {
      const { data: row } = await db
        .from('email_invites')
        .select(inviteCols)
        .eq('id', data.emailInviteId)
        .maybeSingle();
      emailInvite = row;
    } else {
      // Older app builds: find the row from the link's token and the address.
      const token = inviteTokenFromUrl(data.inviteUrl);
      const email = String(data.inviteeEmail || '').trim().toLowerCase();
      if (token && isValidEmail(email)) {
        const { data: gi } = await db
          .from('group_invites')
          .select('id')
          .eq('invite_token', token)
          .maybeSingle();
        if (gi?.id) {
          const { data: rows } = await db
            .from('email_invites')
            .select(inviteCols)
            .eq('group_invite_id', gi.id)
            .eq('email', email)
            .order('created_at', { ascending: false })
            .limit(1);
          emailInvite = rows?.[0] ?? null;
        }
      }
    }

    // Same answer for "no such invite" and "not yours", so ids can't be probed.
    const notFound = () => jsonResponse({ error: 'Invite not found' }, 404, cors);
    if (!emailInvite || emailInvite.status !== 'pending' || !emailInvite.group_invite_id) {
      return notFound();
    }

    const [{ data: groupInvite }, { data: group }, { data: inviter }] = await Promise.all([
      db
        .from('group_invites')
        .select('group_id, invite_token, expires_at, is_active')
        .eq('id', emailInvite.group_invite_id)
        .maybeSingle(),
      db.from('groups').select('name').eq('id', emailInvite.group_id).maybeSingle(),
      db.from('people').select('name, clerk_user_id').eq('id', emailInvite.invited_by).maybeSingle(),
    ]);

    // Only the person who created the invite may send it.
    if (!inviter || inviter.clerk_user_id !== sub) return notFound();
    if (!groupInvite || !groupInvite.is_active || groupInvite.group_id !== emailInvite.group_id) {
      return notFound();
    }
    if (groupInvite.expires_at && new Date(groupInvite.expires_at).getTime() <= Date.now()) {
      return jsonResponse({ error: 'Invite has expired' }, 410, cors);
    }

    const to = String(emailInvite.email || '').trim().toLowerCase();
    if (!isValidEmail(to)) return notFound();

    // ── Daily limits ───────────────────────────────────────────────────────
    if (!(await rateLimit('email_day', sub, PER_SENDER_PER_DAY, DAY_MS))) {
      return jsonResponse({ error: 'Daily email limit reached' }, 429, cors);
    }
    if (!(await rateLimit('email_to', await sha256Hex(to), PER_RECIPIENT_PER_DAY, DAY_MS))) {
      return jsonResponse({ error: 'This address has had enough invites today' }, 429, cors);
    }

    const emailPayload = buildInviteEmail({
      fromEmail,
      to,
      inviterName: inviter.name,
      groupName: group?.name,
      token: groupInvite.invite_token,
      expiresAt: groupInvite.expires_at,
      now: new Date(),
    });

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(emailPayload),
    });

    if (!response.ok) {
      let detail = 'Failed to send email';
      try {
        const body = await response.json();
        if (typeof body?.message === 'string' && body.message.trim()) {
          detail = body.message.trim().slice(0, 180);
        }
      } catch {
        // Brevo did not return JSON.
      }
      console.error('Brevo API error status:', response.status);
      return jsonResponse({ error: detail }, 502, cors);
    }

    const result = await response.json().catch(() => ({}));
    return jsonResponse({ success: true, messageId: result.messageId }, 200, cors);
  } catch (error) {
    console.error('Email function error:', error);
    return jsonResponse({ error: 'Internal server error' }, 500, cors);
  }
});
