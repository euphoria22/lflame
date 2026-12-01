import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getSettings as affiliateSettings, saveSettings as saveAffiliate } from "../../../lib/affiliate/core"
import { revalidateCatalog } from "../../../lib/brands/admin"
import { getShopSettings, saveShopSettings, SiteFeatures } from "../../../lib/settings/shop-settings"

/**
 * «Настройки сайта»: какие разделы включены. Собирает в одном месте выключатели, которые хранятся в разных настройках
 * (разделы сайта, подписка, подарочные карты, Сплит, партнёрская программа).
 */
type Switches = SiteFeatures & { newsletter: boolean; gift_cards: boolean; split: boolean; affiliate: boolean }

async function current(req: MedusaRequest): Promise<{ switches: Switches; split_configured: boolean }> {
  const [s, aff] = await Promise.all([getShopSettings(), affiliateSettings(req.scope)])
  return {
    switches: { ...s.features, newsletter: s.newsletter.enabled, gift_cards: s.gift_cards.enabled, split: s.payments.split, affiliate: aff.enabled },
    // Сплит работает, только если на сервере задан ключ Яндекс Пэй
    split_configured: Boolean(process.env.YANDEX_PAY_API_KEY),
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await current(req))
}

export async function POST(req: MedusaRequest<Partial<Switches>>, res: MedusaResponse) {
  const b = req.body ?? {}
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined)
  const s = await getShopSettings()
  const features = { ...s.features }
  for (const k of ["blog", "outlet", "vk_reviews", "b2b_apply"] as const) { const v = bool(b[k]); if (v !== undefined) features[k] = v }
  await saveShopSettings({
    features,
    newsletter: { ...s.newsletter, enabled: bool(b.newsletter) ?? s.newsletter.enabled },
    gift_cards: { ...s.gift_cards, enabled: bool(b.gift_cards) ?? s.gift_cards.enabled },
    payments: { ...s.payments, split: bool(b.split) ?? s.payments.split },
  })
  if (bool(b.affiliate) !== undefined) await saveAffiliate(req.scope, { enabled: b.affiliate })
  // Меню, подвал, разделы — сразу
  await revalidateCatalog(["settings", "catalog"])
  res.json(await current(req))
}
