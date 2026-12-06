import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { cleanSettings, CampaignSettings, parseSaleFile, planCampaign, SaleRow } from "../../../../lib/campaign"

/**
 * Проверка без изменений на сайте: что найдено, что нет, примеры цен с учётом настроек.
 * Первый раз — data (файл), дальше — rows (их возвращает первый ответ), чтобы не грузить файл заново.
 */
export async function POST(req: MedusaRequest<{ data?: string; rows?: SaleRow[]; settings?: Partial<CampaignSettings> }>, res: MedusaResponse) {
  const b = req.body ?? {}
  const file = !Array.isArray(b.rows) && b.data ? await parseSaleFile(Buffer.from(b.data.replace(/^data:[^,]*,/, ""), "base64")) : null
  const rows = Array.isArray(b.rows) ? b.rows : file?.rows ?? []
  if (!rows.length) { res.status(400).json({ message: "В таблице нет листов со столбцами «Модель», «Цена сейчас», «Цена со скидкой»" }); return }
  // Первый просмотр файла: скидки брендов — из таблицы (лист «Параметры»), если в настройках их ещё нет
  const settings = cleanSettings(file && !Object.keys(b.settings?.brand_pct ?? {}).length ? { ...b.settings, brand_pct: file.brandPct } : b.settings)
  const plan = await planCampaign(req.scope, rows, settings)
  const promo = plan.items.filter((i) => i.promo_price !== null)
  const avg = plan.items.length ? Math.round((plan.items.reduce((a, i) => a + (1 - i.new_price / i.old_price), 0) / plan.items.length) * 100) : 0
  res.json({
    rows: b.rows ? undefined : rows, brand_pct: file ? settings.brand_pct : undefined, count: plan.rows,
    // Секретная акция: сколько размеров дешевле в каталоге и сколько ещё дешевле по промокоду
    public_variants: plan.items.filter((i) => i.new_price < i.old_price).length, promo_variants: promo.length,
    avg_promo: promo.length ? Math.round((promo.reduce((a, i) => a + (1 - i.promo_price! / i.old_price), 0) / promo.length) * 100) : 0, products: plan.products, variants: plan.items.length, same: plan.same, avg_discount: avg, brands: plan.brands,
    unmatched: plan.unmatched.map((u) => `${u.brand}: ${u.title}`),
    skipped: plan.skipped, brand_only: plan.brand_only, capped: plan.capped, banned: plan.banned,
    sample: plan.items.filter((_, i) => i % Math.max(1, Math.floor(plan.items.length / 15)) === 0).slice(0, 15).map((i) => ({ title: i.title, old: i.old_price, price: i.new_price, promo: i.promo_price })),
  })
}
