import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../../lib/wholesale/core"
import { cleanTerms } from "../../../../../lib/wholesale/terms"

type Body = { name?: string; is_default?: boolean; rules?: unknown }

/** Изменить шаблон: название, правила, сделать шаблоном по умолчанию */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const svc = ws(req.scope)
  const [cur] = await svc.listWholesaleTermsTemplates({ id })
  if (!cur) { res.status(404).json({ message: "Шаблон не найден" }); return }
  const b = req.body ?? {}
  const patch: Record<string, unknown> = {}
  if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 120)
  if (b.rules !== undefined) patch.rules = cleanTerms(b.rules)
  if (b.is_default === true && !cur.is_default) {
    for (const t of await svc.listWholesaleTermsTemplates({ is_default: true })) await svc.updateWholesaleTermsTemplates({ id: t.id, is_default: false })
    patch.is_default = true
  }
  res.json({ template: await svc.updateWholesaleTermsTemplates({ id, ...patch }) })
}

/** Удалить шаблон: его партнёры переходят на шаблон по умолчанию */
export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const svc = ws(req.scope)
  const [cur] = await svc.listWholesaleTermsTemplates({ id })
  if (!cur) { res.status(404).json({ message: "Шаблон не найден" }); return }
  if (cur.is_default && (await svc.listWholesaleTermsTemplates({}, { take: 2 })).length > 1) { res.status(400).json({ message: "Сначала сделайте шаблоном по умолчанию другой" }); return }
  for (const p of await svc.listWholesalePartners({ terms_template_id: id } as never, { take: 5000, select: ["id"] })) await svc.updateWholesalePartners({ id: p.id, terms_template_id: null })
  await svc.deleteWholesaleTermsTemplates(id)
  res.json({ ok: true })
}
