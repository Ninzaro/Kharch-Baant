import * as Sentry from '@sentry/react';
import { Capacitor } from '@capacitor/core';
import { scrubDeep } from './sentryScrub';

function isLocalHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

// Imported first by index.tsx, so it runs before the Supabase and Clerk
// clients are created.
Sentry.init({
  dsn: 'https://241dafbc0787e2e71906ec5aaff9a3f9@o4511203625795584.ingest.us.sentry.io/4511203644342272',
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      // Invite tokens and sign-in values in page addresses never leave the device.
      beforeAddRecordingEvent: (event) => scrubDeep(event),
    }),
  ],
  beforeSend: (event) => scrubDeep(event),
  beforeSendTransaction: (event) => scrubDeep(event),
  beforeBreadcrumb: (breadcrumb) => scrubDeep(breadcrumb),
  tracesSampleRate: 0.2,       // 20% of transactions for performance monitoring
  replaysSessionSampleRate: 0, // no recording during normal use (no consent prompt)
  replaysOnErrorSampleRate: 1.0, // only the moments around an error, with all text, inputs and media masked
  sendDefaultPii: false,
  environment: import.meta.env.MODE,
  // The commit each build came from, so an error can be matched to a deploy.
  release: import.meta.env.VITE_RELEASE || undefined,
  initialScope: { tags: { platform: Capacitor.getPlatform() } },
  // Only production builds send events, and never from a build served on this
  // machine (the browser tests in CI run the app at localhost:3000). The Android
  // app is served as www.motamaati.in, so it still reports.
  enabled: import.meta.env.PROD && !isLocalHost(),
});
