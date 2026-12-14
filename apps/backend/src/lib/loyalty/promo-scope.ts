import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { activeCampaignInfo } from "../campaign"
import { isPreorderVariant } from "../catalog/preorder"

/**
 * На какие товары действуют промокоды и акции (ТЗ, п. 6.7, «Совмещение скидок»):
 * не на предзаказ и не на товар, который уже продаётся со скидкой (есть «цена до скидки»).
 * Исключение — товары идущей распродажи, если в её настройках промокоды разрешены.
 * Скидки Laflamme Club это не касается: она суммируется с уценкой по своим правилам.
 */
export type PromoBlock = "preorder" | "sale" | null

type Variant = {
  id: string
  metadata?: Record<string, unknown> | null
  prices?: { amount: unknown; currency_code: string }[] | null
  product?: { id?: string; metadata?: Record<string, unknown> | null; discountable?: boolean | null } | null
}

export function promoBlock(v: Variant, currency: string, camp: { id: string; settings: { promo_codes: boolean } } | null): PromoBlock {
  if (isPreorderVariant(v.product?.metadata, v.id)) return "preorder"
  const price = Number(v.prices?.find((p) => p.currency_code === currency)?.amount ?? 0)
  const compareAt = Number(v.metadata?.compare_at_price ?? 0)
  const inCamp = Boolean(camp && v.metadata?.campaign_id === camp.id)
  if (compareAt > price && price > 0 && !(inCamp && camp!.settings.promo_codes)) return "sale"
  return null
}

/**
 * Отметить строки корзины «скидки не действуют» (is_discountable) для предзаказа и товаров со скидкой —
 * тогда промокоды и автоматические акции Medusa их пропускают. Возвращает, изменилось ли что-то, и что заблокировано.
 */
export async function syncPromoScope(c: MedusaContainer, cartId: string): Promise<{ changed: boolean; blocked: PromoBlock[] }> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "currency_code", "items.id", "items.variant_id", "items.is_discountable"],
    filters: { id: cartId },
  })
  const cart = data[0] as unknown as { currency_code: string; items?: { id: string; variant_id: string | null; is_discountable: boolean }[] } | undefined
  if (!cart?.items?.length) return { changed: false, blocked: [] }
  const ids = cart.items.map((i) => i.variant_id).filter(Boolean) as string[]
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: ["id", "metadata", "prices.amount", "prices.currency_code", "product.id", "product.metadata", "product.discountable"],
    filters: { id: ids },
  })
  const byId = new Map((variants as unknown as Variant[]).map((v) => [v.id, v]))
  const camp = await activeCampaignInfo(c)
  const updates: { id: string; is_discountable: boolean }[] = []
  const blocked: PromoBlock[] = []
  for (const item of cart.items) {
    const v = item.variant_id ? byId.get(item.variant_id) : undefined
    if (!v) continue
    const block = promoBlock(v, cart.currency_code, camp)
    blocked.push(block)
    const want = v.product?.discountable !== false && !block
    if (Boolean(item.is_discountable) !== want) updates.push({ id: item.id, is_discountable: want })
  }
  for (const u of updates) await c.resolve(Modules.CART).updateLineItems(u.id, { is_discountable: u.is_discountable })
  return { changed: updates.length > 0, blocked }
}
