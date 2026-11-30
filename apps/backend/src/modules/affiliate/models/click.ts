import { model } from "@medusajs/framework/utils"

/** Переходы по ссылке партнёра: по дням и подписи ссылки (sub — «insta», «tg-пост» и т. п.) */
const AffiliateClick = model.define("affiliate_click", {
  id: model.id({ prefix: "afc" }).primaryKey(),
  partner_id: model.text(),
  day: model.text(),
  sub: model.text().default(""),
  clicks: model.number().default(0),
}).indexes([{ on: ["partner_id", "day", "sub"], unique: true }])

export default AffiliateClick
