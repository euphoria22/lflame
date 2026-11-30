import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../../lib/wholesale/auth"
import { ws } from "../../../../../../../lib/wholesale/core"
import { getFile } from "../../../../../../../lib/wholesale/dropship"

/** Чек к своему заказу (свой или от магазина) — скачать */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { id, fid } = req.params as { id: string; fid: string }
  const [o] = await ws(req.scope).listWholesaleOrders({ id, partner_id: p.id })
  const f = o ? await getFile(req.scope, id, fid) : null
  if (!f) { res.status(404).json({ message: "Файл не найден" }); return }
  res.json({ name: f.name, mime: f.mime, data: f.data.toString("base64") })
}
