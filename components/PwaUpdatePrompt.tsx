import { useEffect, type FC } from 'react';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import { toast } from 'sonner';

/**
 * Prompt-based PWA update (D-13 B). Does not skipWaiting/clientsClaim automatically.
 * Refresh must call updateSW(true) so the waiting worker skipWaiting then reloads.
 * Native Capacitor builds do not register a service worker.
 */
const PwaUpdatePrompt: FC = () => {
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return undefined;

    let registration: ServiceWorkerRegistration | undefined;

    const updateSW = registerSW({
      onNeedRefresh() {
        toast('New version available', {
          id: 'pwa-update',
          duration: Infinity,
          action: {
            label: 'Refresh',
            onClick: () => {
              void updateSW(true);
            },
          },
        });
      },
      onRegisteredSW(_url, reg) {
        registration = reg;
      },
    });

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void registration?.update();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
};

export default PwaUpdatePrompt;
