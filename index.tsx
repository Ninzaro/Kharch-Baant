import React from 'react';
import './index.css';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import AppWithAuth from './App';
import { SupabaseAuthProvider } from './contexts/SupabaseAuthContext';
import ToastProvider from './components/ToastProvider';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { resumeAfterBackground } from './lib/resumeSync';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { App as CapacitorApp } from '@capacitor/app';
import { registerNativeDeepLinkListener } from './utils/nativeDeepLinks';

import { ClerkProvider } from '@clerk/clerk-react';
import ErrorBoundary from './components/ErrorBoundary';
import { clerkScriptUrl } from './lib/clerkScript';
import { scrubDeep } from './lib/sentryScrub';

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
  enabled: import.meta.env.PROD, // only send events in production builds
});

const initCapacitor = async () => {
  if (Capacitor.isNativePlatform()) {
    try {
      // Configure Status Bar
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#1e293b' });
      
      // The launch screen is hidden by AppWithAuth (lib/splash.ts) once the
      // first real screen is ready, not here, so "Connecting..." isn't shown.

      // Handle app state changes
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void resumeAfterBackground();
        }
      });

      await registerNativeDeepLinkListener();
    } catch (error) {
      console.error('Error initializing Capacitor plugins:', error);
    }
  }
};

// Initialize Capacitor before rendering
initCapacitor();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
// Set in production builds (vite.config.ts): Clerk's script ships with the app.
const CLERK_JS_URL = clerkScriptUrl(import.meta.env.VITE_CLERK_JS_DIR);

const root = ReactDOM.createRoot(rootElement);

if (!PUBLISHABLE_KEY) {
  root.render(
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6 text-center">
      <div className="max-w-md p-6 bg-card border border-destructive rounded-2xl shadow-lg">
        <h2 className="text-xl font-bold text-destructive mb-2">Configuration Error</h2>
        <p className="text-sm text-muted-foreground mb-4">
          Missing VITE_CLERK_PUBLISHABLE_KEY in the build environment. Please ensure the GitHub secret is configured.
        </p>
      </div>
    </div>
  );
} else {
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <ClerkProvider publishableKey={PUBLISHABLE_KEY} clerkJSUrl={CLERK_JS_URL} afterSignOutUrl="/">
          <QueryClientProvider client={queryClient}>
            <SupabaseAuthProvider>
              <ToastProvider>
                <AppWithAuth />
              </ToastProvider>
            </SupabaseAuthProvider>
          </QueryClientProvider>
        </ClerkProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
}
