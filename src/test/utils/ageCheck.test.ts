import { describe, expect, it } from 'vitest';
import { MIN_AGE, ageOn, readAgeCheck } from '../../../utils/ageCheck';

const today = new Date(2026, 11, 16); // 16 Dec 2026, local time

describe('ageOn', () => {
  it('counts whole years and waits for the birthday', () => {
    expect(ageOn('2008-12-16', today)).toBe(18);
    expect(ageOn('2008-12-17', today)).toBe(17);
    expect(ageOn('1990-01-01', today)).toBe(36);
  });

  it('rejects malformed, impossible and future dates', () => {
    expect(ageOn('', today)).toBeNull();
    expect(ageOn('2001-02-30', today)).toBeNull();
    expect(ageOn('2030-01-01', today)).toBeNull();
    expect(ageOn('1800-01-01', today)).toBeNull();
  });

  it('uses 18 as the minimum age', () => {
    expect(MIN_AGE).toBe(18);
  });
});

describe('readAgeCheck', () => {
  it('reads the saved answer', () => {
    expect(readAgeCheck(undefined)).toBe('missing');
    expect(readAgeCheck({})).toBe('missing');
    expect(readAgeCheck({ ageCheck: { confirmedAt: '2026-12-16T00:00:00Z', birthYear: 1990 } })).toBe('passed');
    expect(readAgeCheck({ ageCheck: { underageAt: '2026-12-16T00:00:00Z' } })).toBe('underage');
  });
});
