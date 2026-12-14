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
  dismissJoinRequest,
  getMyJoinRequests,
  listGroupSeatClaims,
  resetGroupLinks,
  setGroupJoinApproval,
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
    expect(mocks.rpc).toHaveBeenCalledWith('join_group', { p_token: 'tok', p_name_id: 'p-asha' });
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

    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'join_group', { p_token: 'tok' });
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
        wasRemoved: false,
        createdAt: '2026-12-11T10:00:00Z',
      },
    ]);
  });

  it('maps a plain join request from someone removed earlier', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: 'c2',
          seat_person_id: null,
          seat_name: null,
          claimant_person_id: 'p-mia',
          claimant_name: 'Mia',
          was_removed: true,
          created_at: '2026-12-14T10:00:00Z',
        },
      ],
      error: null,
    });

    const [claim] = await listGroupSeatClaims('g1');

    expect(claim.seatPersonId).toBeUndefined();
    expect(claim.seatName).toBeUndefined();
    expect(claim.wasRemoved).toBe(true);
  });

  it('reports why a join waits for the owner', async () => {
    mocks.rpc.mockResolvedValue({
      data: { success: true, pending: true, reason: 'removed', group_id: 'g1', group_name: 'Goa' },
      error: null,
    });

    const res = await acceptInvite({ inviteToken: 'tok', personId: 'me' });

    expect(res.pending).toBe(true);
    expect(res.pendingReason).toBe('removed');
  });

  it('reads and clears the joiner\'s own requests', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id: 'r1', group_id: 'g1', group_name: 'Goa', status: 'declined' }],
      error: null,
    });
    await expect(getMyJoinRequests()).resolves.toEqual([
      { id: 'r1', groupId: 'g1', groupName: 'Goa', status: 'declined' },
    ]);
    expect(mocks.rpc).toHaveBeenCalledWith('my_join_requests');

    mocks.rpc.mockResolvedValueOnce({ data: { success: true }, error: null });
    await dismissJoinRequest('r1');
    expect(mocks.rpc).toHaveBeenCalledWith('dismiss_join_request', { p_request_id: 'r1' });
  });

  it('lets the owner reset links and switch approval', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { success: true }, error: null });
    await expect(resetGroupLinks('g1')).resolves.toEqual({ success: true });
    expect(mocks.rpc).toHaveBeenCalledWith('reset_group_links', { p_group_id: 'g1' });

    mocks.rpc.mockResolvedValueOnce({ data: { success: false, error: 'Only the group owner can change this' }, error: null });
    await expect(setGroupJoinApproval('g1', true)).resolves.toEqual({
      success: false,
      error: 'Only the group owner can change this',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('set_group_join_approval', { p_group_id: 'g1', p_required: true });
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
