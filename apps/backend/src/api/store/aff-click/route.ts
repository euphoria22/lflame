import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getSettings, trackClick } from "../../../lib/affiliate/core"

/** Переход по ссылке партнёра (вызывает сайт): считаем клик, отвечаем, сколько дней помнить партнёра */
export async function POST(req: MedusaRequest<{ code?: string; sub?: string }>, res: MedusaResponse) {
  const p = await trackClick(req.scope, String(req.body?.code ?? ""), String(req.body?.sub ?? ""))
  if (!p) { res.status(404).json({ ok: false }); return }
  res.json({ ok: true, code: p.code, cookie_days: (await getSettings(req.scope)).cookie_days })
}
