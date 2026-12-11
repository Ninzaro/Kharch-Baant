import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SeatPickerModal from '../../../components/invite/SeatPickerModal';

const seats = [
  { id: 'p-asha', name: 'Asha' },
  { id: 'p-bina', name: 'Bina' },
];

describe('SeatPickerModal', () => {
  it('sends the picked name-only member', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<SeatPickerModal open groupName="Goa" seats={seats} onChoose={onChoose} onCancel={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: "I'm Bina" }));

    await waitFor(() => expect(onChoose).toHaveBeenCalledWith('p-bina'));
  });

  it('joins as a new member without a seat', async () => {
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<SeatPickerModal open groupName="Goa" seats={seats} onChoose={onChoose} onCancel={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: "I'm new here" }));

    await waitFor(() => expect(onChoose).toHaveBeenCalledWith(undefined));
  });
});
