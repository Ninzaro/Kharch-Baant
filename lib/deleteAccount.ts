// Deleting an account takes two steps: clearing the app profile in Supabase,
// then deleting the Clerk sign-in. The profile step needs a valid Clerk token,
// so it has to run first. If it ran second, a deleted Clerk user could no
// longer reach the database and the profile would keep its name and email.

// A single shape (not a union) so callers can read `message` without
// relying on strict-mode narrowing, which this project has switched off.
export interface DeleteAccountOutcome {
  ok: boolean;
  stage?: 'profile' | 'signin';
  message?: string;
}

export async function deleteAccountInOrder(steps: {
  anonymizeProfile: () => Promise<{ success: boolean; error?: string }>;
  deleteSignIn: () => Promise<unknown>;
}): Promise<DeleteAccountOutcome> {
  try {
    const result = await steps.anonymizeProfile();
    if (!result.success) {
      return { ok: false, stage: 'profile', message: result.error || 'Could not delete your account. Nothing was changed.' };
    }
  } catch (err) {
    console.error('anonymize_my_account failed:', err);
    return { ok: false, stage: 'profile', message: 'Could not delete your account. Nothing was changed.' };
  }

  try {
    await steps.deleteSignIn();
  } catch (err) {
    console.error('Clerk user.delete failed:', err);
    return {
      ok: false,
      stage: 'signin',
      message: 'Your profile was cleared, but your sign-in could not be deleted. Please try again.',
    };
  }

  return { ok: true };
}
