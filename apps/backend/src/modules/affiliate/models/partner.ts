import { model } from "@medusajs/framework/utils"

/**
 * Партнёрская программа (как Admitad, но своя): блогеры и сайты приводят покупателей по ссылке или промокоду
 * и получают процент с оплаченных заказов. status: pending — заявка, approved — работает, rejected, blocked.
 */
const AffiliatePartner = model.define("affiliate_partner", {
  id: model.id({ prefix: "afp" }).primaryKey(),
  email: model.text().unique(),
  name: model.text(),
  phone: model.text().nullable(),
  links: model.text().nullable(),
  about: model.text().nullable(),
  status: model.enum(["pending", "approved", "rejected", "blocked"]).default("pending"),
  /** Код в ссылке laflamme.ru/r/<code> — латиница, цифры, дефис */
  code: model.text().unique(),
  /** Личный промокод (скидка покупателю) — заглавными */
  promo_code: model.text().unique().nullable(),
  /** Своя ставка, % (пусто — по настройкам программы) */
  rate: model.float().nullable(),
  outlet_rate: model.float().nullable(),
  /** Реквизиты для выплат: самозанятый/ИП, ИНН, карта или счёт */
  payout_details: model.text().nullable(),
  manager_note: model.text().nullable(),
  approved_at: model.dateTime().nullable(),
})

export default AffiliatePartner
