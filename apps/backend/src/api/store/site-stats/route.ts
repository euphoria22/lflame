import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { collect, CollectInput } from "../../../lib/site-stats/collect"

/** События посещаемости с витрины (её сервер уже определил устройство и номер посетителя) */
export async function POST(req: MedusaRequest<CollectInput>, res: MedusaResponse) {
  const ok = await collect(req.scope, req.body as CollectInput).catch(() => false)
  res.json({ ok })
}
