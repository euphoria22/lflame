import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PartnerRow, ws } from "../../../../lib/wholesale/core"
import { buildPriceList, priceListXlsx } from "../../../../lib/wholesale/pricelist"

/**
 * Прайс партнёра по его секретной ссылке (та же, что у фида): JSON для страницы или ?format=xlsx — Excel.
 * Работает, пока партнёр одобрен; «Новая ссылка» в кабинете отключает старую.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const token = String((req.params as { token: string }).token ?? "")
  const [p] = token.length >= 20 ? ((await ws(req.scope).listWholesalePartners({ feed_token: token })) as unknown as PartnerRow[]) : []
  if (!p || p.status !== "approved") { res.status(404).json({ message: "Ссылка не действует" }); return }
  const list = await buildPriceList(req.scope, p)
  res.setHeader("Cache-Control", "private, no-store")
  if ((req.query as { format?: string }).format === "xlsx") {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`Прайс Laflamme ${new Date().toLocaleDateString("ru-RU")}.xlsx`)}`)
    res.send(await priceListXlsx(list))
    return
  }
  res.json({ list })
}
