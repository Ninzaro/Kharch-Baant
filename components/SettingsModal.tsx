import React, { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import ArchivedGroupsModal from './ArchivedGroupsModal';
import BaseModal from './BaseModal';
import ThemeToggle from './ThemeToggle';
import DataExport from './DataExport';
import DangerZone from './DangerZone';
import AboutSection from './AboutSection';
import Avatar, { isStockAvatarUrl } from './Avatar';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import * as api from '../services/apiService';
import { Person } from '../types';
import type { Theme } from '../store/appStore';
import toast from 'react-hot-toast';
import { updateUserAvatar, updatePerson } from '../services/supabaseApiService';
import { isValidUpiId, normalizeUpiId } from '../utils/upi';
import { useAuth } from '../contexts/SupabaseAuthContext';
import { useUser } from '@clerk/clerk-react';
import { qk } from '../services/queries';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onManagePaymentSources: () => void;
  currentUserId?: string;
  currentUserPerson?: Person | null;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}


const SettingsModal: React.FC<SettingsModalProps> = ({ 
  isOpen, 
  onClose, 
  onManagePaymentSources, 
  currentUserId, 
  currentUserPerson,
  theme,
  onThemeChange
}) => {
  const { updateLocalPerson, signOut } = useAuth();
  const { user: clerkUser } = useUser();
  const queryClient = useQueryClient();
  const [showArchivedGroups, setShowArchivedGroups] = useState(false);
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);

  // Profile State
  const [avatarUrl, setAvatarUrl] = useState<string | null>(currentUserPerson?.avatarUrl || null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [upiId, setUpiId] = useState(currentUserPerson?.upiId ?? '');
  const [isSavingUpi, setIsSavingUpi] = useState(false);

  useEffect(() => {
    if (currentUserPerson) {
      setAvatarUrl(currentUserPerson.avatarUrl || null);
      setUpiId(currentUserPerson.upiId ?? '');
    }
  }, [currentUserPerson]);

  const savedUpiId = currentUserPerson?.upiId ?? '';
  const upiDraft = normalizeUpiId(upiId);
  const upiChanged = upiDraft !== savedUpiId;
  const upiError = upiDraft && !isValidUpiId(upiDraft) ? 'Use the form name@bank, like ninad@oksbi.' : '';

  const handleSaveUpi = async () => {
    if (!currentUserPerson || upiError || !upiChanged) return;
    setIsSavingUpi(true);
    try {
      const updated = await updatePerson(currentUserPerson.id, { upiId: upiDraft });
      updateLocalPerson(updated);
      queryClient.setQueriesData<Person[]>({ queryKey: ['people'] }, (old) =>
        old?.map((p) => (p.id === updated.id ? { ...p, upiId: updated.upiId } : p)),
      );
      void queryClient.invalidateQueries({ queryKey: qk.people(currentUserPerson.id) });
      toast.success(upiDraft ? 'UPI ID saved' : 'UPI ID removed');
    } catch (error) {
      console.error('Failed to save UPI ID', error);
      toast.error('Could not save your UPI ID. Try again.');
    } finally {
      setIsSavingUpi(false);
    }
  };

  const syncAvatarToCaches = (nextAvatar: string) => {
    if (!currentUserPerson) return;
    const updated: Person = { ...currentUserPerson, avatarUrl: nextAvatar };
    updateLocalPerson(updated);
    // Keep people lists in sync so Add Expense / GroupView show the new photo immediately
    queryClient.setQueriesData<Person[]>({ queryKey: ['people'] }, (old) => {
      if (!old) return old;
      return old.map((p) => (p.id === updated.id ? { ...p, avatarUrl: nextAvatar } : p));
    });
    void queryClient.invalidateQueries({ queryKey: qk.people(currentUserPerson.id) });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUserId) return;

    if (file.size > 100 * 1024) { // 100KB limit
      toast.error('Image too large. Please use an image under 100KB.');
      return;
    }

    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = event.target?.result as string;
      setAvatarUrl(base64); // Optimistic update
      try {
        await updateUserAvatar(currentUserId, base64);
        syncAvatarToCaches(base64);
        toast.success('Profile picture updated!');
      } catch (error) {
        console.error('Failed to update avatar', error);
        toast.error('Failed to update profile picture.');
        setAvatarUrl(currentUserPerson?.avatarUrl || null); // Revert
      } finally {
        setIsUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = async () => {
    if (!currentUserId) return;

    setIsUploading(true);
    setAvatarUrl(null); // Optimistic — Avatar component shows CSS initials for null/empty
    try {
      await updateUserAvatar(currentUserId, null); // Service stores '' to satisfy NOT NULL
      syncAvatarToCaches('');
      toast.success('Now showing initials.');
    } catch (error) {
      console.error('Failed to remove avatar', error);
      toast.error('Failed to update profile picture.');
      setAvatarUrl(currentUserPerson?.avatarUrl || null); // Revert
    } finally {
      setIsUploading(false);
    }
  };

  const triggerFileInput = () => {
    fileInputRef.current?.click();
  };

  const handleExport = async () => {
    if (!currentUserPerson) {
      toast.error('Sign in to export your data.');
      return;
    }
    try {
      const [groups, transactions] = await Promise.all([
        api.getGroups(currentUserPerson.id),
        api.getTransactions(currentUserPerson.id),
      ]);
      const payload = {
        exportedAt: new Date().toISOString(),
        app: 'SplitFool',
        person: {
          id: currentUserPerson.id,
          name: currentUserPerson.name,
          email: currentUserPerson.email,
        },
        groups,
        transactions,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const day = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `kharch-baant-export-${day}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Download started — keep this file private.');
    } catch (err) {
      console.error(err);
      toast.error('Export failed. Try again.');
    }
  };
  const handleDeleteAccount = () => setIsDeleteAccountModalOpen(true);

  const confirmDeleteAccount = async () => {
    if (!clerkUser || typeof clerkUser.delete !== 'function') {
      toast.error('Account deletion is currently unavailable. Please try again later.');
      return;
    }

    try {
      await clerkUser.delete();
    } catch (clerkErr) {
      console.error('Clerk user.delete failed:', clerkErr);
      toast.error('Could not delete your account. Nothing was changed.');
      return;
    }

    try {
      const result = await api.anonymizeMyAccount();
      if (!result.success) {
        toast.error(result.error || 'Your account was deleted, but app data could not be anonymized. Contact support.');
        setIsDeleteAccountModalOpen(false);
        await signOut();
        return;
      }
      toast.success('Your account has been deleted and your app profile anonymized.');
      setIsDeleteAccountModalOpen(false);
      await signOut();
    } catch (err) {
      console.error(err);
      toast.error('Account deletion failed. Please try again.');
    }
  };

  return (
    <>
      <BaseModal
        open={isOpen}
        onClose={onClose}
        title="App Settings"
        size="sm"
        description={<span className="text-muted-foreground text-sm">Manage app-wide settings and preferences.</span>}
        footer={
          <button type="button" onClick={onClose} className="px-4 py-2 bg-secondary text-secondary-foreground rounded-md hover:bg-secondary/80">Close</button>
        }
      >
        <div className="flex flex-col gap-4 py-2">
          {/* Profile Section */}
          {currentUserId && currentUserPerson && (
            <div className="flex flex-col gap-3 bg-card p-4 rounded-xl border border-border">
              <label className="text-primary text-sm font-medium uppercase tracking-wider">Profile</label>
              <div className="flex items-center gap-4">
                <Avatar
                  person={{ ...currentUserPerson, avatarUrl: avatarUrl }}
                  size="lg"
                />
                <div className="flex flex-col gap-2">
                  <h3 className="text-foreground font-medium">{currentUserPerson.name}</h3>
                  <div className="flex gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      className="hidden"
                      accept="image/*"
                      onChange={handleFileChange}
                    />
                    <button
                      onClick={triggerFileInput}
                      disabled={isUploading}
                      className="px-3 py-1 bg-primary hover:bg-primary/90 text-primary-foreground text-xs rounded-md transition-colors"
                    >
                      {isUploading ? 'Uploading...' : 'Upload Photo'}
                    </button>
                    {avatarUrl && avatarUrl.trim() !== '' && !isStockAvatarUrl(avatarUrl) && (
                      <button
                        onClick={handleRemovePhoto}
                        disabled={isUploading}
                        className="px-3 py-1 bg-destructive/20 hover:bg-destructive/30 text-destructive text-xs rounded-md transition-colors border border-destructive/30"
                      >
                        Use Initials
                      </button>
                    )}
                    {avatarUrl && isStockAvatarUrl(avatarUrl) && (
                      <button
                        onClick={handleRemovePhoto}
                        disabled={isUploading}
                        className="px-3 py-1 bg-destructive/20 hover:bg-destructive/30 text-destructive text-xs rounded-md transition-colors border border-destructive/30"
                      >
                        Clear stock photo
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    No photo → initials. Upload optional (max 100KB).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* UPI ID: lets group members pay you from Settle Up */}
          {currentUserId && currentUserPerson && (
            <div className="flex flex-col gap-2 bg-card p-4 rounded-xl border border-border">
              <label htmlFor="settings-upi" className="text-primary text-sm font-medium uppercase tracking-wider">Your UPI ID</label>
              <p className="text-xs text-muted-foreground">
                People in your groups see this so they can pay you by UPI when they settle up.
              </p>
              <div className="flex gap-2">
                <input
                  id="settings-upi"
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="name@bank"
                  aria-invalid={Boolean(upiError)}
                  className="flex-1 min-w-0 bg-background text-foreground rounded-md px-3 py-2 border border-border focus:outline-none focus:ring-2 focus:ring-ring text-sm"
                />
                <button
                  type="button"
                  onClick={handleSaveUpi}
                  disabled={isSavingUpi || !upiChanged || Boolean(upiError)}
                  className="px-3 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-sm rounded-md transition-colors disabled:opacity-50"
                >
                  {isSavingUpi ? 'Saving...' : 'Save'}
                </button>
              </div>
              {upiError && <p className="text-xs text-destructive">{upiError}</p>}
            </div>
          )}

          {/* Archived Groups Button */}
          <button
            type="button"
            onClick={() => setShowArchivedGroups(true)}
            className="px-3 py-2 bg-muted hover:bg-muted/80 text-foreground text-sm rounded-md text-left border border-border mt-4"
          >
            View Archived Groups
          </button>
          {showArchivedGroups && (
            <ArchivedGroupsModal
              isOpen={showArchivedGroups}
              onClose={() => setShowArchivedGroups(false)}
              currentUserId={currentUserId || "CURRENT_USER_ID"}
            />
          )}

          {/* Theme toggle */}
          <ThemeToggle theme={theme} onChange={onThemeChange} />

          <DataExport onExport={handleExport} />

          {/* Manage Payment Sources */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onManagePaymentSources();
            }}
            className="px-3 py-2 bg-primary/90 hover:bg-primary/90 text-primary-foreground text-sm rounded-md text-left"
          >
            Manage Payment Sources
          </button>

          {/* About section */}
          <AboutSection />

          {/* Danger zone */}
          <DangerZone onDeleteAccount={handleDeleteAccount} />
        </div>
      </BaseModal>

      {/* Confirmation Modals */}
      <ConfirmDeleteModal
        open={isDeleteAccountModalOpen}
        entityType="transaction"
        entityName="Your Account"
        onConfirm={() => {
          void confirmDeleteAccount();
        }}
        onCancel={() => setIsDeleteAccountModalOpen(false)}
        impactDescription="This deletes your sign-in account and anonymizes your profile. Your past transactions and saved payment sources remain in the app. This action cannot be undone."
      />
    </>
  );
};

export default SettingsModal;
