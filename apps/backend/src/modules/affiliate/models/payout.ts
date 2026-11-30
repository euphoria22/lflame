import { model } from "@medusajs/framework/utils"

/** Выплата партнёру: requested — запросил, paid — выплачено */
const AffiliatePayout = model.define("affiliate_payout", {
  id: model.id({ prefix: "afo" }).primaryKey(),
  partner_id: model.text().index(),
  amount: model.float(),
  status: model.enum(["requested", "paid", "canceled"]).default("requested"),
  details: model.text().nullable(),
  note: model.text().nullable(),
  paid_at: model.dateTime().nullable(),
})

export default AffiliatePayout
