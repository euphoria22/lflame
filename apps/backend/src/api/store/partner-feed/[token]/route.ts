import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PartnerRow, ws } from "../../../../lib/wholesale/core"
import { partnerCsv, partnerYml } from "../../../../lib/wholesale/feed"

/**
 * Фид товаров партнёра по секретной ссылке (без входа: его забирает сайт или маркетплейс партнёра).
 * ?format=csv — таблица для Excel, иначе YML. Ссылка работает, пока партнёр одобрен и дропшиппинг включён.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const token = String((req.params as { token: string }).token ?? "")
  const [p] = token.length >= 20 ? ((await ws(req.scope).listWholesalePartners({ feed_token: token })) as unknown as PartnerRow[]) : []
  if (!p || p.status !== "approved" || !p.dropship) { res.status(404).json({ message: "Ссылка не действует" }); return }
  const csv = (req.query as { format?: string }).format === "csv"
  res.setHeader("Content-Type", csv ? "text/csv; charset=utf-8" : "application/xml; charset=utf-8")
  res.setHeader("Cache-Control", "private, max-age=600")
  res.send(csv ? await partnerCsv(req.scope, p) : await partnerYml(req.scope, p))
}
