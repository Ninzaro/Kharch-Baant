import { Tag, TAGS } from '../types';
import { matchKeyword } from './tagKeywords';
import { suggestTagForDescription } from './geminiService';

/**
 * Answers already worked out on this device, so the same description is
 * only sent to the AI once. Kept on the device: descriptions are user data,
 * and a shared table could be filled with wrong answers by any signed-in user.
 */
const STORAGE_KEY = 'kb.tagCache.v1';
const MAX_ENTRIES = 500;
const sessionCache = new Map<string, Tag>();
let loaded = false;

const normalize = (description: string): string =>
  description.toLowerCase().trim().replace(/\s+/g, ' ');

function loadStored(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as [string, string][];
    for (const [key, tag] of entries) {
      if ((TAGS as readonly string[]).includes(tag)) sessionCache.set(key, tag as Tag);
    }
  } catch {
    // ignore a broken entry; it is only a speed-up
  }
}

function remember(key: string, tag: Tag): void {
  sessionCache.delete(key);
  sessionCache.set(key, tag);
  while (sessionCache.size > MAX_ENTRIES) {
    const oldest = sessionCache.keys().next().value as string;
    sessionCache.delete(oldest);
  }
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify([...sessionCache.entries()]));
  } catch {
    // storage full or blocked; the in-memory copy still works
  }
}

/**
 * Classifies an expense description into a Tag:
 *   1. Keyword rules (free, instant)
 *   2. Answers saved on this device
 *   3. The suggest-tag server function (small Gemini model; key stays on the server)
 */
export const classifyDescription = async (description: string): Promise<Tag | ''> => {
  const key = normalize(description);
  if (key.length <= 3) return '';

  const keyword = matchKeyword(key);
  if (keyword) return keyword;

  loadStored();
  const saved = sessionCache.get(key);
  if (saved) return saved;

  const tag = await suggestTagForDescription(description);
  if (tag) remember(key, tag);
  return tag;
};

/** For tests: forget everything saved on this device. */
export const __resetTagCache = (): void => {
  sessionCache.clear();
  loaded = false;
};
