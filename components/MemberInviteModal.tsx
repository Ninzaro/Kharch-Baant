import React, { useState, useRef, useEffect, useCallback } from 'react';
import BaseModal from './BaseModal';
import { Person } from '../types';
import { addPersonToGroup, addPerson, findPersonByEmail, inviteClaimedMember, emailNameLink } from '../services/apiService';
import toast from 'react-hot-toast';

export interface MemberInviteModalProps {
  open: boolean;
  groupId?: string;
  currentUserId?: string;
  existingPeople: Person[];
  onClose(): void;
  /** linkEmail: in a group not yet saved, email a name link for this person once it is. */
  onAdded(person: Person, linkEmail?: string): void;
  onQueueInvite?(invite: { name: string; email: string }): void;
}

const MemberInviteModal: React.FC<MemberInviteModalProps> = ({ open, groupId, currentUserId, existingPeople, onClose, onAdded, onQueueInvite }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [matchedPerson, setMatchedPerson] = useState<Person | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setEmail('');
      setMatchedPerson(null);
      setError(null);
    }
  }, [open]);

  const handleEmailChange = useCallback((value: string) => {
    setEmail(value);
    setMatchedPerson(null);
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    if (!value || !value.includes('@')) return;

    lookupTimer.current = setTimeout(async () => {
      setLookingUp(true);
      try {
        const found = await findPersonByEmail(value.trim().toLowerCase());
        setMatchedPerson(found);
      } catch {
        // Lookup failure is non-critical; continue as new person
      } finally {
        setLookingUp(false);
      }
    }, 300);
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();

    if (!matchedPerson && !name.trim()) {
      setError('Name is required');
      return;
    }

    const alreadyInGroup = matchedPerson && existingPeople.some(p => p.id === matchedPerson.id);
    if (alreadyInGroup) {
      setError('This person is already in the group.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      let person: Person;
      if (matchedPerson?.isClaimed) {
        if (!groupId) {
          if (!email.trim()) {
            setError('An email is required to invite a registered user.');
            return;
          }
          if (!onQueueInvite) {
            setError('Save the group first, then send the invite.');
            return;
          }
          onQueueInvite({ name: matchedPerson.name, email: email.trim().toLowerCase() });
          toast.success(`${matchedPerson.name} will be invited when you save the group.`);
          onClose();
          return;
        }
        if (!currentUserId) {
          setError('Sign in again before inviting this person.');
          return;
        }
        if (!email.trim()) {
          setError('An email is required to invite a registered user.');
          return;
        }
        await inviteClaimedMember(groupId, currentUserId, email.trim());
        toast.success(`${matchedPerson.name} must accept the email invite before joining.`);
        onClose();
        return;
      }
      const typedEmail = email.trim().toLowerCase();
      // Someone you don't already know: add them under the typed name and email
      // them a link for that name. Their email isn't looked up or stored on them.
      const linkEmail = !matchedPerson && typedEmail ? typedEmail : undefined;
      if (groupId) {
        person = await addPersonToGroup(groupId, {
          name: matchedPerson ? matchedPerson.name : name.trim(),
          email: matchedPerson ? typedEmail || undefined : undefined,
        });
        if (linkEmail && currentUserId) {
          try {
            await emailNameLink(groupId, currentUserId, person.id, linkEmail);
            toast.success(`Added ${person.name}. We emailed them a link to join.`);
          } catch (linkError) {
            const reason = linkError instanceof Error ? linkError.message : '';
            toast.error(`Added ${person.name}, but the email didn't go out. ${reason}`.trim());
          }
        }
        onAdded(person);
      } else {
        person = matchedPerson ?? await addPerson({
          name: name.trim(),
          avatarUrl: '', // initials until they upload a photo in Settings
          source: 'manual',
        });
        onAdded(person, linkEmail);
      }
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to add member');
    } finally {
      setSubmitting(false);
    }
  };

  const footer = (
    <>
      <button
        type="button"
        onClick={onClose}
        className="px-4 py-2 rounded-md bg-foreground/10 text-foreground hover:bg-foreground/20 disabled:opacity-50"
        disabled={submitting}
      >
        Cancel
      </button>
      <button
        type="submit"
        form="member-invite-form"
        className="px-4 py-2 rounded-md bg-gradient-to-br from-primary to-accent text-foreground hover:from-primary/90 hover:to-accent/90 disabled:opacity-50 flex items-center gap-2"
        disabled={submitting || (!matchedPerson && !name.trim())}
      >
        {submitting && <span className="animate-spin h-4 w-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full" />}
        {matchedPerson?.isClaimed ? 'Send invite' : 'Add Member'}
      </button>
    </>
  );

  return (
    <BaseModal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="Add Member"
      size="sm"
      initialFocusRef={inputRef}
      description={<span className="text-sm text-muted-foreground">Add a person to this group.</span>}
      footer={footer}
    >
      <form id="member-invite-form" onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
        {/* Email first — drives the lookup */}
        <div>
          <label className="block text-sm font-medium text-muted-foreground mb-1">Email (optional)</label>
          <input
            type="email"
            value={email}
            onChange={e => handleEmailChange(e.target.value)}
            placeholder="rahul@example.com"
            className="w-full bg-overlay/30 border border-border rounded-md px-3 py-2 text-foreground placeholder:text-muted-foreground focus:ring-ring focus:border-ring"
          />
          {lookingUp && (
            <p className="mt-1 text-xs text-muted-foreground">Checking...</p>
          )}
          {matchedPerson?.isClaimed && (
            <div className="mt-2 flex items-center gap-2 bg-muted border border-border rounded-md px-3 py-2">
              <span className="text-foreground text-xs font-medium">Already on SplitFool</span>
              <span className="text-muted-foreground text-xs">{matchedPerson.name} joins only after accepting an email invite.</span>
            </div>
          )}
          {matchedPerson && !matchedPerson.isClaimed && (
            <div className="mt-2 flex items-center gap-2 bg-muted border border-border rounded-md px-3 py-2">
              <span className="text-foreground text-xs font-medium">Already a contact</span>
              <span className="text-muted-foreground text-xs">{matchedPerson.name} will be added to this group.</span>
            </div>
          )}
          {!matchedPerson && email && !lookingUp && email.includes('@') && (
            <p className="mt-1 text-xs text-muted-foreground">We'll add them under the name below and email them a link to join.</p>
          )}
        </div>

        {/* Name field: hidden when a matched person exists */}
        {!matchedPerson && (
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-1">Name</label>
            <input
              ref={inputRef}
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Priya"
              className="w-full bg-overlay/30 border border-border rounded-md px-3 py-2 text-foreground placeholder:text-muted-foreground focus:ring-ring focus:border-ring"
              required={!matchedPerson}
            />
          </div>
        )}

        {error && (
          <div className="text-sm text-destructive bg-destructive/15 border border-destructive/40 rounded-md px-3 py-2">
            {error}
          </div>
        )}
      </form>
    </BaseModal>
  );
};

export default MemberInviteModal;
