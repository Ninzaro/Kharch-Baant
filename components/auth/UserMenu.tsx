import React, { useEffect, useRef, useState } from 'react';
import { useClerk, useUser } from '@clerk/clerk-react';
import { useAuth } from '../../contexts/SupabaseAuthContext';

/**
 * The account button in the header. It used to be Clerk's <UserButton />,
 * which pulls in Clerk's UI code (about 0.5s of downloading plus about 1s of
 * phone work) right after the home screen appears. This plain button costs
 * nothing at startup; Clerk's account screens load only when opened.
 */
export const UserMenu: React.FC = () => {
  const { user, isLoaded } = useUser();
  const clerk = useClerk();
  const { person, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const name = user?.fullName || person?.name || '';
  const email = user?.primaryEmailAddress?.emailAddress || '';
  const initial = (name || email || '?').trim().charAt(0).toUpperCase();
  const imageUrl = user?.hasImage ? user.imageUrl : undefined;
  // Until Clerk has finished signing in (e.g. while saved groups are shown),
  // the account actions can't run yet.
  const ready = isLoaded && Boolean(user);

  const handleManage = () => {
    setOpen(false);
    clerk.openUserProfile();
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-10 h-10 rounded-full overflow-hidden bg-primary/15 text-primary font-semibold flex items-center justify-center ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Open account menu"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {imageUrl ? (
          <img src={imageUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          <span aria-hidden="true">{initial}</span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-64 rounded-xl border border-border bg-card text-foreground shadow-lg p-2"
        >
          <div className="px-3 py-2 border-b border-border mb-1">
            {name && <p className="text-sm font-medium truncate">{name}</p>}
            {email && <p className="text-xs text-muted-foreground truncate">{email}</p>}
            {!ready && <p className="text-xs text-muted-foreground">Signing you in...</p>}
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={handleManage}
            disabled={!ready}
            className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-muted disabled:opacity-50"
          >
            Manage account
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleSignOut}
            disabled={!ready || signingOut}
            className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-muted disabled:opacity-50"
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
};
