import { randomBytes } from "crypto"

import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { cdekConfig, cdekQuote, cdekRequest } from "../delivery/cdek-client"
import { buildCdekOrder, cdekLabelPdf, cdekTrackingUrl } from "../delivery/cdek-orders"
import { estimateParcel } from "../delivery/parcel"
import { esc, sendTelegram, sendTelegramFile } from "../notify/telegram"
import { getShopSettings } from "../settings/shop-settings"
import { resetWholesaleCatalog } from "./catalog"
import { PartnerRow, ws } from "./core"
import { pushOrderToMs } from "./moysklad"
import { sitePrices } from "./site-price"
import { withStockLock } from "./stock-hold"
import { buildItems, isPaid, ItemInput, note, OrderRow, orderMessage, orderWithItems, setStatus, totals } from "./orders"

/**
 * Дропшиппинг: партнёр продаёт наши товары у себя, а заказ его покупателя отправляем мы.
 * Заказ → резерв в МойСклад → оплата (предоплата) или отправка сразу (отсрочка, оплата в течение N дней) → отправка.
 * Отправка: накладной партнёра (он прикладывает файл) или СДЭК от магазина — в накладной отправитель партнёр, без LAFLAMME.
 */
export type Recipient = {
  name: string; phone: string; email: string | null
  delivery: "pvz" | "door"; city: string; city_code: number | null; pvz_code: string | null; pvz_address: string | null; address: string | null
}
export type DropInput = { items: ItemInput[]; recipient: Partial<Recipient>; shipping: "own" | "cdek"; partner_ref?: string; comment?: string; from_site?: boolean
  /** Распродажа: скидка покупателю от розницы, % (если партнёру включено) */
  sale_pct?: number | null
  /** Своя цена (если партнёру включено): цена продажи каждого размера, процент, заработок — на депозит */
  custom?: { pct: number; deposit?: boolean; prices: Record<string, number> } | null
  /** Распродажа со своей ценой (если партнёру включено): цена продажи каждого размера */
  sale_own?: { prices: Record<string, number>; deposit?: Record<string, boolean> | null } | null
  /** Обычная продажа по своей цене: цена продажи каждого размера (нет — розница). Нам — цена партнёра, всё сверху — его заработок */
  prices?: Record<string, number> | null
}

type SaleOwnItem = { variant_id: string | null; title: string; qty: number; price: number; retail_price: number | null }

/**
 * Распродажа в депозит (ТЗ, п. 9.10), по каждому товару:
 * — товар распродажи (deposit): нам — цена продажи, но не больше цены на сайте сейчас (с промокодом, если он выбран партнёру);
 *   продал дороже — разница его заработок, без депозита; не дороже — сумма идёт в депозит × множитель;
 * — обычный товар: нам — цена партнёра (дропа), всё сверху — его заработок; в депозит и в план не идёт.
 * В одном заказе могут быть и те и другие. deposit не передан — все товары распродажи (как раньше).
 * Пример: на сайте 10 500 ₽, продал за 12 000 ₽ — нам 10 500 ₽, ему 1 500 ₽; продал за 10 000 ₽ — нам 10 000 ₽, в депозит 10 000 × k.
 */
/**
 * Допуск к цене на сайте для распродажи в депозит (ТЗ, п. 9.10): продал дороже сайта не больше чем на 3%
 * (округления, покупатель доплатил десятки рублей) — это ещё «по цене сайта»: нам вся цена продажи,
 * заработка нет, депозит по строке начисляется. Дороже — разница заработок партнёра, депозита нет.
 */
export const SITE_TOLERANCE = 0.03
export const withinSite = (sale: number, site: number) => sale <= site * (1 + SITE_TOLERANCE) + 0.001

export function saleOwnItems<T extends SaleOwnItem>(items: T[], prices: Record<string, number>, sites: Map<string, number>, depositK: number, opts: { deposit?: Record<string, boolean> | null; noCommission?: boolean } = {}) {
  let earn = 0
  const out = items.map((i) => {
    const sale = Math.round(Number(prices?.[i.variant_id ?? ""]) * 100) / 100
    if (!Number.isFinite(sale) || sale <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: укажите цену продажи`)
    const isDeposit = opts.deposit ? Boolean(opts.deposit[i.variant_id ?? ""]) : true
    if (isDeposit) {
      const site = sites.get(i.variant_id ?? "") ?? i.retail_price ?? i.price
      if (sale > site * 5) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи слишком большая — проверьте`)
      const price = withinSite(sale, site) ? sale : site
      earn += i.qty * (sale - price)
      return { ...i, price, retail_price: sale, deposit: true }
    }
    // Обычный товар: цена партнёра как в обычном заказе; «без комиссии» (заказ с сайта) — партнёр должен всю цену продажи
    if (sale > (i.retail_price ?? i.price) * 5) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи слишком большая — проверьте`)
    if (!opts.noCommission && sale < i.price) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи ${rub(sale)} ниже вашей цены ${rub(i.price)}`)
    const price = opts.noCommission ? sale : i.price
    earn += i.qty * (sale - price)
    return { ...i, price, retail_price: sale, deposit: false }
  })
  return { items: out, earn: Math.round(earn * 100) / 100, deposit_k: depositK, any_deposit: out.some((i) => i.deposit) }
}

