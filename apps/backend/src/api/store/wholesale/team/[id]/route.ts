import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner, customerEmail } from "../../../../../lib/wholesale/auth"
import { membersOf, removeMember } from "../../../../../lib/wholesale/members"

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if ((await customerEmail(req)) !== p.email.toLowerCase()) { res.status(403).json({ message: "Убирать сотрудников может владелец кабинета" }); return }
  await removeMember(req.scope, p.id, (req.params as { id: string }).id)
  res.json({ members: await membersOf(req.scope, p.id) })
}
