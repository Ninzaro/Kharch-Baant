import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MemberInviteModal from '../../../components/MemberInviteModal';
import { addPerson, addPersonToGroup, emailNameLink, findPersonByEmail } from '../../../services/apiService';

vi.mock('../../../services/apiService', () => ({
  addPerson: vi.fn(),
  addPersonToGroup: vi.fn(),
  emailNameLink: vi.fn(),
  findPersonByEmail: vi.fn(),
  inviteClaimedMember: vi.fn(),
}));

const rahul = { id: 'rahul', name: 'Rahul', avatarUrl: '', isClaimed: false as const };

const fillStranger = () => {
  fireEvent.change(screen.getByPlaceholderText('rahul@example.com'), { target: { value: 'rahul@example.com' } });
  fireEvent.change(screen.getByPlaceholderText('e.g. Priya'), { target: { value: 'Rahul' } });
};

describe('MemberInviteModal with an email you do not know', () => {
  beforeEach(() => {
    vi.mocked(findPersonByEmail).mockReset().mockResolvedValue(null);
    vi.mocked(addPersonToGroup).mockReset().mockResolvedValue(rahul);
    vi.mocked(addPerson).mockReset().mockResolvedValue(rahul);
    vi.mocked(emailNameLink).mockReset().mockResolvedValue(undefined);
  });

  it('adds the typed name without the email and emails a link for that name', async () => {
    const onAdded = vi.fn();
    render(
      <MemberInviteModal open groupId="g1" currentUserId="me" existingPeople={[]} onClose={() => undefined} onAdded={onAdded} />,
    );
    fillStranger();
    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(rahul));
    expect(addPersonToGroup).toHaveBeenCalledWith('g1', { name: 'Rahul', email: undefined });
    expect(emailNameLink).toHaveBeenCalledWith('g1', 'me', 'rahul', 'rahul@example.com');
  });

  it('in a group not saved yet, hands the email back to send once it is saved', async () => {
    const onAdded = vi.fn();
    render(
      <MemberInviteModal open currentUserId="me" existingPeople={[]} onClose={() => undefined} onAdded={onAdded} />,
    );
    fillStranger();
    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(rahul, 'rahul@example.com'));
    expect(addPerson).toHaveBeenCalledWith({ name: 'Rahul', avatarUrl: '', source: 'manual' });
    expect(emailNameLink).not.toHaveBeenCalled();
  });
});
