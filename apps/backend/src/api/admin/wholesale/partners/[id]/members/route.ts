import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { addMember, membersOf } from "../../../../../../lib/wholesale/members"

/** Сотрудники партнёра */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ members: await membersOf(req.scope, (req.params as { id: string }).id) })
}

export async function POST(req: MedusaRequest<{ email?: string; name?: string }>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  await addMember(req.scope, id, req.body ?? {})
  res.json({ members: await membersOf(req.scope, id) })
}
