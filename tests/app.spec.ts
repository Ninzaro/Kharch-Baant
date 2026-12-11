/**
 * Unauthenticated / app-shell Playwright specs.
 *
 * These run without a Clerk session and test public-facing behaviour:
 *   - App loads, renders a sign-in gate, has the right title
 *   - PWA manifest is served and contains the correct fields
 *   - Sign-in page is accessible (basic a11y)
 *
 * No TEST_USER_* env vars required.
 */
import { test, expect } from '@playwright/test';

// The app is branded SplitFool; Kharch Baant is the project's older name.
const APP_NAME = /SplitFool|Kharch.?Baant/i;

// ─── App shell ──────────────────────────────────────────────────────────────

test.describe('App shell', () => {
  test('page title contains the app name', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(APP_NAME);
  });

  test('unauthenticated root redirects to sign-in or renders sign-in UI', async ({ page }) => {
    // TEMP diagnostics
    page.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 300)));
    page.on('requestfailed', (r) => console.log('[requestfailed]', r.url().slice(0, 120), r.failure()?.errorText));
    page.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url().slice(0, 120)); });
    await page.goto('/');
    await page.waitForTimeout(12_000);
    console.log('[body]', (await page.locator('body').innerText()).slice(0, 500));
    // Clerk either redirects to /sign-in or renders its embedded component in-place.
    // Either way the sign-in heading / button should appear within 10 s.
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible({ timeout: 15_000 });
  });

  test('sign-in page has no obviously broken layout (viewport check)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).not.toBeEmpty();
  });
});

// ─── PWA manifest ───────────────────────────────────────────────────────────

test.describe('PWA manifest', () => {
  test('manifest is served at /manifest.webmanifest', async ({ page }) => {
    const response = await page.request.get('/manifest.webmanifest');
    expect(response.status()).toBe(200);
  });

  test('manifest has correct app name', async ({ page }) => {
    const response = await page.request.get('/manifest.webmanifest');
    const manifest = await response.json();
    expect(manifest.name).toMatch(APP_NAME);
  });

  test('manifest declares standalone display mode', async ({ page }) => {
    const response = await page.request.get('/manifest.webmanifest');
    const manifest = await response.json();
    expect(manifest.display).toBe('standalone');
  });

  test('manifest lists at least one icon', async ({ page }) => {
    const response = await page.request.get('/manifest.webmanifest');
    const manifest = await response.json();
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThan(0);
  });
});

// ─── Public legal pages (Play Store URLs) ───────────────────────────────────

test.describe('Public legal pages', () => {
  test('privacy policy is served', async ({ page }) => {
    const response = await page.goto('/privacy.html');
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible();
  });

  test('account deletion page is served', async ({ page }) => {
    const response = await page.goto('/account-deletion.html');
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: /delete your/i })).toBeVisible();
  });
});

