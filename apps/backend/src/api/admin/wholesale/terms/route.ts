import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../lib/wholesale/core"
import { cleanTerms, listTemplates } from "../../../../lib/wholesale/terms"

type Body = { name?: string; is_default?: boolean; rules?: unknown }

/** Шаблоны условий заказа по брендам и сколько партнёров на каждом */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const [templates, partners] = await Promise.all([listTemplates(req.scope), ws(req.scope).listWholesalePartners({}, { take: 5000, select: ["id", "terms_template_id"] })])
  const used: Record<string, number> = {}
  for (const p of partners as unknown as { terms_template_id: string | null }[]) { const k = p.terms_template_id || "default"; used[k] = (used[k] ?? 0) + 1 }
  res.json({ templates, used })
}

export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const b = req.body ?? {}
  const name = (b.name ?? "").trim().slice(0, 120)
  if (!name) { res.status(400).json({ message: "Назовите шаблон" }); return }
  const svc = ws(req.scope)
  const first = !(await svc.listWholesaleTermsTemplates({}, { take: 1 })).length
  const is_default = b.is_default === true || first
  if (is_default) for (const t of await svc.listWholesaleTermsTemplates({ is_default: true })) await svc.updateWholesaleTermsTemplates({ id: t.id, is_default: false })
  const t = await svc.createWholesaleTermsTemplates({ name, is_default, rules: cleanTerms(b.rules) as never })
  res.json({ template: t })
}
