import { describe, it, expect } from 'vitest';
import { formatCurrencySafe } from '../../../utils/money';

describe('formatCurrencySafe', () => {
  it('formats a real currency as usual', () => {
    expect(formatCurrencySafe(12.5, 'INR', {}, 'en-IN')).toBe(
      new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(12.5),
    );
  });

  it('falls back to the code and number for a broken currency instead of throwing', () => {
    expect(formatCurrencySafe(12.5, 'ABCD')).toBe('ABCD 12.50');
  });
});
