import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { AFFILIATE_MODULE } from "../../modules/affiliate"
import AffiliateModuleService from "../../modules/affiliate/service"
import { esc, sendTelegram } from "../notify/telegram"

/**
 * Партнёрская программа: ссылка laflamme.ru/r/<код> (покупатель помнится N дней, засчитывается последний переход)
 * и личный промокод (скидка покупателю, не суммируется с LAFLAMME Club — действует большая; на аутлет не действует).
 * Промокод важнее ссылки. Начисление — с суммы товаров заказа после скидок, без доставки: обычные товары по ставке,
 * аутлет — по своей ставке. Партнёру с оборотом больше порога за 30 дней — повышенная ставка.
 * Начисление ждёт получения заказа и срока возврата, затем подтверждается; отмена заказа — отмена начисления.
 */
export type AffiliateSettings = {
  /** Программа включена: страница на сайте, ссылки, промокоды и начисления. Выключена — на сайте её нет */
  enabled: boolean
  rate: number; outlet_rate: number; promo_pct: number; cookie_days: number; hold_days: number
  tier_threshold: number; tier_rate: number; min_payout: number
}
export const DEFAULT_SETTINGS: AffiliateSettings = { enabled: false, rate: 7, outlet_rate: 3, promo_pct: 5, cookie_days: 30, hold_days: 14, tier_threshold: 300000, tier_rate: 10, min_payout: 3000 }

export type PartnerRow = {
  id: string; email: string; name: string; phone: string | null; links: string | null; about: string | null
  status: "pending" | "approved" | "rejected" | "blocked"; code: string; promo_code: string | null
  rate: number | null; outlet_rate: number | null; payout_details: string | null; manager_note: string | null
  approved_at: Date | null; created_at: Date
}

export const af = (c: MedusaContainer) => c.resolve<AffiliateModuleService>(AFFILIATE_MODULE)
const r2 = (n: number) => Math.round(n * 100) / 100
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`

// ——— Настройки (store.metadata.affiliate_settings) ———

let cache: { value: AffiliateSettings; at: number } | null = null

async function storeRow(c: MedusaContainer) {
  const [s] = (await c.resolve(Modules.STORE).listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  return s ?? null
}

export async function getSettings(c: MedusaContainer): Promise<AffiliateSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value
  const saved = ((await storeRow(c))?.metadata?.affiliate_settings ?? {}) as Partial<AffiliateSettings>
  const value = { ...DEFAULT_SETTINGS, ...saved }
  cache = { value, at: Date.now() }
  return value
}

export async function saveSettings(c: MedusaContainer, input: Partial<AffiliateSettings>): Promise<AffiliateSettings> {
  const cur = await getSettings(c)
  const num = (v: unknown, d: number, min: number, max: number) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : d
  }
  const value: AffiliateSettings = {
    enabled: typeof input.enabled === "boolean" ? input.enabled : cur.enabled,
    rate: num(input.rate, cur.rate, 0, 50), outlet_rate: num(input.outlet_rate, cur.outlet_rate, 0, 50),
    promo_pct: num(input.promo_pct, cur.promo_pct, 0, 50), cookie_days: num(input.cookie_days, cur.cookie_days, 1, 365),
    hold_days: num(input.hold_days, cur.hold_days, 0, 90), tier_threshold: num(input.tier_threshold, cur.tier_threshold, 0, 1e9),
    tier_rate: num(input.tier_rate, cur.tier_rate, 0, 50), min_payout: num(input.min_payout, cur.min_payout, 0, 1e7),
  }
  const s = await storeRow(c)
  if (!s) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Магазин не найден")
  await c.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...(s.metadata ?? {}), affiliate_settings: value } })
  cache = { value, at: Date.now() }
  return value
}

// ——— Партнёры ———

export async function partnerByEmail(c: MedusaContainer, email: string): Promise<PartnerRow | null> {
  const [p] = await af(c).listAffiliatePartners({ email: email.trim().toLowerCase() })
  return (p as unknown as PartnerRow) ?? null
}

export async function partnerByCode(c: MedusaContainer, code: string): Promise<PartnerRow | null> {
  const clean = code.trim().toLowerCase().replace(/[^a-z0-9-]/g, "")
  if (!clean) return null
  const [p] = await af(c).listAffiliatePartners({ code: clean })
  return (p as unknown as PartnerRow) ?? null
}

/** Партнёр по промокоду (только одобренный) */
export async function partnerByPromo(c: MedusaContainer, promo: string | null | undefined): Promise<PartnerRow | null> {
  const code = String(promo ?? "").trim().toUpperCase()
  // Программа выключена — промокоды партнёров не действуют и не начисляют
  if (!code || !(await getSettings(c)).enabled) return null
  const [p] = await af(c).listAffiliatePartners({ promo_code: code, status: "approved" })
  return (p as unknown as PartnerRow) ?? null
}

/** Свободный код ссылки из имени: латиница, до 20 знаков */
export async function freeCode(c: MedusaContainer, wish: string): Promise<string> {
  const tr: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ы: "y", э: "e", ю: "yu", я: "ya" }
  const base = (wish.toLowerCase().split("").map((ch) => tr[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20)) || "partner"
  for (let i = 0; i < 50; i++) {
    const code = i ? `${base}-${i + 1}` : base
    if (!(await partnerByCode(c, code))) return code
  }
  return `${base}-${Date.now().toString(36)}`
}

// ——— Клики ———

export async function trackClick(c: MedusaContainer, code: string, sub: string): Promise<PartnerRow | null> {
  // Программа выключена — ссылки партнёров ведут на сайт без запоминания партнёра
  if (!(await getSettings(c)).enabled) return null
  const p = await partnerByCode(c, code)
  if (!p || p.status !== "approved") return null
  const day = new Date().toISOString().slice(0, 10)
  const s = sub.trim().slice(0, 40)
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg.raw(
    `insert into affiliate_click (id, partner_id, day, sub, clicks, created_at, updated_at) values (?, ?, ?, ?, 1, now(), now())
     on conflict (partner_id, day, sub) where deleted_at is null do update set clicks = affiliate_click.clicks + 1, updated_at = now()`,
    [`afc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, p.id, day, s],
  )
  return p
}

