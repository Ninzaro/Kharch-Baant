/**
 * Picks which of the Clerk scripts that ship with the app to load.
 *
 * Clerk's modern build calls newer browser features such as Array.prototype.at
 * without adding them, so older Android WebViews (Chrome below 92) fail to draw
 * the sign-in screen. Clerk's legacy build carries those additions, so those
 * browsers get it instead. Returns undefined when no folder is set (local dev),
 * which leaves Clerk to load from its own servers.
 */
export function needsLegacyClerk(
  arrayProto: object = Array.prototype,
  objectCtor: object = Object
): boolean {
  return !('at' in arrayProto) || !('hasOwn' in objectCtor);
}

export function clerkScriptUrl(dir: string | undefined, legacy = needsLegacyClerk()): string | undefined {
  if (!dir) return undefined;
  return `${dir}/${legacy ? 'clerk.legacy.browser.js' : 'clerk.browser.js'}`;
}
