import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { membersOf, removeMember } from "../../../../../../../lib/wholesale/members"

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  const { id, mid } = req.params as { id: string; mid: string }
  await removeMember(req.scope, id, mid)
  res.json({ members: await membersOf(req.scope, id) })
}
