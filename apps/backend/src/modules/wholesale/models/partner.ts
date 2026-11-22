import { model } from "@medusajs/framework/utils"

/**
 * Оптовый партнёр. Вход — тем же кодом на почту, что и у покупателей; доступ к оптовому разделу — после одобрения в админке.
 * status: pending — заявка на проверке, approved — работает, rejected — отказ, blocked — доступ закрыт.
 */
const WholesalePartner = model.define("wholesale_partner", {
  id: model.id({ prefix: "wp" }).primaryKey(),
  email: model.text().unique(),
  company: model.text(),
  inn: model.text().nullable(),
  contact_name: model.text(),
  phone: model.text(),
  city: model.text(),
  links: model.text().nullable(),
  about: model.text().nullable(),
  status: model.enum(["pending", "approved", "rejected", "blocked"]).default("pending"),
  manager_note: model.text().nullable(),
  approved_at: model.dateTime().nullable(),
  /** Контрагент в МоёмСкладе (создаётся при первой одобренной заявке) */
  ms_counterparty_id: model.text().nullable(),
})

export default WholesalePartner
