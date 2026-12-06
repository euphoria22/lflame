import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { campaigns, cleanSettings, CampaignSettings, createCampaign, parseSaleXlsx, SaleRow } from "../../../lib/campaign"

/** Акции: список (последние сверху). Строки таблицы не отдаём — только имя файла и их число */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const list = await campaigns(req.scope).listSaleCampaigns({}, { take: 50, order: { created_at: "DESC" } })
  res.json({ campaigns: list.map((c) => {
    const src = (c.source ?? null) as { file?: string | null; rows?: unknown[] } | null
    return { ...c, source: src ? { file: src.file ?? null, rows: src.rows?.length ?? 0 } : null }
  }) })
}

/** Дата из формы: день по Омску (UTC+6); начало — в 00:00, окончание — в 23:59 */
const omsk = (d: string | null | undefined, end: boolean) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T${end ? "23:59" : "00:00"}:00+06:00`) : null)

type Body = { data?: string; rows?: SaleRow[]; file?: string; from?: string; name?: string; starts_at?: string | null; ends_at?: string | null; settings?: Partial<CampaignSettings> }

/**
 * Запустить акцию: таблица (data — base64 xlsx, или rows — уже разобранные строки), название, даты, настройки.
 * from — id прошедшей акции: её сохранённая таблица (и настройки, если новые не переданы).
 */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const b = req.body ?? {}
  let rows: SaleRow[] = []
  let file = b.file?.slice(0, 200) || null
  let settings = b.settings
  if (b.from) {
    const [prev] = await campaigns(req.scope).listSaleCampaigns({ id: b.from })
    const src = (prev?.source ?? null) as { file?: string | null; rows?: SaleRow[] } | null
    if (!src?.rows?.length) { res.status(404).json({ message: "У этой акции нет сохранённой таблицы" }); return }
    rows = src.rows
    file = src.file ?? null
    settings ??= prev!.settings as never
  } else if (Array.isArray(b.rows)) rows = b.rows.slice(0, 20000).map((r) => ({ title: String(r.title), brand: String(r.brand ?? ""), old: Number(r.old), price: Number(r.price) })).filter((r) => r.title && r.old > 0 && r.price > 0)
  else if (b.data) rows = await parseSaleXlsx(Buffer.from(b.data.replace(/^data:[^,]*,/, ""), "base64"))
  if (!rows.length) { res.status(400).json({ message: "Приложите таблицу" }); return }
  const { campaign, plan } = await createCampaign(req.scope, {
    name: b.name ?? "Распродажа", startsAt: omsk(b.starts_at, false), endsAt: omsk(b.ends_at, true), rows, file, settings: cleanSettings(settings),
  })
  res.json({ campaign, products: plan.products, variants: plan.items.length, unmatched: plan.unmatched.length })
}
