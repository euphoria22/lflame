import { MedusaContainer } from "@medusajs/framework/types"

import { activeAutoPromos, autoPrice, AutoPromo, matches, promoByCode, promoProducts } from "../promotions/auto-price"
import { loadWholesaleBase } from "./catalog"
import { PartnerRow } from "./core"

/**
 * «Цена на сайте» для распродажи в депозит (ТЗ, п. 9.10): цена размера сейчас (в акцию — цена акции),
 * с автоматическими скидками «Промоакций» и, если партнёру выбран промокод, — с ним (по условиям промокода).
 * discounted — товар сейчас со скидкой на сайте (акция или автоматическая скидка, без учёта промокода):
 * такие товары в форме заказа по умолчанию идут «в депозит», остальные — обычной продажей.
 */
export type SitePrice = { site: number; base: number; discounted: boolean; promo: string | null }

/** Цена после скидки акции (процент или сумма) */
export const applyPromo = (price: number, p: Pick<AutoPromo, "type" | "value">) =>
  Math.max(0, Math.round(p.type === "percentage" ? price * (1 - Math.min(p.value, 100) / 100) : price - p.value))

export async function sitePrices(container: MedusaContainer, partner: Pick<PartnerRow, "sale_own_promo">, variantIds: string[]): Promise<Map<string, SitePrice>> {
  const ids = new Set(variantIds)
  const base = await loadWholesaleBase(container)
  const hits = base.flatMap((p) => p.variants.filter((v) => ids.has(v.id)).map((v) => ({ p, v })))
  const out = new Map<string, SitePrice>()
  if (!hits.length) return out
  const [auto, code, products] = await Promise.all([
    activeAutoPromos(container).catch(() => [] as AutoPromo[]),
    partner.sale_own_promo ? promoByCode(container, partner.sale_own_promo).catch(() => null) : Promise.resolve(null),
    promoProducts(container, [...new Set(hits.map((h) => h.p.id))]),
  ])
  for (const { p, v } of hits) {
    const list = v.site || v.retail
    const prod = products.get(p.id)
    const a = prod ? autoPrice(list, prod, auto) : null
    const withAuto = a?.price ?? list
    const discounted = withAuto < v.retail || (v.compare_at ?? 0) > list
    // Промокод — поверх цены со скидками, если товар подходит под его условия
    const withCode = code && prod && matches(prod, code) ? applyPromo(withAuto, code) : withAuto
    out.set(v.id, { site: withCode, base: withAuto, discounted, promo: withCode < withAuto ? code!.label : null })
  }
  return out
}
