import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedAffiliate } from "../../../../lib/affiliate/auth"
import { summary } from "../../../../lib/affiliate/core"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Статистика партнёра за период (по умолчанию 30 дней): переходы, заказы, продажи, заработок, по дням и по подписям ссылок */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedAffiliate(req)
  const q = req.query as { from?: string; to?: string }
  res.json(await summary(req.scope, p.id, DAY.test(q.from ?? "") ? q.from : undefined, DAY.test(q.to ?? "") ? q.to : undefined))
}
