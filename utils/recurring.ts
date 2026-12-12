import type { RecurringFrequency } from '../types';

export const REPEAT_OPTIONS: { value: RecurringFrequency; label: string }[] = [
    { value: 'weekly', label: 'Every week' },
    { value: 'monthly', label: 'Every month' },
    { value: 'yearly', label: 'Every year' },
];

/** "every week", "every month", "every year". */
export const frequencyPhrase = (frequency: RecurringFrequency): string =>
    `every ${frequency === 'weekly' ? 'week' : frequency === 'monthly' ? 'month' : 'year'}`;

const parseDay = (isoDate: string): Date => {
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(y, m - 1, d);
};

const toIsoDay = (date: Date): string =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * The date of the copy after `start`, counted `steps` times. Matches the
 * server: a monthly series from the 31st lands on each month's last day.
 */
export const nextRepeatDate = (start: string, frequency: RecurringFrequency, steps = 1): string => {
    const base = parseDay(start);
    if (frequency === 'weekly') {
        const d = new Date(base);
        d.setDate(d.getDate() + 7 * steps);
        return toIsoDay(d);
    }
    const months = frequency === 'monthly' ? steps : 12 * steps;
    const target = new Date(base.getFullYear(), base.getMonth() + months, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(base.getDate(), lastDay));
    return toIsoDay(target);
};

/** "12 Jan" or "12 Jan 2028" when the year is not this one. */
export const shortDay = (isoDate: string, today: Date = new Date()): string => {
    const d = parseDay(isoDate);
    return d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
    });
};