// ——— Начисления ———

type OrderRow = {
  id: string; display_id: number; email: string | null; metadata?: Record<string, unknown> | null
  shipping_address?: { phone?: string | null } | null
  items?: { quantity: number; unit_price: unknown; total?: unknown; subtotal?: unknown; discount_total?: unknown; product?: { metadata?: Record<string, unknown> | null } | null }[]
}

/** Оборот партнёра за последние 30 дней (неотменённые начисления) — для повышенной ставки */
async function recentSales(c: MedusaContainer, partnerId: string): Promise<number> {
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const row = (await pg.raw(
    `select coalesce(sum(goods + outlet_goods), 0)::float as s from affiliate_commission where deleted_at is null and status <> 'canceled' and partner_id = ? and created_at > now() - interval '30 days'`,
    [partnerId],
  )).rows[0] as { s: number }
  return row.s
}

/**
 * Заказ оформлен: чей он. Промокод партнёра важнее ссылки (metadata.affiliate_ref — из cookie, ставится при оформлении).
 * Свой заказ партнёра (его почта) не засчитывается.
 */
export async function onOrderPlaced(c: MedusaContainer, orderId: string): Promise<void> {
  const [exists] = await af(c).listAffiliateCommissions({ order_id: orderId })
  if (exists) return
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "email", "metadata", "items.quantity", "items.unit_price", "items.total", "items.subtotal", "items.discount_total", "items.product.metadata"],
    filters: { id: orderId },
  })
  const o = data[0] as unknown as OrderRow | undefined
  if (!o) return
  const s = await getSettings(c)
  // Программа выключена — заказы партнёрам не начисляются
  if (!s.enabled) return
  const ref = (o.metadata?.affiliate_ref ?? null) as { code?: string; sub?: string; at?: number } | null
  let partner = await partnerByPromo(c, o.metadata?.promo_code as string | undefined)
  let source: "promo" | "link" = "promo"
  if (!partner && ref?.code && (!ref.at || Date.now() - ref.at < s.cookie_days * 86_400_000)) {
    const p = await partnerByCode(c, ref.code)
    if (p?.status === "approved") { partner = p; source = "link" }
  }
  if (!partner) return
  if (o.email && o.email.toLowerCase() === partner.email.toLowerCase()) return

  let goods = 0, outlet = 0
  for (const i of o.items ?? []) {
    // Сумма строки после скидок (цена строки уже со скидкой промокода/уровня, если она ставилась ценой)
    const sum = Number(i.total ?? Number(i.unit_price) * i.quantity)
    if (i.product?.metadata?.outlet) outlet += sum
    else goods += sum
  }
  if (goods + outlet <= 0) return
  const tier = s.tier_threshold > 0 && (await recentSales(c, partner.id)) + goods + outlet >= s.tier_threshold
  const rate = partner.rate ?? (tier ? Math.max(s.tier_rate, s.rate) : s.rate)
  const outletRate = partner.outlet_rate ?? s.outlet_rate
  const amount = r2((goods * rate + outlet * outletRate) / 100)
  await af(c).createAffiliateCommissions({
    partner_id: partner.id, order_id: o.id, order_number: o.display_id, source, sub: source === "link" ? ref?.sub || null : null,
    goods: r2(goods), outlet_goods: r2(outlet), rate, outlet_rate: outletRate, amount, status: "pending",
  })
  await sendTelegram([
    `<b>Заказ по партнёру</b> № ${o.display_id}`,
    `${esc(partner.name)} · ${source === "promo" ? `промокод ${esc(partner.promo_code ?? "")}` : `ссылка${ref?.sub ? ` «${esc(ref.sub)}»` : ""}`}`,
    `Товары ${rub(goods + outlet)}${outlet ? ` (аутлет ${rub(outlet)})` : ""} → начислено ${rub(amount)} (${rate}%${outlet ? ` / ${outletRate}%` : ""})`,
  ].join("\n"), c.resolve(ContainerRegistrationKeys.LOGGER))
}

