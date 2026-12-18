/**
 * Supabase's API returns at most 1,000 rows per request. Reading a table with
 * one plain select would silently drop the rest, which for transactions means
 * wrong balances. This reads page after page until a short page comes back.
 *
 * `fetchPage(from, to)` must apply `.range(from, to)` to a query that has a
 * stable order (include a unique column such as `id` as the last sort key).
 */
export type PageResult<T> = { data: T[] | null; error: unknown };

export const DEFAULT_PAGE_SIZE = 1000;
// A hard stop so a broken backend can never loop forever (2,000,000 rows).
const MAX_PAGES = 2000;

export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize: number = DEFAULT_PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * pageSize;
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) return rows;
  }
  throw new Error(`fetchAllPages stopped after ${MAX_PAGES} pages`);
}
