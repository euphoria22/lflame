import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner, customerEmail } from "../../../../lib/wholesale/auth"
import { addMember, membersOf } from "../../../../lib/wholesale/members"

/** Сотрудники юрлица: видят все, добавляет и убирает — владелец кабинета */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  res.json({ owner: { email: p.email, name: p.contact_name }, members: await membersOf(req.scope, p.id), me: await customerEmail(req) })
}

export async function POST(req: AuthenticatedMedusaRequest<{ email?: string; name?: string }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if ((await customerEmail(req)) !== p.email.toLowerCase()) { res.status(403).json({ message: "Добавлять сотрудников может владелец кабинета" }); return }
  await addMember(req.scope, p.id, req.body ?? {})
  res.json({ members: await membersOf(req.scope, p.id) })
}
