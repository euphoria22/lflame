/**
 * Разделы прав админки (ТЗ, п. 9.3). Раздел — набор адресов API: смотреть (GET) и менять (всё остальное).
 * Адрес относится к разделу с самым длинным подходящим префиксом.
 */

export type Level = "none" | "view" | "edit"

export type Section = { id: string; label: string; hint: string; prefixes: string[] }

export const SECTIONS: Section[] = [
  {
    id: "orders", label: "Заказы", hint: "заказы сайта, отправления, возвраты, оплаты, СДЭК",
    prefixes: ["/admin/orders", "/admin/returns", "/admin/exchanges", "/admin/claims", "/admin/draft-orders", "/admin/order-edits", "/admin/order-changes",
      "/admin/fulfillments", "/admin/payments", "/admin/payment-collections", "/admin/reservations", "/admin/cdek", "/admin/order-delivery", "/admin/order-source", "/admin/order-shipment", "/admin/tbank"],
  },
  {
    id: "products", label: "Товары", hint: "карточки, фото, флажки, бренды, массовое редактирование, отзывы, остатки",
    prefixes: ["/admin/products", "/admin/product-variants", "/admin/product-categories", "/admin/product-tags", "/admin/product-types", "/admin/product-options",
      "/admin/collections", "/admin/inventory-items", "/admin/uploads", "/admin/site-brands", "/admin/site-products", "/admin/product-flags", "/admin/photo-bg",
      "/admin/restock", "/admin/sort", "/admin/bulk", "/admin/product-reviews", "/admin/product-texts"],
  },
  { id: "reports", label: "Аналитика: товары", hint: "мёртвый остаток, продаваемость, ABC, размеры", prefixes: ["/admin/reports"] },
  {
    id: "customers", label: "Клиенты", hint: "покупатели, карточка клиента, сегменты, лояльность, подарочные карты, рассылка",
    prefixes: ["/admin/customers", "/admin/customer-groups", "/admin/customer-card", "/admin/segments", "/admin/loyalty", "/admin/gift-cards", "/admin/newsletter", "/admin/abandoned"],
  },
  {
    id: "promo", label: "Акции и цены", hint: "промокоды, акции, прайс-листы, партнёрская программа",
    prefixes: ["/admin/promotions", "/admin/campaigns", "/admin/price-lists", "/admin/sale-campaigns", "/admin/affiliate"],
  },
  { id: "wholesale", label: "Опт", hint: "партнёры, заявки, дропшиппинг", prefixes: ["/admin/wholesale"] },
  { id: "merch", label: "Шоурум", hint: "план зала, выкладка, задания с фотоотчётом", prefixes: ["/admin/merch"] },
  { id: "hiring", label: "Вакансии", hint: "отклики кандидатов с сайта (личные данные)", prefixes: ["/admin/hiring"] },
  { id: "shifts", label: "График смен", hint: "график продавцов, бот смен", prefixes: ["/admin/shifts"] },
  { id: "stats", label: "Аналитика: продажи и сайт", hint: "заказы сайта, посещаемость, конверсия", prefixes: ["/admin/stats"] },
  { id: "social", label: "Соцсети", hint: "публикации в Telegram и ВКонтакте", prefixes: ["/admin/telegram", "/admin/vk"] },
  { id: "journal", label: "Журнал действий", hint: "кто, когда и что менял в админке (только смотреть)", prefixes: ["/admin/access/log"] },
  { id: "moysklad", label: "МойСклад", hint: "синхронизация, проблемы товаров", prefixes: ["/admin/moysklad"] },
  { id: "recon", label: "Сверка МойСклад", hint: "ошибки учёта в МС: заказы, отгрузки, возвраты, оплаты, себестоимость (только смотреть)", prefixes: ["/admin/moysklad/recon"] },
  {
    id: "settings", label: "Настройки", hint: "магазин, доставка, оплата, налоги, сотрудники, настройки сайта",
    prefixes: ["/admin/stores", "/admin/regions", "/admin/shipping-options", "/admin/shipping-profiles", "/admin/shipping-option-types", "/admin/stock-locations",
      "/admin/fulfillment-sets", "/admin/fulfillment-providers", "/admin/tax-rates", "/admin/tax-regions", "/admin/tax-providers", "/admin/sales-channels",
      "/admin/api-keys", "/admin/users", "/admin/invites", "/admin/site-settings", "/admin/shop-settings", "/admin/return-reasons", "/admin/refund-reasons",
      "/admin/price-preferences", "/admin/currencies", "/admin/notices", "/admin/workflows-executions"],
  },
]

