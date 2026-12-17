import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { orderSources } from "./order-source"
import { CHANNEL_LABEL, Channel } from "./source"

/**
 * Отчёт о посещаемости для «Статистики»: визиты, посетители, отказы, время на сайте, источники, воронка до заказа.
 * Заказы и выручка — из настоящих заказов магазина; визит связан с заказом, если заказ оформлен в этой вкладке.
 */
export type Row = { key: string; visits: number; visitors: number; bounce: number; orders: number; revenue: number; conversion: number }
export type SiteReport = {
  summary: {
    visits: number; visitors: number; new_visitors: number; pageviews: number; pages_per_visit: number
    avg_duration: number; bounce: number; mobile: number; orders: number; revenue: number; conversion: number
    prev_visits: number; prev_visitors: number; prev_conversion: number; since: string | null
  }
  funnel: { key: string; label: string; visits: number }[]
  by_day: { key: string; visits: number; visitors: number; orders: number }[]
  by_hour: number[]
  channels: Row[]
  sources: Row[]
  campaigns: Row[]
  devices: Row[]
  os: Row[]
  browsers: Row[]
  landings: Row[]
  /** Страны по IP: «—» — не определилась (визиты до 12.12.2026 и адреса без страны) */
  countries: Row[]
  /** Страны по каждому источнику и каналу (ключ — название строки в «Источниках» и «Каналах»): откуда, например, пришёл трафик рекламы Facebook */
  source_countries: Record<string, Row[]>
  channel_countries: Record<string, Row[]>
  pages: { key: string; views: number; entries: number }[]
  products: { key: string; title: string; views: number; carts: number }[]
  searches: { key: string; count: number }[]
  /** Заказы периода с источником: последние сверху (ТЗ, п. 9.8) */
  order_sources: { id: string; n: number; at: string; total: number; source: string | null; channel: string | null; first: string | null; visits: number; reason: string | null }[]
}

type Session = {
  visitor_id: string; started_at: Date; last_at: Date; source: string; channel: string; utm_campaign: string | null
  landing: string; device: string; os: string | null; browser: string | null; country: string | null; pageviews: number; product_views: number
  carts: number; checkout: boolean; order_display_id: number | null
}

const DEVICE: Record<string, string> = { mobile: "Телефоны", tablet: "Планшеты", desktop: "Компьютеры" }
const mskDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
const mskHour = (d: Date) => Number(d.toLocaleString("en-GB", { timeZone: "Europe/Moscow", hour: "2-digit", hour12: false })) % 24
const num = (v: unknown) => {
  const n = Number(typeof v === "object" && v !== null && "numeric" in (v as object) ? (v as { numeric: unknown }).numeric : v)
  return Number.isFinite(n) ? n : 0
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0)
/** Отказ: одна страница и меньше 15 секунд на сайте (как в Метрике) */
const isBounce = (s: Session) => s.pageviews <= 1 && new Date(s.last_at).getTime() - new Date(s.started_at).getTime() < 15000

async function sessions(container: MedusaContainer, from: Date, to: Date): Promise<Session[]> {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return (await pg.raw(
    `select visitor_id, started_at, last_at, source, channel, utm_campaign, landing, device, os, browser, country, pageviews, product_views, carts, checkout, order_display_id
     from site_session where started_at >= ? and started_at < ? and deleted_at is null`, [from, to]
  )).rows as Session[]
}

async function orders(container: MedusaContainer, from: Date, to: Date) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order", fields: ["id", "display_id", "created_at", "status", "total", "metadata"],
    filters: { created_at: { $gte: from, $lt: to } }, pagination: { take: 20000 },
  })
  return (data as { id: string; display_id: number | string; created_at: string | Date; status: string; total?: unknown; metadata: Record<string, unknown> | null }[])
    .filter((o) => o.status !== "canceled")
    .map((o) => ({ id: o.id, n: Number(o.display_id), day: mskDay(new Date(o.created_at)), at: o.created_at, total: num(o.total), metadata: o.metadata }))
}

