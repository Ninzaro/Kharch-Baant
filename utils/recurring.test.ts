import { describe, expect, it } from 'vitest';
import { frequencyPhrase, nextRepeatDate, shortDay } from './recurring';

describe('nextRepeatDate', () => {
    it('adds a week', () => {
        expect(nextRepeatDate('2026-12-28', 'weekly')).toBe('2027-01-04');
    });

    it('keeps the day of the month', () => {
        expect(nextRepeatDate('2026-12-05', 'monthly')).toBe('2027-01-05');
    });

    it('uses the last day of a shorter month, then goes back to the 31st', () => {
        expect(nextRepeatDate('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
        expect(nextRepeatDate('2026-01-31', 'monthly', 2)).toBe('2026-03-31');
    });

    it('handles a leap day yearly', () => {
        expect(nextRepeatDate('2028-02-29', 'yearly')).toBe('2029-02-28');
    });
});

describe('labels', () => {
    it('words the frequency', () => {
        expect(frequencyPhrase('monthly')).toBe('every month');
    });

    it('adds the year only when it differs', () => {
        const today = new Date(2026, 11, 12);
        expect(shortDay('2026-12-31', today)).toBe('31 Dec');
        expect(shortDay('2027-01-12', today)).toBe('12 Jan 2027');
    });
});
