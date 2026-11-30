import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { resetWholesaleCatalog } from "../../../../lib/wholesale/catalog"
import { ws } from "../../../../lib/wholesale/core"

type Body = { partner_id?: string | null; brand?: string | null; category?: string | null; mode?: "markup_cost" | "discount_retail"; value?: number; scope?: "wholesale" | "dropship" | null; preorder?: boolean }

/** Правила цен: общие (без партнёра) и индивидуальные. ?partner_id= — только правила этого партнёра */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const pid = (req.query as { partner_id?: string }).partner_id
  const rules = await ws(req.scope).listWholesalePriceRules(pid ? { partner_id: pid } : {}, { take: 5000, order: { created_at: "ASC" } })
  res.json({ rules })
}

export function cleanRule(b: Body): { error: string } | { partner_id: string | null; brand: string | null; category: string | null; mode: "markup_cost" | "discount_retail"; value: number; scope: "wholesale" | "dropship" | null; preorder: boolean } {
  const mode = b.mode === "discount_retail" ? "discount_retail" : b.mode === "markup_cost" ? "markup_cost" : null
  const value = Number(b.value)
  if (!mode) return { error: "Выберите: наценка на закупку или скидка от розницы" }
  if (!Number.isFinite(value) || value < 0 || value > (mode === "discount_retail" ? 95 : 1000)) return { error: mode === "discount_retail" ? "Скидка — от 0 до 95%" : "Наценка — от 0 до 1000%" }
  return { partner_id: b.partner_id || null, brand: b.brand?.trim() || null, category: b.category?.trim() || null, mode, value: Math.round(value * 100) / 100, scope: b.scope === "wholesale" || b.scope === "dropship" ? b.scope : null, preorder: b.preorder === true }
}

export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const r = cleanRule(req.body ?? {})
  if ("error" in r) { res.status(400).json({ message: r.error }); return }
  // Одно правило на сочетание «партнёр + опт/дроп + предзаказ + бренд + категория»: повтор заменяет старое
  const [dup] = await ws(req.scope).listWholesalePriceRules({ partner_id: r.partner_id, brand: r.brand, category: r.category, scope: r.scope, preorder: r.preorder })
  const rule = dup ? await ws(req.scope).updateWholesalePriceRules({ id: dup.id, mode: r.mode, value: r.value }) : await ws(req.scope).createWholesalePriceRules(r)
  resetWholesaleCatalog()
  res.json({ rule })
}
