import React, { useState } from 'react';
import BaseModal from '../BaseModal';

export interface SeatPickerModalProps {
  open: boolean;
  groupName: string;
  seats: { id: string; name: string }[];
  /** seatId is undefined when the joiner says they are new to the group. */
  onChoose: (seatId?: string) => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Shown when someone opens a group's shared link and the group has name-only members.
 * Picking a name sends a request to the group owner, who approves before the joiner
 * takes over that member's expenses. "I'm new here" joins as a new member right away.
 */
const SeatPickerModal: React.FC<SeatPickerModalProps> = ({ open, groupName, seats, onChoose, onCancel }) => {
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

  return (
    <BaseModal
      open={open}
      onClose={busy ? () => undefined : onCancel}
      title={`Joining ${groupName}`}
      size="sm"
      closeOnBackdrop={!busy}
      description={
        <span className="text-muted-foreground text-sm">
          Were you already added to this group by name? Pick yourself so your share of past expenses stays with you.
        </span>
      }
    >
      <div className="flex flex-col gap-2 py-2">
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
          I'm new here
        </button>
        <p className="text-xs text-muted-foreground pt-1">
          If you pick a name, the group owner approves it before you join.
        </p>
      </div>
    </BaseModal>
  );
};

export default SeatPickerModal;