/**
 * Своя цена: S — цена продажи, R — наша розница, N — процент.
 * commission: цена партнёра = S − N% (его заработок — N% от цены продажи);
 * discount: цена партнёра = R − N% (его заработок — всё, что выше).
 */
export function customDropPrice(mode: "commission" | "discount", sale: number, retail: number, pct: number): number {
  const base = mode === "commission" ? sale : retail
  return Math.round(base * (1 - pct / 100) * 100) / 100
}

/** Цена со скидкой распродажи: от розницы, до 10 ₽ */
export const salePrice = (retail: number, pct: number) => Math.max(0, Math.round((retail * (1 - pct / 100)) / 10) * 10)

/** Отсрочка у заказа: партнёр весь на отсрочке, или галочка «Заказ с сайта» (если она ему включена) */
export const isDeferred = (p: PartnerRow, fromSite: boolean) => p.drop_payment === "deferred" || (p.drop_site_deferred && fromSite)

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const adminUrl = (id: string) => `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/wholesale?order=${id}`
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")

export function cleanRecipient(r: Partial<Recipient>, shipping: "own" | "cdek"): Recipient {
  const phone = str(r.phone, 30)
  const out: Recipient = {
    name: str(r.name), phone, email: str(r.email, 200) || null,
    delivery: r.delivery === "door" ? "door" : "pvz",
    city: str(r.city), city_code: Number(r.city_code) || null,
    pvz_code: str(r.pvz_code, 40) || null, pvz_address: str(r.pvz_address, 300) || null, address: str(r.address, 300) || null,
  }
  // По своей накладной партнёра имя и телефон получателя не нужны (они в накладной); для СДЭК от магазина — обязательны
  if (shipping === "cdek") {
    if (out.name.length < 2) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Укажите имя и фамилию получателя")
    if (phone.replace(/\D/g, "").length < 10) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Укажите телефон получателя")
    if (!out.city_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Выберите город получателя из списка")
    if (out.delivery === "pvz" && !out.pvz_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Выберите пункт выдачи СДЭК")
    if (out.delivery === "door" && !out.address) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Укажите адрес доставки")
  }
  return out
}

/** Стоимость доставки СДЭК от магазина: те же тарифы и вес посылки, что на сайте */
export async function quoteDrop(items: { title: string; qty: number }[], r: Pick<Recipient, "delivery" | "city_code">): Promise<{ amount: number; days_min: number; days_max: number }> {
  if (!r.city_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Выберите город получателя")
  const s = await getShopSettings()
  const parcel = estimateParcel(items.map((i) => ({ title: i.title, quantity: i.qty })), s.parcel)
  const q = await cdekQuote(r.delivery === "door" ? s.cdek_tariff_door : s.cdek_tariff_pvz, r.city_code, parcel)
    .catch(() => { throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "СДЭК не посчитал доставку — попробуйте ещё раз или выберите свою накладную") })
  return { amount: Math.ceil(q.amount), days_min: q.days_min, days_max: q.days_max }
}

/** Неоплаченные дроп-заказы партнёра (для лимита отсрочки и подсказки в кабинете) */
export async function dropDebt(container: MedusaContainer, partnerId: string): Promise<{ total: number; overdue: number }> {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const row = (await pg.raw(
    `select coalesce(sum(total + delivery_cost - returned_total), 0)::float as total,
            coalesce(sum(total + delivery_cost - returned_total) filter (where due_at is not null and due_at < now()), 0)::float as overdue
     from wholesale_order where deleted_at is null and kind = 'dropship' and deferred and status <> 'canceled' and paid_at is null and partner_id = ?`,
    [partnerId],
  )).rows[0] as { total: number; overdue: number }
  return row
}

export async function createDropOrder(container: MedusaContainer, partner: PartnerRow, body: DropInput, files: { label?: UploadInput; receipt?: UploadInput; receipts?: UploadInput[] } = {}) {
  if (partner.status !== "approved" || !partner.dropship) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Дропшиппинг для вас ещё не подключён — напишите менеджеру")
  const shipping = body.shipping === "cdek" ? "cdek" : "own"
  if (shipping === "cdek" && !partner.drop_cdek) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Отправка СДЭК от магазина для вас не подключена — приложите свою накладную")
  const recipient = cleanRecipient(body.recipient ?? {}, shipping)
  const salePct = body.sale_pct === null || body.sale_pct === undefined || body.sale_pct === ("" as never) ? null : Math.round(Number(body.sale_pct) * 10) / 10
  if (salePct !== null) {
    if (!partner.sale_enabled) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Распродажа для вас не подключена — напишите менеджеру")
    if (!Number.isFinite(salePct) || salePct <= 0 || salePct > 90) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Скидка распродажи — от 1 до 90%")
  }
  let saleOwn = body.sale_own && salePct === null ? body.sale_own : null
  if (saleOwn && !partner.sale_own_enabled) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Распродажа в депозит для вас не подключена — напишите менеджеру")
  // Ни одного товара распродажи — обычный заказ по цене продажи
  if (saleOwn?.deposit && !Object.values(saleOwn.deposit).some(Boolean)) { body = { ...body, prices: saleOwn.prices }; saleOwn = null }
  // Проверка остатка и запись заказа — по очереди с другими заказами (иначе два заказа «видят» одну последнюю штуку)
  const { order, items } = await withStockLock(container, async () => {
    const built = await buildItems(container, partner.id, "cash", body.items ?? [], true, "dropship")
    const fromSiteNoCommission = Boolean(body.from_site) && partner.drop_site_deferred && partner.site_no_commission
    const sites = saleOwn ? new Map([...(await sitePrices(container, partner, built.items.map((i) => i.variant_id!)))].map(([k, v]) => [k, v.site])) : built.sites
    const own = saleOwn ? saleOwnItems(built.items, saleOwn.prices, sites, partner.deposit_enabled ? partner.deposit_k ?? 2 : 0, { deposit: saleOwn.deposit, noCommission: fromSiteNoCommission }) : null
    // Своя цена: партнёр продал по своей цене и указал процент (как считается — задано ему в админке)
    const custom = body.custom && salePct === null && !saleOwn ? body.custom : null
    let customPct: number | null = null
    if (custom) {
      if (!partner.custom_price_enabled) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Своя цена для вас не подключена — напишите менеджеру")
      customPct = Math.round(Number(custom.pct) * 10) / 10
      if (!Number.isFinite(customPct) || customPct < 0 || customPct > 90) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Процент — от 0 до 90")
    }
    const items = own ? own.items : salePct !== null
      // Распродажа: цена — розница со скидкой (её платит покупатель), комиссии нет
      ? built.items.map((i) => ({ ...i, price: salePrice(i.retail_price ?? i.price, salePct) }))
      : custom
        ? built.items.map((i) => {
          const sale = Math.round(Number(custom.prices?.[i.variant_id ?? ""]) * 100) / 100
          const retail = i.retail_price ?? i.price
          if (!Number.isFinite(sale) || sale <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: укажите цену продажи`)
          if (sale > retail * 5) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи слишком большая — проверьте`)
          const price = customDropPrice(partner.custom_price_mode, sale, retail, customPct!)
          if (price > sale) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи ${rub(sale)} ниже вашей цены ${rub(price)}`)
          // retail_price — цена, которую заплатил покупатель; price — цена партнёра
          return { ...i, price, retail_price: sale }
        })
        : body.prices
          ? built.items.map((i) => {
            // Обычная продажа по своей цене (ТЗ, п. 9.10): retail_price — цена продажи, price — цена партнёра
            const v = Number(body.prices?.[i.variant_id ?? ""])
            if (!Number.isFinite(v) || v <= 0) return i
            const sale = Math.round(v * 100) / 100
            const retail = i.retail_price ?? i.price
            if (sale > retail * 5) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи слишком большая — проверьте`)
            const noCommission = Boolean(body.from_site) && partner.drop_site_deferred && partner.site_no_commission
            if (sale < i.price && !noCommission) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи ${rub(sale)} ниже вашей цены ${rub(i.price)}`)
            return { ...i, retail_price: sale }
          })
          : built.items
    if (!items.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Добавьте товары")
    const t = totals(items)
    const delivery = shipping === "cdek" ? (await quoteDrop(items, recipient)).amount : 0
    const fromSite = Boolean(body.from_site) && partner.drop_site_deferred
    const deferred = isDeferred(partner, fromSite)
    if (deferred && partner.drop_limit) {
      const debt = await dropDebt(container, partner.id)
      if (debt.total + t.total + delivery > partner.drop_limit) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Превышен лимит отсрочки ${rub(partner.drop_limit)}: не оплачено ${rub(debt.total)}. Оплатите прошлые заказы или напишите менеджеру`)
      }
    }
    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const next = Number((await pg.raw(`select coalesce(max(number), 1000) + 1 as n from wholesale_order`)).rows[0].n)
    const ref = str(body.partner_ref, 60) || null
    const order = await ws(container).createWholesaleOrders({
      number: next, partner_id: partner.id, kind: "dropship", status: "new", payment: "cash",
      comment: str(body.comment, 2000) || null, total: t.total, units: t.units,
      recipient: recipient as never, shipping, partner_ref: ref, delivery_cost: delivery, deferred, from_site: fromSite,
      // Заказ с сайта у партнёра «без комиссии» — должен полную цену покупателя
      no_commission: fromSite && partner.site_no_commission && salePct === null && !custom && !own,
      custom_pct: customPct, custom_mode: custom ? partner.custom_price_mode : null,
      // Заработок — на депозит, только если депозит партнёру включён
      custom_deposit: Boolean(custom?.deposit) && partner.deposit_enabled,
      // Депозит выключен у партнёра — распродажа его не пополняет (множитель 0)
      sale_pct: salePct, deposit_k: own ? own.deposit_k : salePct === null ? null : partner.deposit_enabled ? partner.deposit_k ?? 2 : 0,
      sale_own: Boolean(own),
      history: [{ at: new Date().toISOString(), who: partner.company, text: "Дроп-заказ отправлен" }] as never,
    })
    await ws(container).createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: order.id })))
    return { order, items }
  })
  // Каталог партнёров покажет остаток уже за вычетом этого заказа
  resetWholesaleCatalog()
  // Избранные партнёры: заказ сразу принят — резерв и заказ в МойСклад без ручной проверки
  let auto: string | null = null
  if (partner.drop_auto) {
    const res = await setStatus(container, order.id, "approved", "Автоматически").catch((e: Error) => { auto = `⚠️ Автоприём не удался: ${esc(e.message)}`; return null })
    if (res) auto = res.order.ms_error ? `⚠️ Принят автоматически, но МойСклад: ${esc(res.order.ms_error)}` : "✅ Принят автоматически, резерв в МойСклад"
  }
  // Накладная и чек — до сообщения в Telegram, чтобы прийти вместе с ним; ошибка файла заказ не отменяет
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const attached: { kind: FileKind; file: StoredFile }[] = []
  const fileErrors: string[] = []
  // Чеков может быть несколько (оплата частями); receipt — старый вариант с одним чеком
  const queue: { kind: FileKind; f?: UploadInput }[] = [{ kind: "label", f: files.label }, ...[...(files.receipts ?? []), files.receipt].slice(0, 10).map((f) => ({ kind: "receipt" as const, f }))]
  for (const { kind, f } of queue) {
    if (!f?.data) continue
    try { attached.push({ kind, file: await attachFile(container, order.id, f, partner.company, { kind, partnerId: partner.id }) }) } catch (e) { fileErrors.push((e as Error).message) }
  }
  const nReceipts = attached.filter((a) => a.kind === "receipt").length
  const what = [attached.some((a) => a.kind === "label") ? "Накладная" : null, nReceipts === 1 ? "Чек об оплате" : nReceipts ? `Чеки об оплате (${nReceipts})` : null].filter(Boolean).join(" и ")
  await sendTelegram(orderMessage(order as unknown as OrderRow, items, partner, [auto, attached.length ? `📎 ${what} — ниже` : null]), logger)
  for (const a of attached) await sendTelegramFile(a.file, `${FILE_LABEL[a.kind]} · дроп-заказ № ${order.number} · ${esc(partner.company)}`, logger)
  return { order, fileErrors }
}

