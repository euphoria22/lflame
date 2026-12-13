/** Оптовый кабинет: типы данных (общие для сервера и браузера) */
export type B2bDropTerms = { payment: "prepay" | "deferred"; days: number; limit: number | null; cdek: boolean; site_deferred: boolean; sale: boolean; deposit?: boolean; deposit_k: number; site_no_commission: boolean; feed: boolean }
/** Деньги дроп-заказа: розница, цена партнёра, комиссия, доставка; due — сколько платит покупатель (обычный) или партнёр (с сайта) */
export type B2bMoney = { retail: number; drop: number; commission: number; delivery: number; due: number; sale_pct: number | null; deposit: number; /** Распродажа со своей ценой */ sale_own?: boolean }
export type B2bPartner = { company: string; inn: string | null; contact_name: string; phone: string; city: string; email: string; status: "pending" | "approved" | "rejected" | "blocked"; owner: boolean; dropship: B2bDropTerms | null }
export type B2bConfig = { transfer_pct: number; min_order: number; brand_terms?: import("./b2b-terms").BrandTerm[] }
/** drop — цена дропшиппинга (есть только у партнёров с дропом) */
/** ask / drop_ask — цена требует уточнения (нет себестоимости): не показываем и не даём заказать */
export type B2bSize = { variant_id: string; size: string; sku: string | null; stock: number; retail: number; /** Цена на сайте сейчас (в акцию — цена акции) */ site?: number; compare_at: number | null; cash: number; transfer: number; ask?: boolean; drop?: number; drop_ask?: boolean; /** Размер под предзаказ (предзаказ не на всю карточку) */ preorder?: boolean }
export type B2bItem = {
  id: string; handle: string; title: string; brand: { handle: string; name: string } | null; category: { handle: string; name: string } | null
  gender: string; color_name: string | null; image: string | null; images_count: number; preorder: boolean; preorder_date: string | null; outlet: boolean
  created_at: string; retail: number; compare_at: number | null; cash: number; transfer: number; ask?: boolean; drop?: number; drop_ask?: boolean; stock: number; sizes: B2bSize[]
}
export type B2bProduct = B2bItem & { images: string[]; description: string | null; specs: string | null }
export type B2bRecipient = { name: string; phone: string; email: string | null; delivery: "pvz" | "door"; city: string; city_code: number | null; pvz_code: string | null; pvz_address: string | null; address: string | null }
export type B2bDropInfo = {
  recipient: B2bRecipient | null; shipping: "own" | "cdek" | null; carrier?: string | null; partner_ref: string | null; delivery_cost: number
  track_number: string | null; track_url: string | null; paid_at: string | null; due_at: string | null; has_label: boolean
  deferred: boolean; from_site: boolean; settled_at: string | null; money: B2bMoney
  /** Партнёр может изменить состав (ещё не отправлен) */
  editable?: boolean
  /** Можно поменять получателя или адрес — пока заказ не передан в доставку */
  recipient_editable?: boolean
}
export type B2bOrder = {
  id: string; number: number; kind: "wholesale" | "dropship"; drop?: B2bDropInfo; receipts: number; receipts_editable?: boolean; fake?: boolean; files: { id: string; by: "partner" | "shop"; name: string; created_at: string }[]; status: string; status_label: string; payment: "cash" | "transfer"; payment_label: string
  comment: string | null; total: number; units: number; created_at: string; updated_at: string
  /** Возвраты: на сколько вернули товара; когда партнёру вернули деньги */
  returned_total: number; refunded_at: string | null
  items: { title: string; brand: string | null; size: string | null; handle: string | null; image: string | null; qty: number; price: number; retail_price: number | null; /** Строка распродажи в депозит */ deposit?: boolean; returned_qty: number }[]
}
/** Строка корзины: цены — для подсказки, итог пересчитывает сервер */
export type B2bLine = { variant_id: string; handle: string; title: string; brand: string | null; size: string; image: string | null; qty: number; stock: number; preorder: boolean; cash: number; transfer: number; retail: number; old?: number | null }
/** Зачёркнутая цена: старая цена на сайте, если её нет — текущая розничная */
export const oldPrice = (x: { compare_at: number | null; retail: number }) => (x.compare_at && x.compare_at > x.retail ? x.compare_at : x.retail)
export type Pay = "cash" | "transfer"

export const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`

/** Раздел «Дроп» в кабинете: условия, неоплаченное, секрет ссылки на фид */
export type B2bDrop = {
  terms: { payment: "prepay" | "deferred"; days: number; limit: number | null; cdek: boolean; site_deferred: boolean; sale: boolean; sale_own?: boolean; sale_own_promo?: string | null; custom: "commission" | "discount" | null; deposit: boolean; deposit_k: number; site_no_commission: boolean }
  /** Остаток депозита на выкуп */
  deposit: number
  debt: { total: number; overdue: number }
  /** Текущий взаиморасчёт: заказы с сайта (вы должны), комиссия по обычным заказам (должны вам), итог */
  settlement: { site_owed: number; commission: number; net: number; orders: number }
  feed_token: string | null
}

/** Строка взаиморасчёта: заказ и деньги по нему */
export type B2bSettlementRow = B2bMoney & { id: string; number: number; partner_ref: string | null; created_at: string; shipped_at: string | null; from_site: boolean; deferred: boolean; recipient: string | null; units: number }
export type B2bDepositEntry = { id: string; amount: number; kind: "sale" | "buyout" | "adjust"; order_number: number | null; note: string | null; created_at: string }
/** Страница «Расчёты» */
export type B2bMoneyPage = {
  current: { to: string; orders: B2bSettlementRow[]; site_owed: number; commission: number; net: number }
  history: { id: string; period_to: string; site_owed: number; commission: number; net: number; orders: number; order_ids: number[] | null; created_at: string }[]
  deposit: { balance: number; entries: B2bDepositEntry[] }
  deposit_k: number; sale: boolean; deposit_enabled: boolean
  /** План распродажи за месяц: продано, план, множитель сейчас и после плана */
  plan?: { total: number; from: number; k: number; k_high: number } | null
}
export type B2bTeam = { owner: { email: string; name: string }; members: { id: string; email: string; name: string | null; created_at: string }[]; me: string }

/** Прайс партнёра (страница по ссылке и Excel): бренды → категории → товары с размерами, остатками и ценами */
export type B2bPriceSize = { size: string; stock: number; cash: number | null; transfer: number | null; drop: number | null; retail: number; preorder?: boolean }
export type B2bPriceProduct = {
  id: string; handle: string; title: string; sku: string | null; color: string | null; image: string | null
  description: string | null; preorder: boolean; preorder_date: string | null; sizes: B2bPriceSize[]
}
export type B2bPriceList = {
  date: string; company: string; dropship: boolean; transfer_pct: number
  brands: { name: string; categories: { name: string; products: B2bPriceProduct[] }[] }[]
}
/** Итоги поиска дроп-заказов: сколько найдено, продажи и заработок (без отменённых), месяцы для фильтра */
export type B2bFound = { total: number; sales: number; earn: number; months: string[] }

/** Распродажа в депозит: продал дороже цены на сайте не больше чем на 3% (округления) — это ещё «по цене сайта» (ТЗ, п. 9.10) */
export const withinSite = (sale: number, site: number) => sale <= site * 1.03 + 0.001
