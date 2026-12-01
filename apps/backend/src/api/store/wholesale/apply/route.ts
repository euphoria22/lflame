import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { esc, sendTelegram } from "../../../../lib/notify/telegram"
import { customerEmail } from "../../../../lib/wholesale/auth"
import { getShopSettings } from "../../../../lib/settings/shop-settings"
import { partnerByEmail, publicPartner, ws } from "../../../../lib/wholesale/core"

type Body = { company?: string; inn?: string; contact_name?: string; phone?: string; city?: string; links?: string; about?: string }
const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "")

/** Заявка на оптовое сотрудничество: на проверку менеджеру (Telegram + админка) */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  const email = await customerEmail(req)
  const b = req.body ?? {}
  const data = {
    company: text(b.company, 200), inn: text(b.inn, 12).replace(/\D/g, "") || null, contact_name: text(b.contact_name, 120),
    phone: text(b.phone, 40), city: text(b.city, 100), links: text(b.links, 500) || null, about: text(b.about, 2000) || null,
  }
  if (!data.company || !data.contact_name || !data.phone || !data.city) {
    res.status(400).json({ message: "Заполните компанию, имя, телефон и город" })
    return
  }
  if (data.inn && ![10, 12].includes(data.inn.length)) {
    res.status(400).json({ message: "ИНН — 10 цифр у организации или 12 у ИП" })
    return
  }
  if (data.phone.replace(/\D/g, "").length < 10) {
    res.status(400).json({ message: "Проверьте телефон" })
    return
  }
  const cur = await partnerByEmail(req.scope, email)
  if (cur && cur.status !== "rejected") {
    res.json({ partner: publicPartner(cur) })
    return
  }
  // Приём заявок выключен в «Настройках сайта»
  if (!(await getShopSettings()).features.b2b_apply) {
    res.status(403).json({ message: "Приём новых заявок сейчас закрыт" })
    return
  }
  const p = cur
    ? await ws(req.scope).updateWholesalePartners({ id: cur.id, ...data, status: "pending" })
    : await ws(req.scope).createWholesalePartners({ email, ...data, status: "pending" })
  const admin = `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/wholesale?tab=partners`
  await sendTelegram([
    "<b>Заявка на опт</b>",
    `${esc(data.company)}${data.inn ? `, ИНН ${esc(data.inn)}` : ""}`,
    `${esc(data.contact_name)}, ${esc(data.phone)}, ${esc(email)}`,
    `Город: ${esc(data.city)}`,
    data.links ? `Ссылки: ${esc(data.links)}` : null,
    data.about ? `О себе: ${esc(data.about.slice(0, 400))}` : null,
    `<a href="${admin}">Проверить в админке</a>`,
  ].filter(Boolean).join("\n"), req.scope.resolve(ContainerRegistrationKeys.LOGGER))
  res.json({ partner: publicPartner(p as never) })
}
