/** Minimum age to use the app. India's DPDP Act treats anyone under 18 as a child. */
export const MIN_AGE = 18;

/**
 * Whole years between a YYYY-MM-DD birth date and `today`.
 * Null for a malformed, impossible or future date.
 */
export function ageOn(birthDate: string, today: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;

  let age = today.getFullYear() - year;
  const thisMonth = today.getMonth() + 1;
  if (thisMonth < month || (thisMonth === month && today.getDate() < day)) age -= 1;
  if (age < 0 || age > 120) return null;
  return age;
}

/** Reads the one-time age answer saved on the Clerk user's unsafeMetadata. */
export function readAgeCheck(unsafeMetadata: unknown): 'passed' | 'underage' | 'missing' {
  const check = (unsafeMetadata as { ageCheck?: Record<string, unknown> } | null | undefined)?.ageCheck;
  if (check && typeof check.underageAt === 'string') return 'underage';
  if (check && typeof check.confirmedAt === 'string') return 'passed';
  return 'missing';
}
