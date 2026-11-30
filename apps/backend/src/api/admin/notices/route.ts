import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { dismissNotice, listNotices } from "../../../lib/catalog/new-flag"

/** Оповещения для админки (например, «Новинка снята у N товаров») */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ notices: await listNotices(req.scope) })
}

/** «Понятно» — убрать оповещение */
export async function POST(req: MedusaRequest<{ id?: string }>, res: MedusaResponse) {
  if (req.body?.id) await dismissNotice(req.scope, String(req.body.id))
  res.json({ notices: await listNotices(req.scope) })
}