/**
 * Всегда можно: «Главная», «Зарплаты» (там свои права), свой профиль, уведомления; и смотреть справочники,
 * без которых не открываются страницы заказов и товаров (регионы, склады, способы доставки, валюты…).
 */
const ALWAYS = ["/admin/home", "/admin/salary", "/admin/users/me", "/admin/notifications", "/admin/feature-flags", "/admin/views", "/admin/locales", "/admin/access/me"]
const READ_ALWAYS = ["/admin/stores", "/admin/regions", "/admin/shipping-options", "/admin/shipping-profiles", "/admin/shipping-option-types", "/admin/stock-locations",
  "/admin/fulfillment-sets", "/admin/fulfillment-providers", "/admin/sales-channels", "/admin/currencies", "/admin/price-preferences", "/admin/return-reasons",
  "/admin/refund-reasons", "/admin/tax-regions", "/admin/delivery-lookup", "/admin/product-categories", "/admin/product-tags", "/admin/product-types", "/admin/collections", "/admin/users", "/admin/notices"]

const starts = (path: string, p: string) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`)
const longest = (path: string, list: string[]) => list.filter((p) => starts(path, p)).sort((a, b) => b.length - a.length)[0]

export function sectionOf(path: string): Section | null {
  let best: { s: Section; len: number } | null = null
  for (const s of SECTIONS) {
    const p = longest(path, s.prefixes)
    if (p && (!best || p.length > best.len)) best = { s, len: p.length }
  }
  return best?.s ?? null
}

export type Role = { id: string; name: string; sections: Record<string, Level> }

/** Нужен ли доступ, и какой: null — можно всем */
/** POST, которые только читают (запрос с фильтрами в теле) — хватает «смотреть» */
const READ_POST = [/^\/admin\/segments\/run$/]

export function need(method: string, path: string): { section: Section; level: Level } | null {
  if (longest(path, ALWAYS)) return null
  const read = method === "GET" || method === "HEAD" || method === "OPTIONS" || (method === "POST" && READ_POST.some((re) => re.test(path)))
  if (read && longest(path, READ_ALWAYS)) return null
  const section = sectionOf(path)
  if (!section) return null
  return { section, level: read ? "view" : "edit" }
}

export function allowed(role: Role, method: string, path: string): { ok: true } | { ok: false; section: Section; level: Level } {
  const n = need(method, path)
  if (!n) return { ok: true }
  const have = role.sections[n.section.id] ?? "none"
  const ok = have === "edit" || (have === "view" && n.level === "view")
  return ok ? { ok: true } : { ok: false, section: n.section, level: n.level }
}

/** Готовые роли — владелец меняет их в «Сотрудниках и правах» */
export const PRESETS: Role[] = [
  {
    id: "seller", name: "Продавец",
    sections: { orders: "edit", products: "view", reports: "none", customers: "view", promo: "none", wholesale: "none", merch: "edit", shifts: "view", stats: "none", social: "none", moysklad: "none", settings: "none", journal: "none", recon: "none", hiring: "none" },
  },
  {
    id: "backoffice", name: "Бэк-офис",
    sections: { orders: "edit", products: "edit", reports: "view", customers: "edit", promo: "view", wholesale: "edit", merch: "view", shifts: "view", stats: "view", social: "edit", moysklad: "edit", settings: "none", journal: "view", recon: "view", hiring: "edit" },
  },
  {
    id: "photo", name: "Фотограф",
    sections: { orders: "none", products: "edit", reports: "none", customers: "none", promo: "none", wholesale: "none", merch: "view", shifts: "view", stats: "none", social: "edit", moysklad: "view", settings: "none", journal: "none", recon: "none", hiring: "none" },
  },
]
