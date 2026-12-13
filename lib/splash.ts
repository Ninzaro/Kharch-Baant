import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';

let hidden = false;

/**
 * Hides the native launch screen once the first real screen is ready, so the
 * phone shows the app logo instead of a "Connecting..." spinner while sign-in
 * loads. capacitor.config.ts keeps launchAutoHide on, so the launch screen
 * still goes away by itself if this is never called.
 */
export const hideSplashOnce = (): void => {
  if (hidden || !Capacitor.isNativePlatform()) return;
  hidden = true;
  SplashScreen.hide().catch((error) => {
    console.error('SplashScreen.hide failed', error);
  });
};
