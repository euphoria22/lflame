import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { feedToken } from "../../../../../lib/wholesale/dropship"

/** Ссылка на фид: создать или заменить (старая перестаёт работать) */
export async function POST(req: AuthenticatedMedusaRequest<{ renew?: boolean }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship) { res.status(403).json({ message: "Дропшиппинг не подключён" }); return }
  res.json({ feed_token: await feedToken(req.scope, p, Boolean(req.body?.renew)) })
}