/**
 * Файлы к заказу партнёра (PDF, JPG, PNG до 5 МБ): накладная — к дроп-заказу, одна, заменяется, пока заказ не отправлен;
 * чек об оплате — к любому заказу (опт и дроп), до 10 штук от каждой стороны (партнёр доплачивает частями — дозаказ вечером
 * или на следующий день). Свой чек партнёр может заменить (replace) или удалить, пока магазин не подтвердил оплату.
 * notify — переслать файл в Telegram (если приложен позже).
 */
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }
export type FileKind = "label" | "receipt"
export type UploadInput = { data?: string; name?: string }
export type StoredFile = { name: string; mime: string; data: Buffer }
export const FILE_LABEL: Record<FileKind, string> = { label: "Накладная", receipt: "Чек об оплате" }

/** Свой чек партнёр меняет, пока заказ не отменён и оплата не подтверждена (у «фейка» — можно: прислать настоящий) */
export function receiptEditable(order: { status: string; kind: string; paid_at: Date | null; fake?: boolean | null }) {
  if (order.status === "canceled") return "Заказ отменён"
  if (!order.fake && isPaid(order as never)) return "Оплата уже подтверждена — чек не меняется. Новый чек можно добавить"
  return null
}

/** Чек партнёра к заказу (для замены или удаления) */
async function partnerReceipt(container: MedusaContainer, orderId: string, fileId: string) {
  const [l] = await ws(container).listWholesaleLabels({ id: fileId, order_id: orderId }, { select: ["id", "kind", "by", "name"] })
  if (!l || l.kind !== "receipt" || l.by !== "partner") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Чек не найден")
  return l
}

