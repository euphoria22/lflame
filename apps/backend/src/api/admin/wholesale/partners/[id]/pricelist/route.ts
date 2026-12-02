import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PartnerRow, ws } from "../../../../../../lib/wholesale/core"
import { feedToken } from "../../../../../../lib/wholesale/dropship"
import { buildPriceList, priceListXlsx } from "../../../../../../lib/wholesale/pricelist"

/** Прайс партнёра: ?format=xlsx — файл Excel, иначе ссылка на страницу с прайсом (её можно отправить партнёру) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const [p] = (await ws(req.scope).listWholesalePartners({ id: (req.params as { id: string }).id })) as unknown as PartnerRow[]
  if (!p) { res.status(404).json({ message: "Партнёр не найден" }); return }
  if ((req.query as { format?: string }).format === "xlsx") {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`Прайс ${p.company} ${new Date().toLocaleDateString("ru-RU")}.xlsx`)}`)
    res.send(await priceListXlsx(await buildPriceList(req.scope, p)))
    return
  }
  const site = new URL(process.env.STOREFRONT_URL || "http://localhost:8000")
  site.hostname = `b2b.${site.hostname.replace(/^www\./, "")}`
  res.json({ url: `${site.origin}/price/${await feedToken(req.scope, p)}` })
}
