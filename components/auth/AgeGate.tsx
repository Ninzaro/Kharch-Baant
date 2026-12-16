import React, { useState } from 'react';
import { useUser } from '@clerk/clerk-react';
import { MIN_AGE, ageOn, readAgeCheck } from '../../utils/ageCheck';

interface AgeGateProps {
  onSignOut: () => void;
}

/**
 * One-time age question shown to every signed-in account that has not answered it,
 * however the account was created (email, Google, Android one-tap).
 * The answer is saved once; an under-18 answer blocks the account.
 */
const AgeGate: React.FC<AgeGateProps> = ({ onSignOut }) => {
  const { user } = useUser();
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const blocked = readAgeCheck(user?.unsafeMetadata) === 'underage';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const age = ageOn(birthDate);
    if (age === null) {
      setError('Please enter a valid date of birth.');
      return;
    }
    if (!user) return;
    setSaving(true);
    setError(null);
    const now = new Date().toISOString();
    const ageCheck =
      age >= MIN_AGE
        ? { confirmedAt: now, birthYear: Number(birthDate.slice(0, 4)) }
        : { underageAt: now };
    try {
      await user.update({ unsafeMetadata: { ...user.unsafeMetadata, ageCheck } });
    } catch {
      setError('Could not save your answer. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 safe-area-top safe-area-bottom">
      <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-6 shadow-sm">
        {blocked ? (
          <>
            <h2 className="text-xl font-bold mb-2">This account can't be used</h2>
            <p className="text-sm text-muted-foreground mb-4">
              SplitFool is only for people aged {MIN_AGE} and over. If you think this is a mistake,
              email <a className="text-primary underline" href="mailto:mail@motamaati.in">mail@motamaati.in</a>.
            </p>
          </>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <h2 className="text-xl font-bold mb-2">One quick question</h2>
            <label htmlFor="age-gate-dob" className="block text-sm text-muted-foreground mb-2">
              What is your date of birth?
            </label>
            <input
              id="age-gate-dob"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground mb-2"
            />
            {error && <p role="alert" className="text-sm text-destructive mb-2">{error}</p>}
            <button
              type="submit"
              disabled={saving || !birthDate}
              className="w-full mt-2 py-2.5 px-4 rounded-xl bg-primary text-primary-foreground font-medium disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Continue'}
            </button>
          </form>
        )}
        <button
          type="button"
          onClick={onSignOut}
          className="w-full mt-3 py-2 text-sm text-muted-foreground hover:text-foreground"
        >
          Sign out
        </button>
      </div>
    </div>
  );
};

export default AgeGate;