export async function attachFile(container: MedusaContainer, orderId: string, file: UploadInput, who: string, opts: { kind: FileKind; partnerId?: string; notify?: boolean; by?: "partner" | "shop"; replace?: string }): Promise<StoredFile> {
  const cur = await orderWithItems(container, orderId)
  if (!cur || (opts.partnerId && cur.order.partner_id !== opts.partnerId)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (opts.kind === "label") {
    if (order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Накладная — только к дроп-заказу")
    if (["shipped", "canceled"].includes(order.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ уже отправлен или отменён")
  } else if (order.status === "canceled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ отменён")
  const old = opts.kind === "receipt" && opts.replace ? await partnerReceipt(container, orderId, opts.replace) : null
  if (old) { const why = receiptEditable(order); if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why) }
  const m = /^data:([a-z/]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(file.data ?? ""))
  if (!m || !FILE_TYPES[m[1]]) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Нужен файл PDF, JPG или PNG")
  if (m[2].length > 7_000_000) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Файл больше 5 МБ")
  const base = opts.kind === "label" ? `nakladnaya-${order.number}` : `chek-${order.number}`
  const name = (str(file.name, 120).replace(/[^\p{L}\p{N}._ -]/gu, "") || base).replace(/\.[a-z0-9]+$/i, "") + `.${FILE_TYPES[m[1]]}`
  const by = opts.by ?? "partner"
  const same = (await ws(container).listWholesaleLabels({ order_id: orderId }, { select: ["id", "kind", "by"] })).filter((l) => l.kind === opts.kind && (opts.kind === "label" || l.by === by) && l.id !== old?.id)
  if (opts.kind === "label" && same.length) await ws(container).deleteWholesaleLabels(same.map((l) => l.id))
  if (opts.kind === "receipt" && same.length >= 10) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "К заказу уже приложено 10 чеков")
  if (old) await ws(container).deleteWholesaleLabels([old.id])
  await ws(container).createWholesaleLabels({ order_id: orderId, kind: opts.kind, by, name, mime: m[1], data: m[2] })
  await ws(container).updateWholesaleOrders({ id: orderId, history: note(order, who, opts.kind === "label" ? (same.length ? "Накладная заменена" : "Накладная приложена") : by === "shop" ? "Магазин приложил чек" : old ? `Чек заменён (был «${old.name}»)` : same.length ? `Приложен ещё один чек (${same.length + 1}-й)` : "Приложен чек об оплате") })
  const stored = { name, mime: m[1], data: Buffer.from(m[2], "base64") }
  if (opts.notify) {
    // Партнёры часто прикладывают накладные пачкой в конце дня — каждая приходит отдельным сообщением с файлом
    const [p] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
    const r = (order.recipient ?? {}) as { name?: string; city?: string }
    const title = opts.kind === "label" ? (same.length ? "Накладная заменена" : "Пришла накладная")
      : by === "shop" ? "Наш чек приложен"
      : old ? `Партнёр заменил чек (был «${esc(old.name)}»)`
      : same.length ? `Пришёл ещё один чек об оплате — ${same.length + 1}-й к заказу` : "Пришёл чек об оплате"
    const caption = [
      `📎 <b>${title}</b>`,
      orderLine(order, p?.company),
      [r.name, r.city].filter(Boolean).length ? `Получатель: ${esc([r.name, r.city].filter(Boolean).join(", "))}` : null,
      `<a href="${adminUrl(orderId)}">Открыть в админке</a>`,
    ].filter(Boolean).join("\n")
    const log = container.resolve(ContainerRegistrationKeys.LOGGER)
    // Файл не прошёл — хотя бы сообщение, что он есть (скачать — в админке)
    if (!(await sendTelegramFile(stored, caption, log))) await sendTelegram(`${caption}\n(файл не удалось переслать — он в админке)`, log)
  }
  return stored
}

const orderLine = (order: { kind: string; number: number; partner_ref?: string | null }, company?: string) =>
  `${order.kind === "dropship" ? "Дроп-заказ" : "Оптовая заявка"} № ${order.number}${order.partner_ref ? ` (у партнёра ${esc(order.partner_ref)})` : ""} · ${esc(company ?? "")}`

/** Партнёр удаляет свой чек (ошибся файлом), пока оплата не подтверждена; магазину — сообщение в Telegram */
export async function removeReceipt(container: MedusaContainer, orderId: string, fileId: string, who: string, partnerId: string) {
  const cur = await orderWithItems(container, orderId)
  if (!cur || cur.order.partner_id !== partnerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  const old = await partnerReceipt(container, orderId, fileId)
  const why = receiptEditable(order)
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  await ws(container).deleteWholesaleLabels([old.id])
  await ws(container).updateWholesaleOrders({ id: orderId, history: note(order, who, `Чек удалён: «${old.name}»`) })
  const [p] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
  const left = (await ws(container).listWholesaleLabels({ order_id: orderId }, { select: ["id", "kind", "by"] })).filter((l) => l.kind === "receipt" && l.by === "partner").length
  await sendTelegram([
    `🗑 <b>Партнёр удалил чек «${esc(old.name)}»</b>`,
    orderLine(order, p?.company),
    left ? `Осталось чеков партнёра: ${left}` : "Чеков от партнёра к заказу больше нет",
    `<a href="${adminUrl(orderId)}">Открыть в админке</a>`,
  ].join("\n"), container.resolve(ContainerRegistrationKeys.LOGGER))
}

/** @deprecated оставлено для совместимости: накладная */
export const attachLabel = (container: MedusaContainer, orderId: string, file: UploadInput, who: string, partnerId?: string) =>
  attachFile(container, orderId, file, who, { kind: "label", partnerId, notify: true })

/** Список файлов заказа (без содержимого) */
export async function orderFiles(container: MedusaContainer, orderId: string) {
  const rows = await ws(container).listWholesaleLabels({ order_id: orderId }, { select: ["id", "kind", "by", "name", "created_at"], order: { created_at: "ASC" } })
  return rows.map((l) => ({ id: l.id, kind: l.kind as FileKind, by: l.by as "partner" | "shop", name: l.name, created_at: l.created_at }))
}

export async function getFile(container: MedusaContainer, orderId: string, fileId: string): Promise<StoredFile | null> {
  const [l] = await ws(container).listWholesaleLabels({ id: fileId, order_id: orderId })
  return l ? { name: l.name, mime: l.mime, data: Buffer.from(l.data, "base64") } : null
}

/** Последняя накладная заказа */
export async function getLabel(container: MedusaContainer, orderId: string) {
  const rows = (await ws(container).listWholesaleLabels({ order_id: orderId }, { order: { created_at: "DESC" } })).filter((l) => l.kind === "label")
  const l = rows[0]
  return l ? { name: l.name, mime: l.mime, data: Buffer.from(l.data, "base64") } : null
}

/** Заказ в СДЭК от магазина: номер без префикса магазина, отправитель — партнёр, без наложенного платежа */
export async function createDropCdek(container: MedusaContainer, orderId: string) {
  const cur = await orderWithItems(container, orderId)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order, items } = cur
  if (order.cdek_uuid) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ в СДЭК уже создан")
  const r = order.recipient as Recipient | null
  if (!r?.city_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Нет города получателя")
  const [partner] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
  const s = await getShopSettings()
  const cfg = cdekConfig()
  const isTest = cfg.baseUrl.includes(".edu.")
  const base = buildCdekOrder({
    displayId: order.number, kind: r.delivery, cityCode: r.city_code, pvzCode: r.pvz_code, address: r.address,
    recipient: { name: r.name, phone: r.phone, email: r.email },
    items: items.map((i) => ({ id: i.id, sku: i.sku, title: `${i.brand ? `${i.brand} ` : ""}${i.title}${i.size ? `, ${i.size}` : ""}`, quantity: i.qty, unit_price: i.price })),
    cod: false, shippingAmount: 0, comment: null,
  }, isTest, {
    shipmentPoint: s.cdek_shipment_point, tariffPvz: s.cdek_tariff_pvz, tariffDoor: s.cdek_tariff_door,
    pvzMode: s.cdek_tariff_pvz_mode, doorMode: s.cdek_tariff_door_mode, senderAddress: s.sender_address,
    fromCityCode: cfg.fromCityCode, parcel: s.parcel,
  })
  const sender = partner?.drop_sender?.trim() || partner?.company || "Отправитель"
  const body = {
    ...base,
    number: `D-${order.number}${isTest ? `-${Date.now().toString(36)}` : ""}`,
    sender: { company: sender, name: sender },
    seller: { name: sender },
  }
  const created = await cdekRequest<{ entity?: { uuid: string }; requests?: { errors?: { message: string }[] }[] }>("/orders", { method: "POST", body })
  const uuid = created.entity?.uuid
  if (!uuid) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `СДЭК не принял заказ: ${created.requests?.flatMap((x) => x.errors ?? []).map((e) => e.message).join("; ") || "неизвестная ошибка"}`)
  let num: string | null = null
  for (let i = 0; i < 10 && !num; i++) {
    await new Promise((res) => setTimeout(res, 2000))
    const info = await cdekRequest<{ entity?: { cdek_number?: string }; requests?: { type: string; state: string; errors?: { message: string }[] }[] }>(`/orders/${uuid}`)
    const req = info.requests?.find((x) => x.type === "CREATE")
    if (req?.state === "INVALID") throw new MedusaError(MedusaError.Types.INVALID_DATA, `СДЭК отклонил заказ: ${req.errors?.map((e) => e.message).join("; ") || "ошибка в данных"}`)
    num = info.entity?.cdek_number ?? null
  }
  await ws(container).updateWholesaleOrders({ id: orderId, cdek_uuid: uuid, track_number: num, history: note(order, "СДЭК", num ? `Накладная СДЭК ${num}` : "Заказ в СДЭК создан, номер придёт позже") })
  return orderWithItems(container, orderId)
}

/** Номер накладной СДЭК, если при создании не успел прийти */
export async function refreshDropTrack(container: MedusaContainer, order: OrderRow) {
  if (!order.cdek_uuid || order.track_number) return order.track_number
  const info = await cdekRequest<{ entity?: { cdek_number?: string } }>(`/orders/${order.cdek_uuid}`).catch(() => null)
  const num = info?.entity?.cdek_number ?? null
  if (num) await ws(container).updateWholesaleOrders({ id: order.id, track_number: num })
  return num
}

export const dropLabelPdf = (uuid: string) => cdekLabelPdf(uuid)
export const trackUrl = (num: string | null) => (num && /^\d{8,}$/.test(num) ? cdekTrackingUrl(num) : null)

/** Ссылка на фид: секрет создаётся при первом запросе и меняется по кнопке «Новая ссылка» */
export async function feedToken(container: MedusaContainer, partner: PartnerRow, renew = false): Promise<string> {
  if (partner.feed_token && !renew) return partner.feed_token
  const token = randomBytes(18).toString("base64url")
  await ws(container).updateWholesalePartners({ id: partner.id, feed_token: token })
  return token
}

/** Можно ли партнёру менять состав дроп-заказа: ещё не отправлен, нет накладной СДЭК от магазина, не старая распродажа «−%» / «своя цена» */
export function dropEditable(o: Pick<OrderRow, "kind" | "status" | "cdek_uuid" | "track_number" | "sale_pct" | "custom_pct" | "custom_mode">): boolean {
  return o.kind === "dropship" && ["new", "approved", "confirmed"].includes(o.status) && !o.cdek_uuid && !o.track_number && o.sale_pct == null && !o.custom_mode
}

/**
 * Партнёр меняет состав своего дроп-заказа, пока он не отправлен (ТЗ, п. 9.10): добавить или убрать товар, количество, цену продажи.
 * У оставшихся товаров цена партнёра — как при заказе; у новых — текущая. Добавленное сверх заказа проверяется по остатку.
 * Резерв и заказ в МойСклад обновляются, магазину — сообщение в Telegram.
 */
export async function editDropByPartner(container: MedusaContainer, partner: PartnerRow, id: string, input: { items?: { variant_id?: string; qty?: number; sale?: number | null; deposit?: boolean }[] }) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.partner_id !== partner.id || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (!dropEditable(order)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, ["shipped", "canceled", "paid"].includes(order.status) || order.track_number || order.cdek_uuid
      ? "Заказ уже отправлен или передан в доставку — изменить его нельзя. Напишите менеджеру"
      : "Этот заказ изменить нельзя — напишите менеджеру")
  }
  const want = new Map<string, { qty: number; sale: number | null; deposit: boolean | null }>()
  for (const r of input.items ?? []) {
    const qty = Math.min(999, Math.floor(Number(r.qty)))
    if (!r?.variant_id || !(qty > 0)) continue
    const s = Number(r.sale)
    want.set(r.variant_id, { qty: (want.get(r.variant_id)?.qty ?? 0) + qty, sale: Number.isFinite(s) && s > 0 ? Math.round(s * 100) / 100 : null, deposit: typeof r.deposit === "boolean" ? r.deposit : null })
  }
  if (!want.size) throw new MedusaError(MedusaError.Types.INVALID_DATA, "В заказе должен остаться хотя бы один товар. Если заказ не нужен — отмените его")
  const old = new Map(cur.items.filter((i) => i.variant_id).map((i) => [i.variant_id!, i]))

  const changes: string[] = []
  const result = await withStockLock(container, async () => {
    // Сверх уже заказанного — только то, что есть на остатке (как при новом заказе)
    const extra = [...want].map(([variant_id, w]) => ({ variant_id, qty: w.qty - (old.get(variant_id)?.qty ?? 0) })).filter((x) => x.qty > 0)
    if (extra.length) await buildItems(container, partner.id, "cash", extra, true, "dropship")
    const fresh = await buildItems(container, partner.id, "cash", [...want].map(([variant_id, w]) => ({ variant_id, qty: w.qty })), false, "dropship")
    const noCommission = order.from_site && partner.drop_site_deferred && partner.site_no_commission
    // Товар распродажи: явно выбран партнёром (если распродажа ему включена), иначе — как был в заказе.
    // Не осталось ни одной строки распродажи — заказ становится обычным.
    const isDeposit = (vid: string) => {
      const w = want.get(vid)!.deposit
      return partner.sale_own_enabled && typeof w === "boolean" ? w : Boolean(old.get(vid)?.deposit)
    }
    const mixed = [...want.keys()].some(isDeposit)
    // Цена партнёра у товара, который уже был в заказе, не меняется; у нового — текущая
    const base = fresh.items.map((i) => { const was = old.get(i.variant_id!); return was && !was.deposit ? { ...i, price: was.price } : i })
    let items: (typeof fresh.items[number] & { deposit?: boolean })[]
    if (mixed) {
      const sites = new Map([...(await sitePrices(container, partner, base.map((i) => i.variant_id!)))].map(([k, v]) => [k, v.site]))
      const prices = Object.fromEntries(base.map((i) => {
        const was = old.get(i.variant_id!)
        return [i.variant_id!, want.get(i.variant_id!)!.sale ?? was?.retail_price ?? (isDeposit(i.variant_id!) ? sites.get(i.variant_id!) : null) ?? i.retail_price ?? i.price]
      }))
      items = saleOwnItems(base, prices, sites, 0, { deposit: Object.fromEntries(base.map((i) => [i.variant_id!, isDeposit(i.variant_id!)])), noCommission }).items
    } else {
      items = base.map((i) => {
        const was = old.get(i.variant_id!)
        const b = was ? { ...i, retail_price: was.retail_price } : i
        const sale = want.get(i.variant_id!)!.sale
        if (sale === null) return b
        if (sale > (i.retail_price ?? i.price) * 5) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи слишком большая — проверьте`)
        if (sale < b.price && !noCommission) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${i.title}: цена продажи ${rub(sale)} ниже вашей цены ${rub(b.price)}`)
        return { ...b, retail_price: sale }
      })
    }
    // Множитель депозита: у заказа распродажи — как был (план месяца мог его поднять), у нового — по условиям партнёра
    const depositK = mixed ? (order.sale_own ? order.deposit_k : partner.deposit_enabled ? partner.deposit_k ?? 2 : 0) : order.deposit_k
    const t = totals(items)
    const delivery = order.shipping === "cdek" ? (await quoteDrop(items, order.recipient as Recipient)).amount : order.delivery_cost ?? 0
    if (order.deferred && partner.drop_limit) {
      const grow = t.total + delivery - (order.total + (order.delivery_cost ?? 0))
      if (grow > 0) {
        const debt = await dropDebt(container, partner.id)
        if (debt.total + grow > partner.drop_limit) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Превышен лимит отсрочки ${rub(partner.drop_limit)}: не оплачено ${rub(debt.total)}`)
      }
    }

    // Что изменилось — для истории и сообщения магазину
    for (const i of items) {
      const was = old.get(i.variant_id!)
      const name = `${i.title}${i.size ? `, ${i.size}` : ""}`
      if (!was) changes.push(`Добавлено: ${name} × ${i.qty}`)
      else {
        const d: string[] = []
        if (was.qty !== i.qty) d.push(`${was.qty} → ${i.qty} шт.`)
        if ((was.retail_price ?? 0) !== (i.retail_price ?? 0)) d.push(`цена продажи ${rub(was.retail_price ?? 0)} → ${rub(i.retail_price ?? 0)}`)
        if (Boolean(was.deposit) !== Boolean(i.deposit)) d.push(i.deposit ? "теперь распродажа в депозит" : "теперь обычная продажа")
        if (d.length) changes.push(`${name}: ${d.join(", ")}`)
      }
    }
    for (const [vid, was] of old) if (!want.has(vid)) changes.push(`Убрано: ${was.title}${was.size ? `, ${was.size}` : ""}`)
    if (!changes.length) return null

    for (const [vid, was] of old) if (!want.has(vid)) await ws(container).deleteWholesaleOrderItems([was.id])
    for (const i of items) {
      const was = old.get(i.variant_id!)
      if (was) await ws(container).updateWholesaleOrderItems({ id: was.id, qty: i.qty, price: i.price, retail_price: i.retail_price, deposit: Boolean(i.deposit) })
      else await ws(container).createWholesaleOrderItems([{ ...i, order_id: id }])
    }
    // Позиции без товара в каталоге (если такие были) не трогаем — их правит менеджер
    const all = (await orderWithItems(container, id))!.items
    await ws(container).updateWholesaleOrders({
      id, ...totals(all), delivery_cost: delivery, deposit_k: depositK, sale_own: mixed,
      history: note(order, partner.company, `Изменён партнёром: ${changes.join("; ")}`),
    })
    return all
  })
  if (!result) return orderWithItems(container, id)
  resetWholesaleCatalog()
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (order.ms_order_id) {
    await pushOrderToMs(container, id).catch((e: Error) => logger.warn(`Дроп № ${order.number}: МойСклад после правки партнёром — ${e.message}`))
  }
  await sendTelegram(`✏️ Партнёр ${esc(partner.company)} изменил дроп-заказ № ${order.number}:\n${changes.map((c) => `• ${esc(c)}`).join("\n")}`, logger)
  return orderWithItems(container, id)
}

/** Можно ли поменять получателя или адрес дроп-заказа: ещё не отправлен и не передан в СДЭК */
export function recipientEditable(o: Pick<OrderRow, "kind" | "status" | "cdek_uuid" | "track_number" | "settled_at">): boolean {
  return o.kind === "dropship" && ["new", "approved", "confirmed", "paid"].includes(o.status) && !o.cdek_uuid && !o.track_number && !o.settled_at
}

const rcpLine = (r: Partial<Recipient> | null | undefined) =>
  [r?.name, r?.phone, r?.city, r?.delivery === "door" ? r?.address : r?.pvz_code ? `ПВЗ ${r.pvz_code} ${r.pvz_address ?? ""}`.trim() : null].filter(Boolean).join(", ") || "—"

/**
 * Сменить получателя или адрес дроп-заказа (менеджер в админке или партнёр в кабинете), пока заказ не передан в доставку.
 * СДЭК от магазина: новый город или способ — доставка пересчитывается по тарифу. Своя накладная партнёра: адрес — в его накладной,
 * её партнёр заменяет сам.
 */
export async function setDropRecipient(container: MedusaContainer, id: string, who: string, input: Partial<Recipient>, partner?: PartnerRow) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship" || (partner && cur.order.partner_id !== partner.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order, items } = cur
  if (!recipientEditable(order)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, partner
      ? "Заказ уже передан в доставку — получателя не поменять. Напишите менеджеру"
      : order.cdek_uuid
        ? "Накладная СДЭК уже создана — получателя и адрес теперь меняют в личном кабинете СДЭК"
        : "Заказ уже передан в доставку или отправлен — получателя не поменять")
  }
  const shipping = order.shipping === "cdek" ? "cdek" : "own"
  const was = (order.recipient ?? {}) as Partial<Recipient>
  const next = cleanRecipient(shipping === "own" ? { ...was, ...input, delivery: was.delivery, city: was.city, city_code: was.city_code, pvz_code: was.pvz_code, pvz_address: was.pvz_address, address: was.address } : input, shipping)
  let delivery = order.delivery_cost ?? 0
  const place = (r: Partial<Recipient>) => `${r.city_code ?? ""}:${r.delivery ?? ""}`
  if (shipping === "cdek" && place(next) !== place(was)) {
    delivery = (await quoteDrop(items.map((i) => ({ title: i.title, qty: i.qty })), next)).amount
    if (partner && order.deferred && partner.drop_limit && delivery > (order.delivery_cost ?? 0)) {
      const debt = await dropDebt(container, partner.id)
      if (debt.total + delivery - (order.delivery_cost ?? 0) > partner.drop_limit) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Превышен лимит отсрочки ${rub(partner.drop_limit)}`)
    }
  }
  if (rcpLine(next) === rcpLine(was) && (next.email ?? null) === (was.email ?? null)) return orderWithItems(container, id)
  const text = `Получатель: ${rcpLine(was)} → ${rcpLine(next)}${delivery !== (order.delivery_cost ?? 0) ? `; доставка ${rub(order.delivery_cost ?? 0)} → ${rub(delivery)}` : ""}`
  await ws(container).updateWholesaleOrders({ id, recipient: next as unknown as Record<string, unknown>, delivery_cost: delivery, history: note(order, who, text) })
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (order.ms_order_id) await pushOrderToMs(container, id).catch((e: Error) => logger.warn(`Дроп № ${order.number}: МойСклад после смены получателя — ${e.message}`))
  if (partner) {
    await sendTelegram(`✏️ Партнёр ${esc(partner.company)} изменил получателя дроп-заказа № ${order.number}:\n${esc(text)}${shipping === "own" ? "\nОтправка по накладной партнёра — проверьте, что накладная тоже новая." : ""}\n${adminUrl(id)}`, logger)
  }
  return orderWithItems(container, id)
}
