import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { addDeposit, depositOf } from "../../../../../../lib/wholesale/settlement"

/** Депозит партнёра на выкуп: остаток и история */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await depositOf(req.scope, (req.params as { id: string }).id))
}

/** Выкуп (списание) или ручная правка: buyout — сумма выкупа (спишется), adjust — + или − */
export async function POST(req: MedusaRequest<{ kind?: "buyout" | "adjust"; amount?: number; note?: string }>, res: MedusaResponse) {
  const b = req.body ?? {}
  const kind = b.kind === "adjust" ? "adjust" : "buyout"
  const amount = kind === "buyout" ? -Math.abs(Number(b.amount)) : Number(b.amount)
  res.json(await addDeposit(req.scope, (req.params as { id: string }).id, { amount, kind, note: b.note ?? null, who: "Менеджер" }))
}
