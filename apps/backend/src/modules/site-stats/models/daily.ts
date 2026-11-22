import { model } from "@medusajs/framework/utils"

/** Страницы по дням: просмотры и входы (первая страница визита) */
export const SitePageDaily = model.define("site_page_daily", {
  id: model.id({ prefix: "spd" }).primaryKey(),
  day: model.text().index(),
  path: model.text(),
  views: model.number().default(0),
  entries: model.number().default(0),
})

/** Товары по дням: просмотры карточки и добавления в корзину */
export const SiteProductDaily = model.define("site_product_daily", {
  id: model.id({ prefix: "sprd" }).primaryKey(),
  day: model.text().index(),
  handle: model.text(),
  views: model.number().default(0),
  carts: model.number().default(0),
})

/** Поиск по сайту по дням */
export const SiteSearchDaily = model.define("site_search_daily", {
  id: model.id({ prefix: "ssd" }).primaryKey(),
  day: model.text().index(),
  query: model.text(),
  count: model.number().default(0),
})
