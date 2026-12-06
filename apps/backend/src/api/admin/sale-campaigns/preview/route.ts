import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { cleanSettings, CampaignSettings, parseSaleXlsx, planCampaign, SaleRow } from "../../../../lib/campaign"

/**
 * Проверка без изменений на сайте: что найдено, что нет, примеры цен с учётом настроек.
 * Первый раз — data (файл), дальше — rows (их возвращает первый ответ), чтобы не грузить файл заново.
 */
export async function POST(req: MedusaRequest<{ data?: string; rows?: SaleRow[]; settings?: Partial<CampaignSettings> }>, res: MedusaResponse) {
  const b = req.body ?? {}
  const rows = Array.isArray(b.rows) ? b.rows : b.data ? await parseSaleXlsx(Buffer.from(b.data.replace(/^data:[^,]*,/, ""), "base64")) : []
  if (!rows.length) { res.status(400).json({ message: "В таблице нет листов со столбцами «Модель», «Цена сейчас», «Цена со скидкой»" }); return }
  const plan = await planCampaign(req.scope, rows, cleanSettings(b.settings))
  const avg = plan.items.length ? Math.round((plan.items.reduce((a, i) => a + (1 - i.new_price / i.old_price), 0) / plan.items.length) * 100) : 0
  res.json({
    rows: b.rows ? undefined : rows, count: plan.rows, products: plan.products, variants: plan.items.length, same: plan.same, avg_discount: avg, brands: plan.brands,
    unmatched: plan.unmatched.map((u) => `${u.brand}: ${u.title}`),
    sample: plan.items.filter((_, i) => i % Math.max(1, Math.floor(plan.items.length / 15)) === 0).slice(0, 15).map((i) => ({ title: i.title, old: i.old_price, price: i.new_price })),
  })
}
