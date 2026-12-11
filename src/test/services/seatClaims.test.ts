import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
  },
  getClerkSupabaseToken: vi.fn(),
  setRealtimeAuth: vi.fn(),
  setClerkTokenGetter: vi.fn(),
}));

import {
  acceptInvite,
  approveGroupSeatClaim,
  listGroupSeatClaims,
  rejectGroupSeatClaim,
  validateInvite,
} from '../../../services/supabaseApiService';

const preview = {
  is_valid: true,
  invite: { expires_at: null, max_uses: null, current_uses: 0 },
  group: { id: 'g1', name: 'Goa', currency: 'INR', group_type: 'trip' },
  inviter: { name: 'Ninad' },
  open_seats: [
    { id: 'p-asha', name: 'Asha' },
    { id: 'p-bina', name: 'Bina' },
  ],
};

describe('owner-approved seat claims', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps open seats from the invite preview', async () => {
    mocks.rpc.mockResolvedValue({ data: preview, error: null });

    const res = await validateInvite('tok');

    expect(res.openSeats).toEqual([
      { id: 'p-asha', name: 'Asha' },
      { id: 'p-bina', name: 'Bina' },
    ]);
  });

  it('sends the picked seat and reports a pending request', async () => {
    mocks.rpc.mockResolvedValue({
      data: { success: true, pending: true, group_id: 'g1', group_name: 'Goa' },
      error: null,
    });

    const res = await acceptInvite({ inviteToken: 'tok', personId: 'me', seatId: 'p-asha' });

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('accept_group_invite', { p_token: 'tok', p_seat_id: 'p-asha' });
    expect(res.success).toBe(true);
    expect(res.pending).toBe(true);
    expect(res.group?.id).toBe('g1');
  });

  it('joins as new without a seat argument', async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        data: { success: true, group_id: 'g1', group_name: 'Goa', person_id: 'me' },
        error: null,
      })
      .mockResolvedValueOnce({ data: preview, error: null });

    const res = await acceptInvite({ inviteToken: 'tok', personId: 'me' });

    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'accept_group_invite', { p_token: 'tok' });
    expect(res.success).toBe(true);
    expect(res.pending).toBeUndefined();
  });

  it('lists requests for the owner', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: 'c1',
          seat_person_id: 'p-asha',
          seat_name: 'Asha',
          claimant_person_id: 'p-jay',
          claimant_name: 'Jay',
          claimant_email: 'jay@example.com',
          created_at: '2026-12-11T10:00:00Z',
        },
      ],
      error: null,
    });

    const claims = await listGroupSeatClaims('g1');

    expect(mocks.rpc).toHaveBeenCalledWith('list_group_seat_claims', { p_group_id: 'g1' });
    expect(claims).toEqual([
      {
        id: 'c1',
        seatPersonId: 'p-asha',
        seatName: 'Asha',
        claimantPersonId: 'p-jay',
        claimantName: 'Jay',
        claimantEmail: 'jay@example.com',
        createdAt: '2026-12-11T10:00:00Z',
      },
    ]);
  });

  it('approves and declines through the RPCs', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { success: true }, error: null });
    await expect(approveGroupSeatClaim('c1')).resolves.toEqual({ success: true });
    expect(mocks.rpc).toHaveBeenCalledWith('approve_group_seat_claim', { p_claim_id: 'c1' });

    mocks.rpc.mockResolvedValueOnce({ data: { success: true }, error: null });
    await expect(rejectGroupSeatClaim('c1')).resolves.toEqual({ success: true });
    expect(mocks.rpc).toHaveBeenCalledWith('reject_group_seat_claim', { p_claim_id: 'c1' });
  });

  it('passes on the reason an approval was refused', async () => {
    mocks.rpc.mockResolvedValue({
      data: { success: false, error: 'That member\'s spot was already taken' },
      error: null,
    });

    await expect(approveGroupSeatClaim('c1')).resolves.toEqual({
      success: false,
      error: 'That member\'s spot was already taken',
    });
  });
});