function group(list: Session[], key: (s: Session) => string | null, revenueOf: (s: Session) => number, limit = 20): Row[] {
  const map = new Map<string, { visits: number; v: Set<string>; bounce: number; orders: number; revenue: number }>()
  for (const s of list) {
    const k = key(s)
    if (!k) continue
    const r = map.get(k) ?? { visits: 0, v: new Set<string>(), bounce: 0, orders: 0, revenue: 0 }
    r.visits++
    r.v.add(s.visitor_id)
    if (isBounce(s)) r.bounce++
    const rev = revenueOf(s)
    if (s.order_display_id && rev >= 0) { r.orders++; r.revenue += rev }
    map.set(k, r)
  }
  return [...map.entries()]
    .map(([k, r]) => ({ key: k, visits: r.visits, visitors: r.v.size, bounce: pct(r.bounce, r.visits), orders: r.orders, revenue: Math.round(r.revenue), conversion: pct(r.orders, r.visits) }))
    .sort((a, b) => b.visits - a.visits || b.revenue - a.revenue)
    .slice(0, limit)
}

export async function siteReport(container: MedusaContainer, from: Date, to: Date): Promise<SiteReport> {
  const span = to.getTime() - from.getTime()
  const prevFrom = new Date(from.getTime() - span)
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const fromDay = mskDay(from), toDay = mskDay(new Date(to.getTime() - 1))
  const [list, prev, ords, prevOrds] = await Promise.all([sessions(container, from, to), sessions(container, prevFrom, from), orders(container, from, to), orders(container, prevFrom, from)])

  // Выручка визита — сумма заказа, оформленного в нём (заказ считается один раз)
  const totals = new Map(ords.map((o) => [o.n, o.total]))
  const counted = new Set<number>()
  const revenueOf = (s: Session) => {
    if (!s.order_display_id || !totals.has(s.order_display_id)) return -1
    if (counted.has(s.order_display_id)) return 0
    counted.add(s.order_display_id)
    return totals.get(s.order_display_id)!
  }
  const linked = new Map<Session, number>()
  for (const s of list) linked.set(s, revenueOf(s))
  const rev = (s: Session) => linked.get(s) ?? -1

  const visitors = new Set(list.map((s) => s.visitor_id))
  let newVisitors = 0
  if (visitors.size) {
    const r = (await pg.raw(
      `select count(*)::int as n from (select visitor_id, min(started_at) as first from site_session
         where visitor_id = any(?) and deleted_at is null group by visitor_id) t where t.first >= ?`, [[...visitors], from]
    )).rows[0]
    newVisitors = r?.n ?? 0
  }
  const pageviews = list.reduce((a, s) => a + s.pageviews, 0)
  const duration = list.reduce((a, s) => a + Math.max(0, new Date(s.last_at).getTime() - new Date(s.started_at).getTime()), 0)

  const byDay = new Map<string, { key: string; visits: number; v: Set<string>; orders: number }>()
  for (let t = from.getTime(); t < to.getTime(); t += 86400000) {
    const k = mskDay(new Date(t))
    byDay.set(k, { key: k, visits: 0, v: new Set(), orders: 0 })
  }
  const hours = Array(24).fill(0) as number[]
  for (const s of list) {
    const d = byDay.get(mskDay(new Date(s.started_at)))
    if (d) { d.visits++; d.v.add(s.visitor_id) }
    hours[mskHour(new Date(s.started_at))]++
  }
  for (const o of ords) { const d = byDay.get(o.day); if (d) d.orders++ }

  const [pages, products, searches, first] = await Promise.all([
    pg.raw(`select path as key, sum(views)::int as views, sum(entries)::int as entries from site_page_daily
             where day >= ? and day <= ? and deleted_at is null group by path order by views desc limit 15`, [fromDay, toDay]),
    pg.raw(`select d.handle as key, coalesce(max(p.title), d.handle) as title, sum(d.views)::int as views, sum(d.carts)::int as carts
             from site_product_daily d left join product p on p.handle = d.handle and p.deleted_at is null
             where d.day >= ? and d.day <= ? and d.deleted_at is null group by d.handle order by views desc limit 15`, [fromDay, toDay]),
    pg.raw(`select query as key, sum(count)::int as count from site_search_daily
             where day >= ? and day <= ? and deleted_at is null group by query order by count desc limit 15`, [fromDay, toDay]),
    pg.raw(`select min(day) as d from site_session where deleted_at is null`),
  ])

  // Заказы с источником — последние 200 за период
  const recent = [...ords].sort((a, b) => b.n - a.n).slice(0, 200)
  const srcs = await orderSources(container, recent.map((o) => ({ display_id: o.n, created_at: o.at, metadata: o.metadata })))

  const prevVisits = prev.length
  const sources = group(list, (s) => s.source, rev, 50)
  const channelOf = (s: Session) => CHANNEL_LABEL[s.channel as Channel] ?? s.channel
  const country = (s: Session) => s.country ?? "—"
  const countriesBy = (key: (s: Session) => string) => {
    const by = new Map<string, Session[]>()
    for (const s of list) { const k = key(s), l = by.get(k); if (l) l.push(s); else by.set(k, [s]) }
    return Object.fromEntries([...by].map(([k, l]) => [k, group(l, country, rev, 30)]))
  }
  return {
    summary: {
      visits: list.length,
      visitors: visitors.size,
      new_visitors: newVisitors,
      pageviews,
      pages_per_visit: list.length ? Math.round((pageviews / list.length) * 10) / 10 : 0,
      avg_duration: list.length ? Math.round(duration / list.length / 1000) : 0,
      bounce: pct(list.filter(isBounce).length, list.length),
      mobile: pct(list.filter((s) => s.device !== "desktop").length, list.length),
      orders: ords.length,
      revenue: Math.round(ords.reduce((a, o) => a + o.total, 0)),
      conversion: pct(ords.length, list.length),
      prev_visits: prevVisits,
      prev_visitors: new Set(prev.map((s) => s.visitor_id)).size,
      prev_conversion: pct(prevOrds.length, prevVisits),
      since: (first.rows[0]?.d as string | null) ?? null,
    },
    funnel: [
      { key: "visit", label: "Зашли на сайт", visits: list.length },
      { key: "product", label: "Смотрели товар", visits: list.filter((s) => s.product_views > 0).length },
      { key: "cart", label: "Добавили в корзину", visits: list.filter((s) => s.carts > 0).length },
      { key: "checkout", label: "Начали оформление", visits: list.filter((s) => s.checkout).length },
      { key: "order", label: "Оформили заказ", visits: list.filter((s) => s.order_display_id).length },
    ],
    by_day: [...byDay.values()].map((d) => ({ key: d.key, visits: d.visits, visitors: d.v.size, orders: d.orders })),
    by_hour: hours,
    channels: group(list, channelOf, rev),
    sources,
    campaigns: group(list, (s) => s.utm_campaign, rev),
    devices: group(list, (s) => DEVICE[s.device] ?? s.device, rev),
    os: group(list, (s) => s.os ?? "Другие", rev, 10),
    browsers: group(list, (s) => s.browser ?? "Другие", rev, 10),
    landings: group(list, (s) => s.landing, rev, 15),
    countries: group(list, country, rev, 30),
    source_countries: countriesBy((s) => s.source),
    channel_countries: countriesBy(channelOf),
    pages: pages.rows,
    products: products.rows,
    searches: searches.rows,
    order_sources: recent.map((o) => {
      const x = srcs.get(o.n)
      return {
        id: o.id, n: o.n, at: new Date(o.at).toISOString(), total: Math.round(o.total),
        source: x?.source?.source ?? (x?.partner ? `Партнёр ${x.partner}` : null), channel: x?.source?.channel_label ?? null,
        first: x?.first && x.source && x.first.at !== x.source.at ? x.first.source : null,
        visits: x?.visits ?? 0, reason: x?.source ? null : x?.reason ?? null,
      }
    }),
  }
}
