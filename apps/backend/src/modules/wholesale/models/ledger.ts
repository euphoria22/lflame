import { model } from "@medusajs/framework/utils"

/**
 * Депозит партнёра на выкуп (услуга выкупа партий для его магазина — не опт на сайте).
 * Пополняется с заказов по распродаже (сумма × множитель партнёра), тратится на выкупы. amount: + пополнение, − списание.
 * kind: sale — с заказа по распродаже (и минус при возврате), buyout — выкуп, adjust — ручная правка.
 */
export const WholesaleDeposit = model.define("wholesale_deposit", {
  id: model.id({ prefix: "wdp" }).primaryKey(),
  partner_id: model.text().index(),
  amount: model.float(),
  kind: model.enum(["sale", "buyout", "adjust"]),
  order_id: model.text().nullable(),
  note: model.text().nullable(),
  who: model.text().nullable(),
})

/** Проведённый взаимозачёт по дроп-заказам: итоги для истории партнёра */
export const WholesaleSettlement = model.define("wholesale_settlement", {
  id: model.id({ prefix: "wst" }).primaryKey(),
  partner_id: model.text().index(),
  period_to: model.text(),
  site_owed: model.float(),
  commission: model.float(),
  net: model.float(),
  orders: model.number(),
  order_ids: model.json().nullable(),
  who: model.text().nullable(),
})

/** Сотрудник партнёра: входит по коду на свою почту и работает в кабинете юрлица */
export const WholesaleMember = model.define("wholesale_member", {
  id: model.id({ prefix: "wm" }).primaryKey(),
  partner_id: model.text().index(),
  email: model.text().unique(),
  name: model.text().nullable(),
})