/** Заказ получен — отсчёт срока возврата */
export async function onOrderDelivered(c: MedusaContainer, orderId: string) {
  const [m] = await af(c).listAffiliateCommissions({ order_id: orderId, status: "pending" })
  if (m && !m.delivered_at) await af(c).updateAffiliateCommissions({ id: m.id, delivered_at: new Date() })
}

/** Заказ отменён — начисление отменяется (выплаченное не трогаем) */
export async function onOrderCanceled(c: MedusaContainer, orderId: string) {
  const [m] = await af(c).listAffiliateCommissions({ order_id: orderId })
  if (m && m.status !== "paid" && m.status !== "canceled") await af(c).updateAffiliateCommissions({ id: m.id, status: "canceled", note: "Заказ отменён" })
}

/** Ночью: получено и прошёл срок возврата — подтверждаем */
export async function confirmDue(c: MedusaContainer): Promise<number> {
  const s = await getSettings(c)
  const rows = await af(c).listAffiliateCommissions({ status: "pending" }, { take: 10000 })
  const due = rows.filter((m) => m.delivered_at && Date.now() - new Date(m.delivered_at).getTime() >= s.hold_days * 86_400_000)
  for (const m of due) await af(c).updateAffiliateCommissions({ id: m.id, status: "confirmed", confirmed_at: new Date() })
  return due.length
}

// ——— Сводка и баланс ———

export type Summary = { clicks: number; orders: number; sales: number; earned: number; pending: number; confirmed: number; paid: number; requested: number; balance: number }

