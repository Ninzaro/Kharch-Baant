import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function injectNativeSsoClerkKey(publishableKey: string) {
  return {
    name: 'inject-native-sso-clerk-key',
    closeBundle() {
      const file = path.resolve(__dirname, 'dist/native-sso.html');
      if (!fs.existsSync(file)) return;
      const html = fs.readFileSync(file, 'utf8').replaceAll(
        '__CLERK_PUBLISHABLE_KEY__',
        publishableKey || ''
      );
      fs.writeFileSync(file, html);
    },
  };
}
/**
 * Ship Clerk's sign-in script (and its lazy chunks) with the app instead of
 * downloading it from clerk.motamaati.in on every open. The files live in
 * vendor/clerk-js/<version>/ (scripts/update-clerk-js.mjs fetches them from
 * npm; keep its CLERK_JS_VERSION the same as this one); the folder name carries the version so an old cached copy is never
 * reused. Clerk fixes reach users only when this is updated and released.
 */
const CLERK_JS_VERSION = '5.128.3';
const CLERK_JS_DIR = `clerk-js/${CLERK_JS_VERSION}`;

function copyClerkJs() {
  return {
    name: 'copy-clerk-js',
    apply: 'build' as const,
    closeBundle() {
      const src = path.resolve(__dirname, 'vendor', CLERK_JS_DIR);
      if (!fs.existsSync(path.join(src, 'clerk.browser.js'))) {
        throw new Error(`Missing vendor/${CLERK_JS_DIR}. Run: node scripts/update-clerk-js.mjs`);
      }
      const out = path.resolve(__dirname, 'dist', CLERK_JS_DIR);
      fs.mkdirSync(out, { recursive: true });
      for (const file of fs.readdirSync(src)) {
        fs.copyFileSync(path.join(src, file), path.join(out, file));
      }
    },
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    const clerkPk = env.VITE_CLERK_PUBLISHABLE_KEY || process.env.VITE_CLERK_PUBLISHABLE_KEY || '';

    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        injectNativeSsoClerkKey(clerkPk),
        copyClerkJs(),
        react(),
        VitePWA({
          // Dev: do not register SW (stale caches caused blank screens + old CDN html2canvas)
          devOptions: { enabled: false },
          registerType: 'prompt',
          injectRegister: false,
          includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
          manifest: {
            name: 'SplitFool - Expense Tracker',
            short_name: 'SplitFool',
            description: 'Track and split expenses with friends and family',
            theme_color: '#3b82f6',
            background_color: '#ffffff',
            display: 'standalone',
            prefer_related_applications: true,
            related_applications: [
              {
                platform: 'play',
                id: 'com.kharchbaant.app',
                url: 'https://play.google.com/store/apps/details?id=com.kharchbaant.app',
              },
            ],
            scope: '/',
            start_url: '/',
            orientation: 'portrait',
            icons: [
              {
                src: 'pwa-192x192.png',
                sizes: '192x192',
                type: 'image/png'
              },
              {
                src: 'pwa-512x512.png',
                sizes: '512x512',
                type: 'image/png'
              },
              {
                src: 'pwa-512x512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'maskable'
              }
            ]
          },
          workbox: {
            globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff,woff2}'],
            // Clerk's own chunks load on demand; don't make every visit download all of them.
            globIgnores: ['**/clerk-js/**'],
            cleanupOutdatedCaches: true,
            // Do not claim clients or skip waiting automatically to prevent auto page reloads
            clientsClaim: false,
            skipWaiting: false,
          }
        })
      ],
      envPrefix: ['VITE_', 'REACT_APP_'],
      build: {
        // Optimize for production - use esbuild for faster builds
        minify: 'esbuild',
        sourcemap: false,
        chunkSizeWarningLimit: 600, // Increase slightly from default 500kb
        rollupOptions: {
          output: {
            manualChunks(id) {
              // React and Clerk must share the same chunk — Clerk accesses React
              // internals at module initialisation time, so splitting them causes
              // "Cannot set properties of undefined (setting 'Activity')" when the
              // browser loads vendor-clerk before vendor-react is fully executed.
              if (
                id.includes('node_modules/react/') ||
                id.includes('node_modules/react-dom/') ||
                id.includes('@clerk/clerk-react') ||
                id.includes('@clerk/shared') ||
                id.includes('@clerk/types')
              )
                return 'vendor-react-clerk';
              if (id.includes('@supabase/supabase-js') || id.includes('@supabase/'))
                return 'vendor-supabase';
              if (id.includes('@sentry/'))
                return 'vendor-sentry';
              if (id.includes('html2canvas'))
                return 'vendor-html2canvas';
            },
          }
        }
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      define: {
        // Prefer loadEnv(.env.local) over bare process.env so local dev always
        // picks up file-based secrets. Never JSON.stringify(undefined) — that
        // breaks define and can blank import.meta.env.* at runtime.
        // Built app loads Clerk from its own files; dev keeps Clerk's CDN.
        'import.meta.env.VITE_CLERK_JS_DIR': JSON.stringify(
          mode === 'production' ? `/${CLERK_JS_DIR}` : ''
        ),
        'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify(
          env.VITE_CLERK_PUBLISHABLE_KEY || process.env.VITE_CLERK_PUBLISHABLE_KEY || ''
        ),
        'import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID': JSON.stringify(
          env.VITE_GOOGLE_WEB_CLIENT_ID || process.env.VITE_GOOGLE_WEB_CLIENT_ID || ''
        ),
        'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(
          env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
        ),
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(
          env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
        ),
        'import.meta.env.VITE_API_MODE': JSON.stringify(
          env.VITE_API_MODE || process.env.VITE_API_MODE || 'supabase'
        ),
        'import.meta.env.REACT_APP_SUPABASE_URL': JSON.stringify(
          env.REACT_APP_SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL || ''
        ),
        'import.meta.env.REACT_APP_SUPABASE_ANON_KEY': JSON.stringify(
          env.REACT_APP_SUPABASE_ANON_KEY || process.env.REACT_APP_SUPABASE_ANON_KEY || ''
        ),
        // Sentry release: the commit this build came from (Vercel or GitHub Actions).
        'import.meta.env.VITE_RELEASE': JSON.stringify(
          (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '').slice(0, 12)
        ),
        // Never define VITE_GEMINI_* / VITE_MAILERSEND_* — those secrets are Edge-only
        // Polyfills for Node.js modules
        global: 'globalThis',
      }
    };
});
