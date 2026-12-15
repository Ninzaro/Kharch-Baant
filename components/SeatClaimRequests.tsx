import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import * as api from '../services/apiService';
import { qk, useSeatClaimsQuery } from '../services/queries';

interface SeatClaimRequestsProps {
  groupId: string;
  /** Only the group owner sees and answers requests. */
  isOwner: boolean;
  currentUserId: string;
}

/**
 * Group owner's list of join requests: "that's me" picks of a name-only member,
 * plain requests when the group approves new members, and people removed earlier.
 */
const SeatClaimRequests: React.FC<SeatClaimRequestsProps> = ({ groupId, isOwner, currentUserId }) => {
  const qc = useQueryClient();
  const { data: claims = [] } = useSeatClaimsQuery(groupId, isOwner);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!isOwner || claims.length === 0) return null;

  const answer = async (claimId: string, approve: boolean) => {
    setBusyId(claimId);
    try {
      const res = approve
        ? await api.approveGroupSeatClaim(claimId)
        : await api.rejectGroupSeatClaim(claimId);
      if (!res.success) {
        toast.error(res.error || 'Could not update the request');
      } else {
        toast.success(approve ? 'Approved' : 'Request declined');
      }
    } finally {
      setBusyId(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.seatClaims(groupId) }),
        qc.invalidateQueries({ queryKey: qk.groups(currentUserId) }),
        qc.invalidateQueries({ queryKey: qk.people(currentUserId) }),
        qc.invalidateQueries({ queryKey: qk.transactions(currentUserId) }),
      ]);
    }
  };

  return (
    <section aria-label="Join requests" className="mb-4 rounded-lg border border-border bg-card p-3">
      <h3 className="text-sm font-semibold text-foreground mb-2">Join requests</h3>
      <ul className="flex flex-col gap-2">
        {claims.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-foreground">
              {c.claimantName}
              {c.claimantEmail ? <span className="text-muted-foreground"> ({c.claimantEmail})</span> : null}
              {c.seatName
                ? <>{' '}says they are <strong>{c.seatName}</strong></>
                : c.wasRemoved
                  ? ' was removed earlier and asks to rejoin'
                  : ' asks to join'}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                disabled={busyId === c.id}
                onClick={() => answer(c.id, false)}
                className="px-3 py-1.5 text-sm rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={busyId === c.id}
                onClick={() => answer(c.id, true)}
                className="px-3 py-1.5 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                Approve
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default SeatClaimRequests;
