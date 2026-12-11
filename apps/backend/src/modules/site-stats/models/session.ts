import { model } from "@medusajs/framework/utils"

/**
 * Визит на сайт (site_session): одна вкладка, пока посетитель не пропадёт на 30 минут.
 * Без персональных данных: номер посетителя случайный (после согласия на cookie) или суточный хеш без IP в базе.
 */
const SiteSession = model.define("site_session", {
  id: model.id({ prefix: "ss" }).primaryKey(),
  /** Номер визита из браузера */
  sid: model.text().unique(),
  visitor_id: model.text().index(),
  /** ГГГГ-ММ-ДД по Москве */
  day: model.text().index(),
  started_at: model.dateTime(),
  last_at: model.dateTime(),
  /** Источник: «Яндекс», «Google», «ВКонтакте», «Прямые заходы»… и тип: search, social, ads, referral, direct, email, messenger */
  source: model.text(),
  channel: model.text(),
  utm_campaign: model.text().nullable(),
  referrer: model.text().nullable(),
  landing: model.text(),
  device: model.text(),
  os: model.text().nullable(),
  browser: model.text().nullable(),
  /** Страна по IP (код ISO: RU, KZ…); сам IP не сохраняется */
  country: model.text().nullable(),
  pageviews: model.number().default(0),
  product_views: model.number().default(0),
  carts: model.number().default(0),
  checkout: model.boolean().default(false),
  order_display_id: model.number().nullable(),
})

export default SiteSession
