import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { esc, sendTelegram } from "../../../../lib/notify/telegram"
import { customerEmail, publicAffiliate } from "../../../../lib/affiliate/auth"
import { af, freeCode, getSettings, partnerByEmail, PartnerRow } from "../../../../lib/affiliate/core"

type Body = { name?: string; phone?: string; links?: string; about?: string }
const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "")

/** Заявка в партнёрскую программу: на проверку (Telegram + админка) */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  if (!(await getSettings(req.scope)).enabled) { res.status(404).json({ message: "Партнёрская программа сейчас не работает" }); return }
  const email = await customerEmail(req)
  const b = req.body ?? {}
  const data = { name: text(b.name, 120), phone: text(b.phone, 40) || null, links: text(b.links, 1000) || null, about: text(b.about, 2000) || null }
  if (!data.name || !data.links) { res.status(400).json({ message: "Укажите имя и где вы будете рассказывать о нас (ссылки)" }); return }
  const cur = await partnerByEmail(req.scope, email)
  if (cur && cur.status !== "rejected") { res.json({ partner: publicAffiliate(cur) }); return }
  const p = (cur
    ? await af(req.scope).updateAffiliatePartners({ id: cur.id, ...data, status: "pending" })
    : await af(req.scope).createAffiliatePartners({ email, ...data, code: await freeCode(req.scope, data.name), status: "pending" })) as unknown as PartnerRow
  const admin = `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/affiliate`
  await sendTelegram([`<b>Заявка в партнёрскую программу</b>`, esc(data.name), esc(data.links ?? ""), data.about ? esc(data.about.slice(0, 300)) : null, `<a href="${admin}">Открыть в админке</a>`].filter(Boolean).join("\n"), req.scope.resolve(ContainerRegistrationKeys.LOGGER))
  res.json({ partner: publicAffiliate(p) })
}
