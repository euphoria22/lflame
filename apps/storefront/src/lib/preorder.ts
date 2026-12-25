/**
 * Предзаказ на витрине (ТЗ, п. 2.3 и 7.7). Отметка и дата остаются в карточке и после того, как всё раскупили,
 * поэтому предзаказ показываем, только пока его можно оформить: нет доступных размеров — это обычное «Нет в наличии».
 */
type Sale = { in_stock: boolean; preorder?: boolean; preorder_sizes?: string[]; preorder_date?: string | null; sizes: { size: string; in_stock: boolean }[] }

export function salePreorder<T extends Sale>(p: T, now: number): T & { preorder: boolean; preorder_sizes: string[]; preorder_starts: string | null } {
  const open = new Set(p.sizes.filter((s) => s.in_stock).map((s) => s.size))
  const preorder = Boolean(p.preorder && p.in_stock)
  const preorder_sizes = p.in_stock ? (p.preorder_sizes ?? []).filter((s) => open.has(s)) : []
  return { ...p, preorder, preorder_sizes, preorder_starts: preorder || preorder_sizes.length ? futureDate(p.preorder_date, now) : null }
}

/** Дата поступления для поисковиков: прошедшую и неверную не отдаём. «Сегодня» — по Омску (UTC+6) */
export function futureDate(iso: string | null | undefined, now: number): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso))) return null
  return iso >= new Date(now + 6 * 3600_000).toISOString().slice(0, 10) ? iso : null
}
