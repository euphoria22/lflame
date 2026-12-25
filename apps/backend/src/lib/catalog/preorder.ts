/**
 * Предзаказ по размерам (ТЗ, п. 2.3): флажок «Предзаказ» в карточке (metadata.preorder) и, если отмечены
 * только некоторые размеры, — их список (metadata.preorder_sizes, id вариантов). Список пуст — предзаказ на все размеры.
 * Пример: M пришли раньше срока — снимаем отметку с M, XL остаётся предзаказом.
 */
type Meta = Record<string, unknown> | null | undefined

/** Отмеченные размеры (id вариантов); пусто — все */
export const preorderVariantIds = (meta: Meta): string[] =>
  Array.isArray(meta?.preorder_sizes) ? (meta!.preorder_sizes as unknown[]).filter((x): x is string => typeof x === "string") : []

/** Этот размер — предзаказ */
export function isPreorderVariant(meta: Meta, variantId: string | null | undefined): boolean {
  if (!meta?.preorder) return false
  const ids = preorderVariantIds(meta)
  return !ids.length || (Boolean(variantId) && ids.includes(variantId!))
}

/**
 * Карточка целиком — предзаказ: все размеры в наличии отмечены предзаказом (если в наличии ничего — все размеры).
 * Например, предзаказ только на XL, а обычные M раскупили — карточка становится предзаказом.
 */
export function wholePreorder(meta: Meta, variants: { id: string; in_stock: boolean }[]): boolean {
  if (!meta?.preorder) return false
  if (!preorderVariantIds(meta).length) return true
  const pool = variants.some((v) => v.in_stock) ? variants.filter((v) => v.in_stock) : variants
  return pool.length > 0 && pool.every((v) => isPreorderVariant(meta, v.id))
}

/** Дата поступления, пока она не прошла: устаревшую покупателям и партнёрам не показываем (в карточке она остаётся). «Сегодня» — по Омску (UTC+6) */
export function currentPreorderDate(iso: unknown, now = Date.now()): string | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso))) return null
  return iso >= new Date(now + 6 * 3_600_000).toISOString().slice(0, 10) ? iso : null
}
