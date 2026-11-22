import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { loadWholesaleBase } from "../../../../lib/wholesale/catalog"
import { ws } from "../../../../lib/wholesale/core"

type Body = { partner_id?: string | null; kind?: "brand" | "category" | "product"; value?: string }

/** Скрытое в оптовом кабинете: ?partner_id= — для партнёра, без него — общее. Товары — с названием */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const pid = (req.query as { partner_id?: string }).partner_id || null
  const rows = await ws(req.scope).listWholesaleHiddens({ partner_id: pid }, { take: 10000, order: { created_at: "ASC" } })
  const base = rows.some((r) => r.kind === "product") ? await loadWholesaleBase(req.scope) : []
  const title = new Map(base.map((p) => [p.id, `${p.brand?.name ?? ""} · ${p.title}`]))
  res.json({ hidden: rows.map((r) => ({ id: r.id, kind: r.kind, value: r.value, title: r.kind === "product" ? title.get(r.value) ?? "Товар снят с сайта" : null })) })
}

export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const b = req.body ?? {}
  const kind = b.kind === "brand" || b.kind === "category" || b.kind === "product" ? b.kind : null
  const value = (b.value ?? "").trim().slice(0, 200)
  if (!kind || !value) { res.status(400).json({ message: "Что скрыть?" }); return }
  const partner_id = b.partner_id || null
  const [dup] = await ws(req.scope).listWholesaleHiddens({ partner_id, kind, value })
  res.json({ hidden: dup ?? (await ws(req.scope).createWholesaleHiddens({ partner_id, kind, value })) })
}
