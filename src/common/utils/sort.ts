import { Prisma } from '@prisma/client';

/** 每個可排序欄位對應的 Prisma orderBy 寫法（關聯欄位要寫成巢狀物件） */
export type AdminSortFields<T> = Record<string, (order: Prisma.SortOrder) => T>;

/**
 * 後台列表排序：?sortBy=<欄位>&sortOrder=asc|desc
 *
 * fields 是允許排序的欄位清單，必須包含 createdAt 與 id。
 * sortBy 沒給或不在清單內，就用 createdAt 新到舊（加排序前的預設順序）。
 * 非 id 排序時補上 id 當第二排序，同值資料在分頁之間的順序才固定。
 */
export function adminOrderBy<T>(
  fields: AdminSortFields<T>,
  sortBy?: string,
  sortOrder?: string,
): T[] {
  const isAllowed =
    !!sortBy && Object.prototype.hasOwnProperty.call(fields, sortBy);
  const field = isAllowed ? sortBy : 'createdAt';
  const order: Prisma.SortOrder =
    isAllowed && sortOrder === 'asc' ? 'asc' : 'desc';

  const primary = fields[field](order);
  return field === 'id' ? [primary] : [primary, fields.id('asc')];
}
