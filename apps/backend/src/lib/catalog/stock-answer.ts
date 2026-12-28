export type StockLine = { variant_id: string | null; quantity: number; product_title?: string | null; variant_title?: string | null; title?: string | null }

/**
 * Ответ проверки остатка перед оплатой (ТЗ, п. 4.3). checked — какие размеры проверены: витрина сверяет их
 * с корзиной и пускает к оплате, только если проверены все. Размер удалён с сайта — его нет в наличии.
 */
export function stockAnswer(items: StockLine[], stock: Map<string, number>) {
  const need = new Map<string, number>()
  for (const i of items) if (i.variant_id) need.set(i.variant_id, (need.get(i.variant_id) ?? 0) + Number(i.quantity || 0))
  const left = (i: StockLine) => (i.variant_id ? stock.get(i.variant_id) ?? 0 : 0)
  const short = items
    .filter((i) => !i.variant_id || left(i) < (need.get(i.variant_id) ?? 0))
    .map((i) => ({ variant_id: i.variant_id, title: i.product_title ?? i.title ?? "", size: i.variant_title ?? "", available: left(i), quantity: i.quantity }))
  return { ok: items.length > 0 && !short.length, checked: [...need.keys()], short }
}
