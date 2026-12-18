import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Small phone buzzes for the moments that matter: a swipe that locks in,
 * a saved expense, a settled debt. On the Android app this uses the phone's
 * haptic motor; in a browser it falls back to a short vibration where the
 * browser allows one. Every call is fire-and-forget and never throws.
 */

const native = (): boolean => Capacitor.isNativePlatform();

const vibrate = (pattern: number | number[]): void => {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Some browsers throw when vibration is blocked; a missing buzz is fine.
  }
};

const quietly = (p: Promise<unknown>): void => {
  p.catch(() => undefined);
};

export const haptics = {
  /** A tick: a segment changed, a swipe crossed its threshold. */
  select(): void {
    // Android only ticks between selectionStart and selectionEnd.
    if (native()) {
      quietly(
        Haptics.selectionStart()
          .then(() => Haptics.selectionChanged())
          .then(() => Haptics.selectionEnd()),
      );
    } else vibrate(6);
  },
  /** A light tap: a sheet opened or closed, a row snapped open. */
  light(): void {
    if (native()) quietly(Haptics.impact({ style: ImpactStyle.Light }));
    else vibrate(10);
  },
  /** A firmer tap: something was deleted. */
  medium(): void {
    if (native()) quietly(Haptics.impact({ style: ImpactStyle.Medium }));
    else vibrate(18);
  },
  /** Two quick taps: saved, settled, done. */
  success(): void {
    if (native()) quietly(Haptics.notification({ type: NotificationType.Success }));
    else vibrate([10, 40, 14]);
  },
  /** Something went wrong. */
  error(): void {
    if (native()) quietly(Haptics.notification({ type: NotificationType.Error }));
    else vibrate([20, 50, 20]);
  },
};

export default haptics;
