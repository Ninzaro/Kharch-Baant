import { describe, expect, it } from 'vitest';
import { clerkScriptUrl, needsLegacyClerk } from '../../../lib/clerkScript';

describe('clerkScriptUrl', () => {
  it('leaves Clerk to its own servers when no folder is set', () => {
    expect(clerkScriptUrl(undefined, false)).toBeUndefined();
    expect(clerkScriptUrl('', true)).toBeUndefined();
  });

  it('uses the modern build on current browsers', () => {
    expect(clerkScriptUrl('/clerk-js/5.128.3', false)).toBe('/clerk-js/5.128.3/clerk.browser.js');
  });

  it('uses the legacy build on older browsers', () => {
    expect(clerkScriptUrl('/clerk-js/5.128.3', true)).toBe('/clerk-js/5.128.3/clerk.legacy.browser.js');
  });
});

describe('needsLegacyClerk', () => {
  it('is false when Array.at and Object.hasOwn exist', () => {
    expect(needsLegacyClerk()).toBe(false);
  });

  it('is true when Array.at is missing, as in Chrome 90 WebView', () => {
    expect(needsLegacyClerk({}, { hasOwn() {} })).toBe(true);
  });

  it('is true when Object.hasOwn is missing', () => {
    expect(needsLegacyClerk({ at() {} }, {})).toBe(true);
  });
});
