import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const update = vi.fn();
let unsafeMetadata: Record<string, unknown> = {};

vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ user: { unsafeMetadata, update } }),
}));

import AgeGate from '../../../components/auth/AgeGate';

describe('AgeGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    unsafeMetadata = { theme: 'dark' };
    update.mockResolvedValue({});
  });

  it('saves the birth year for an adult, keeping other metadata', async () => {
    render(<AgeGate onSignOut={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/date of birth/i), { target: { value: '1990-05-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const saved = update.mock.calls[0][0].unsafeMetadata;
    expect(saved.theme).toBe('dark');
    expect(saved.ageCheck.birthYear).toBe(1990);
    expect(typeof saved.ageCheck.confirmedAt).toBe('string');
  });

  it('records an under-18 answer without the birth date', async () => {
    const year = new Date().getFullYear() - 10;
    render(<AgeGate onSignOut={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/date of birth/i), { target: { value: `${year}-01-01` } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const saved = update.mock.calls[0][0].unsafeMetadata;
    expect(typeof saved.ageCheck.underageAt).toBe('string');
    expect(saved.ageCheck.birthYear).toBeUndefined();
  });

  it('shows the blocked screen with no way to answer again', () => {
    unsafeMetadata = { ageCheck: { underageAt: '2026-12-16T00:00:00Z' } };
    const onSignOut = vi.fn();
    render(<AgeGate onSignOut={onSignOut} />);
    expect(screen.getByText(/can't be used/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/date of birth/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});
