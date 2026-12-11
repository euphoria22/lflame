import { MedusaContainer } from "@medusajs/framework/types"

import { activeCampaignInfo } from "../campaign"
import { activeAutoPromos, autoPrice, AutoPromo, promoProducts } from "../promotions/auto-price"
import { loadWholesaleBase } from "./catalog"
import { PartnerRow } from "./core"

/**
 * «Цена на сайте» для распродажи в депозит (ТЗ, п. 9.10): цена размера сейчас (в акцию — цена акции),
 * с автоматическими скидками «Промоакций» и — если у партнёра включено «с секретным промокодом» (по умолчанию да) —
 * с ценой по секретному промокоду активной распродажи («Акции → Распродажа», цены из таблицы).
 * discounted — товар сейчас со скидкой на сайте (акция, автоматическая скидка или цена по секретному промокоду):
 * такие товары в форме заказа по умолчанию идут «в депозит», остальные — обычной продажей.
 */
export type SitePrice = { site: number; base: number; discounted: boolean; promo: string | null }

/** Секретный промокод активной распродажи, если партнёру он учитывается; иначе null */
export async function salePromoCode(container: MedusaContainer, partner: Pick<PartnerRow, "sale_own_promo">): Promise<string | null> {
  if (partner.sale_own_promo === false) return null
  const info = await activeCampaignInfo(container).catch(() => null)
  return info?.settings.promo_code || null
}

export async function sitePrices(container: MedusaContainer, partner: Pick<PartnerRow, "sale_own_promo">, variantIds: string[]): Promise<Map<string, SitePrice>> {
  const ids = new Set(variantIds)
  const base = await loadWholesaleBase(container)
  const hits = base.flatMap((p) => p.variants.filter((v) => ids.has(v.id)).map((v) => ({ p, v })))
  const out = new Map<string, SitePrice>()
  if (!hits.length) return out
  const [auto, info, products] = await Promise.all([
    activeAutoPromos(container).catch(() => [] as AutoPromo[]),
    partner.sale_own_promo === false ? Promise.resolve(null) : activeCampaignInfo(container).catch(() => null),
    promoProducts(container, [...new Set(hits.map((h) => h.p.id))]),
  ])
  const code = info?.settings.promo_code || null
  for (const { p, v } of hits) {
    const list = v.site || v.retail
    const prod = products.get(p.id)
    const a = prod ? autoPrice(list, prod, auto) : null
    const withAuto = a?.price ?? list
    // Секретный промокод распродажи: цена из таблицы по этому размеру, если она ниже
    const secret = code ? info!.promo.get(v.id) ?? null : null
    const site = secret !== null && secret < withAuto ? secret : withAuto
    const discounted = site < v.retail || withAuto < v.retail || (v.compare_at ?? 0) > list
    out.set(v.id, { site, base: withAuto, discounted, promo: site < withAuto ? code : null })
  }
  return out
}
