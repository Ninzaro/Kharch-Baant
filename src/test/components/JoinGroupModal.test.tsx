import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import JoinGroupModal from '../../../components/invite/JoinGroupModal';

const seats = [
  { id: 'p-asha', name: 'Asha' },
  { id: 'p-bina', name: 'Bina' },
];

describe('JoinGroupModal', () => {
  it('sends the picked name-only member', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<JoinGroupModal open groupName="Goa" seats={seats} onChoose={onChoose} onCancel={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: "I'm Bina" }));

    await waitFor(() => expect(onChoose).toHaveBeenCalledWith('p-bina'));
  });

  it('joins as a new member without a seat', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<JoinGroupModal open groupName="Goa" seats={seats} onChoose={onChoose} onCancel={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: "I'm new here" }));

    await waitFor(() => expect(onChoose).toHaveBeenCalledWith(undefined));
  });

  it('asks before joining a group with no name-only members', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    render(<JoinGroupModal open groupName="Goa" ownerName="Olivia" seats={[]} onChoose={onChoose} onCancel={onCancel} />);

    expect(screen.getByText(/Owner: Olivia/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onCancel).toHaveBeenCalled();
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith(undefined));
  });

  it('offers only that name on a name link', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<JoinGroupModal open groupName="Goa" seats={[]} seatName="Priya" onChoose={onChoose} onCancel={() => undefined} />);

    expect(screen.queryByRole('button', { name: "I'm new here" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Join as Priya' }));
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith(undefined));
  });
});
