import React, { useState } from 'react';
import BaseModal from '../BaseModal';

export interface JoinGroupModalProps {
  open: boolean;
  groupName: string;
  /** First name of the group owner. */
  ownerName?: string;
  /** Name-only members the joiner can say they are (group link only). */
  seats: { id: string; name: string }[];
  /** Set when the owner made this link for one name-only member. */
  seatName?: string;
  /** The group owner approves every new member. */
  approvalRequired?: boolean;
  /** seatId is undefined when the joiner joins as a new member or through a name link. */
  onChoose: (seatId?: string) => Promise<void> | void;
  onCancel: () => void;
}

/**
 * The join screen. Every invite link opens this first, and nothing joins until
 * the joiner picks an option here. A saved link only reopens this screen.
 */
const JoinGroupModal: React.FC<JoinGroupModalProps> = ({
  open,
  groupName,
  ownerName,
  seats,
  seatName,
  approvalRequired,
  onChoose,
  onCancel,
}) => {
  const [busy, setBusy] = useState(false);

  const choose = async (seatId?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await onChoose(seatId);
    } finally {
      setBusy(false);
    }
  };

  const owner = ownerName ? ` Owner: ${ownerName}.` : '';
  const description = seatName
    ? `You're invited to take ${seatName}'s place in this group, with their expenses.${owner}`
    : seats.length > 0
      ? `Were you already added to this group by name? Pick yourself so your share of past expenses stays with you.${owner}`
      : `You're invited to join this group.${owner}`;

  return (
    <BaseModal
      open={open}
      onClose={busy ? () => undefined : onCancel}
      title={`Join ${groupName}?`}
      size="sm"
      closeOnBackdrop={!busy}
      description={<span className="text-muted-foreground text-sm">{description}</span>}
    >
      <div className="flex flex-col gap-2 py-2">
        {seatName ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => choose(undefined)}
            className="w-full px-4 py-3 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Join as {seatName}
          </button>
        ) : (
          <>
            {seats.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={busy}
                onClick={() => choose(s.id)}
                className="w-full text-left px-4 py-3 rounded-md border border-border bg-card text-foreground hover:bg-secondary disabled:opacity-50"
              >
                I'm {s.name}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => choose(undefined)}
              className="w-full px-4 py-3 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {seats.length > 0 ? "I'm new here" : 'Join group'}
            </button>
          </>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="w-full px-4 py-2 rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
        >
          Not now
        </button>
        {!seatName && seats.length > 0 && (
          <p className="text-xs text-muted-foreground pt-1">
            If you pick a name, the group owner approves it before you join.
          </p>
        )}
        {approvalRequired && (
          <p className="text-xs text-muted-foreground pt-1">
            The group owner approves new members before they join.
          </p>
        )}
      </div>
    </BaseModal>
  );
};

export default JoinGroupModal;