export async function summary(c: MedusaContainer, partnerId: string | null, from?: string, to?: string): Promise<Summary & { days: { day: string; clicks: number; orders: number; earned: number }[]; subs: { sub: string; clicks: number; orders: number; earned: number }[] }> {
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const f = from ?? new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
  const t = to ?? new Date().toISOString().slice(0, 10)
  const who = partnerId ? "and partner_id = ?" : ""
  const args = (extra: string[]): string[] => (partnerId ? [...extra, partnerId] : extra)
  const clicks = (await pg.raw(`select day, sub, sum(clicks)::int as n from affiliate_click where deleted_at is null and day between ? and ? ${who} group by day, sub`, args([f, t]))).rows as { day: string; sub: string; n: number }[]
  const comm = (await pg.raw(
    `select to_char(created_at at time zone 'Europe/Moscow', 'YYYY-MM-DD') as day, coalesce(sub, '') as sub, status, (goods + outlet_goods)::float as sales, amount::float as amount
     from affiliate_commission where deleted_at is null and (created_at at time zone 'Europe/Moscow')::date between ?::date and ?::date ${who}`, args([f, t]),
  )).rows as { day: string; sub: string; status: string; sales: number; amount: number }[]
  const live = comm.filter((x) => x.status !== "canceled")
  const all = (await pg.raw(`select status, coalesce(sum(amount), 0)::float as s from affiliate_commission where deleted_at is null ${partnerId ? "and partner_id = ?" : ""} group by status`, partnerId ? [partnerId] : [])).rows as { status: string; s: number }[]
  const by = (st: string) => all.find((x) => x.status === st)?.s ?? 0
  const requested = ((await pg.raw(`select coalesce(sum(amount), 0)::float as s from affiliate_payout where deleted_at is null and status = 'requested' ${partnerId ? "and partner_id = ?" : ""}`, partnerId ? [partnerId] : [])).rows[0] as { s: number }).s
  const dayMap = new Map<string, { day: string; clicks: number; orders: number; earned: number }>()
  for (let d = new Date(`${f}T00:00:00Z`); d <= new Date(`${t}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) {
    const k = d.toISOString().slice(0, 10)
    dayMap.set(k, { day: k, clicks: 0, orders: 0, earned: 0 })
  }
  const subMap = new Map<string, { sub: string; clicks: number; orders: number; earned: number }>()
  const sub = (k: string) => subMap.get(k) ?? subMap.set(k, { sub: k, clicks: 0, orders: 0, earned: 0 }).get(k)!
  for (const x of clicks) { const d = dayMap.get(x.day); if (d) d.clicks += x.n; sub(x.sub).clicks += x.n }
  for (const x of live) { const d = dayMap.get(x.day); if (d) { d.orders++; d.earned += x.amount } const s2 = sub(x.sub); s2.orders++; s2.earned += x.amount }
  return {
    clicks: clicks.reduce((a, x) => a + x.n, 0), orders: live.length, sales: r2(live.reduce((a, x) => a + x.sales, 0)), earned: r2(live.reduce((a, x) => a + x.amount, 0)),
    pending: r2(by("pending")), confirmed: r2(by("confirmed")), paid: r2(by("paid")), requested: r2(requested),
    // Можно вывести: подтверждено минус уже запрошенное
    balance: r2(Math.max(0, by("confirmed") - requested)),
    days: [...dayMap.values()].map((d) => ({ ...d, earned: r2(d.earned) })),
    subs: [...subMap.values()].sort((a, b) => b.earned - a.earned || b.clicks - a.clicks).map((x) => ({ ...x, earned: r2(x.earned) })),
  }
}

/** Партнёр просит выплату всего подтверждённого */
export async function requestPayout(c: MedusaContainer, p: PartnerRow) {
  const s = await getSettings(c)
  const sum = await summary(c, p.id)
  if (sum.balance < s.min_payout) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Выплата — от ${rub(s.min_payout)}, сейчас к выплате ${rub(sum.balance)}`)
  if (!p.payout_details?.trim()) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Заполните реквизиты для выплаты")
  const payout = await af(c).createAffiliatePayouts({ partner_id: p.id, amount: sum.balance, status: "requested", details: p.payout_details })
  await sendTelegram(`<b>Партнёр просит выплату</b>\n${esc(p.name)} · ${rub(sum.balance)}\nРеквизиты: ${esc(p.payout_details)}`, c.resolve(ContainerRegistrationKeys.LOGGER))
  return payout
}

/** Выплачено: подтверждённые начисления на эту сумму (от старых) помечаются выплаченными */
export async function markPayoutPaid(c: MedusaContainer, payoutId: string, note?: string | null) {
  const [p] = await af(c).listAffiliatePayouts({ id: payoutId })
  if (!p || p.status !== "requested") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Выплата не найдена или уже проведена")
  const rows = await af(c).listAffiliateCommissions({ partner_id: p.partner_id, status: "confirmed" }, { take: 10000, order: { confirmed_at: "ASC" } })
  let left = p.amount + 0.005
  for (const m of rows) {
    if (m.amount > left) break
    left -= m.amount
    await af(c).updateAffiliateCommissions({ id: m.id, status: "paid", payout_id: p.id })
  }
  await af(c).updateAffiliatePayouts({ id: p.id, status: "paid", paid_at: new Date(), note: note?.trim().slice(0, 500) || null })
}
