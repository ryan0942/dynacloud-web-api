/** 列表 API 沒給 limit（或不合法）時的每頁筆數 */
export const DEFAULT_PAGE_LIMIT = 25;

/**
 * 列表 API 每頁最多幾筆，避免 ?limit=100000 一次撈出整張表。
 * 前台「載入更多」超過 100 筆時會分批要（dynacloud-front 的 lib/fetcher/paginate.ts）
 */
export const MAX_PAGE_LIMIT = 100;

/** 解析 query 的 limit：沒給或 <= 0 用預設值，超過上限就用上限 */
export function pageLimit(limit?: number): number {
  if (!limit || limit <= 0) return DEFAULT_PAGE_LIMIT;
  return Math.min(limit, MAX_PAGE_LIMIT);
}
