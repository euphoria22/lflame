import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { isValidEmail } from "../notify/email-check"
import { sendMail } from "../notify/mailer"
import { layout, site } from "../notify/templates"
import { ws } from "./core"

/** Сотрудники юрлица партнёра: входят по коду на свою почту в тот же кабинет */
export async function membersOf(container: MedusaContainer, partnerId: string) {
  const rows = await ws(container).listWholesaleMembers({ partner_id: partnerId }, { take: 200, order: { created_at: "ASC" } })
  return rows.map((m) => ({ id: m.id, email: m.email, name: m.name, created_at: m.created_at }))
}

export async function addMember(container: MedusaContainer, partnerId: string, b: { email?: string; name?: string }) {
  const email = String(b.email ?? "").trim().toLowerCase()
  if (!isValidEmail(email)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Проверьте почту сотрудника")
  const [asPartner] = await ws(container).listWholesalePartners({ email })
  if (asPartner) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, asPartner.id === partnerId ? "Это почта владельца кабинета" : "Эта почта уже привязана к другому партнёру")
  const [asMember] = await ws(container).listWholesaleMembers({ email })
  if (asMember) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, asMember.partner_id === partnerId ? "Этот сотрудник уже добавлен" : "Эта почта уже привязана к другому партнёру")
  if ((await ws(container).listWholesaleMembers({ partner_id: partnerId })).length >= 30) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Не больше 30 сотрудников")
  const name = String(b.name ?? "").trim().slice(0, 120) || null
  await ws(container).createWholesaleMembers({ partner_id: partnerId, email, name })
  // Письмо сотруднику: куда заходить и как
  const [p] = await ws(container).listWholesalePartners({ id: partnerId })
  const url = process.env.B2B_URL || site().replace("://", "://b2b.")
  await sendMail({
    to: email,
    subject: `Доступ к кабинету ${p?.company ?? "партнёра"} в Laflamme`,
    text: `Здравствуйте${name ? `, ${name}` : ""}!\n\nВас добавили сотрудником ${p?.company ?? ""} в кабинет партнёра Laflamme: ${url}\nВход — по коду на эту почту.`,
    html: layout({
      preheader: "Вход по коду на эту почту",
      title: "Доступ к кабинету партнёра",
      body: `Здравствуйте${name ? `, ${name}` : ""}!<br><br>Вас добавили сотрудником ${p?.company ?? ""} в кабинет партнёра Laflamme. Вход — по коду на эту почту.`,
      button: { label: "Открыть кабинет", url },
    }),
  }).catch(() => null)
}

export async function removeMember(container: MedusaContainer, partnerId: string, memberId: string) {
  const [m] = await ws(container).listWholesaleMembers({ id: memberId, partner_id: partnerId })
  if (!m) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Сотрудник не найден")
  await ws(container).deleteWholesaleMembers(m.id)
}
