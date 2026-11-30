import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PartnerRow, ws } from "../../../../../../lib/wholesale/core"
import { closeSettlement, settlement, settlementsOf } from "../../../../../../lib/wholesale/settlement"

const day = (s: unknown) => {
  const d = typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date()
  return Number.isNaN(d.getTime()) ? new Date() : d
}

/** Взаиморасчёт с партнёром по дроп-заказам: ?to=ГГГГ-ММ-ДД — отправленные по эту дату и ещё не закрытые */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  res.json({ ...(await settlement(req.scope, id, day((req.query as { to?: string }).to))), history: await settlementsOf(req.scope, id) })
}

/** Провести взаимозачёт по выбранным заказам */
export async function POST(req: MedusaRequest<{ to?: string; order_ids?: string[] }>, res: MedusaResponse) {
  const [p] = (await ws(req.scope).listWholesalePartners({ id: (req.params as { id: string }).id })) as unknown as PartnerRow[]
  if (!p) { res.status(404).json({ message: "Партнёр не найден" }); return }
  res.json(await closeSettlement(req.scope, p, day(req.body?.to), Array.isArray(req.body?.order_ids) ? req.body!.order_ids! : [], "Менеджер"))
}
