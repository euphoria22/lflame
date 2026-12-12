import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../../lib/wholesale/auth"
import { attachFile, removeReceipt } from "../../../../../../../lib/wholesale/dropship"

/** Заменить свой чек другим файлом (пока оплата не подтверждена); магазину — новый файл в Telegram */
export async function PUT(req: AuthenticatedMedusaRequest<{ data?: string; name?: string }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { id, fid } = req.params as { id: string; fid: string }
  await attachFile(req.scope, id, req.body ?? {}, p.company, { kind: "receipt", partnerId: p.id, notify: true, replace: fid })
  res.json({ ok: true })
}

/** Удалить свой чек (пока оплата не подтверждена) */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { id, fid } = req.params as { id: string; fid: string }
  await removeReceipt(req.scope, id, fid, p.company, p.id)
  res.json({ ok: true })
}
