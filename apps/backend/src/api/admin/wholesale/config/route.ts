import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getConfig, saveConfig, WholesaleConfigRow } from "../../../../lib/wholesale/core"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ config: await getConfig(req.scope) })
}

export async function POST(req: MedusaRequest<Partial<WholesaleConfigRow>>, res: MedusaResponse) {
  const b = req.body ?? {}
  const n = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined)
  const patch: Partial<WholesaleConfigRow> = {}
  const t = n(b.transfer_pct, 0, 100); if (t !== undefined) patch.transfer_pct = t
  const d = n(b.no_cost_discount_pct, 0, 95); if (d !== undefined) patch.no_cost_discount_pct = d
  const m = n(b.min_order, 0, 100_000_000); if (m !== undefined) patch.min_order = m
  const r = n(b.rounding, 1, 1000); if (r !== undefined) patch.rounding = Math.round(r)
  res.json({ config: await saveConfig(req.scope, patch) })
}
