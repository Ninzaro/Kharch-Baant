import { describe, it, expect, vi } from 'vitest';
import { fetchAllPages } from './fetchAllPages';

const table = Array.from({ length: 2503 }, (_, i) => i);
const pager = () =>
  vi.fn(async (from: number, to: number) => ({ data: table.slice(from, to + 1), error: null }));

describe('fetchAllPages', () => {
  it('reads every row past the 1,000-row limit', async () => {
    const fetchPage = pager();
    const rows = await fetchAllPages(fetchPage);
    expect(rows).toEqual(table);
    expect(fetchPage.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('asks once more when the last page is exactly full', async () => {
    const fetchPage = vi.fn(async (from: number, to: number) => ({ data: table.slice(0, 2000).slice(from, to + 1), error: null }));
    const rows = await fetchAllPages(fetchPage);
    expect(rows).toHaveLength(2000);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('returns an empty list for no rows or null data', async () => {
    expect(await fetchAllPages(async () => ({ data: null, error: null }))).toEqual([]);
  });

  it('throws the error from any page', async () => {
    const boom = new Error('boom');
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ data: table.slice(0, 2), error: null })
      .mockResolvedValueOnce({ data: null, error: boom });
    await expect(fetchAllPages(fetchPage, 2)).rejects.toBe(boom);
  });
});
