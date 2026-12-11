import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { classify } from "./source"

/**
 * Сбор визитов с сайта для «Статистики»: визит (вкладка до 30 минут тишины), страницы, товары, корзины,
 * оформление, заказ, поиск. Витрина присылает события пачкой; устройство и номер посетителя считает она же.
 */
export type SiteEvent =
  | { t: "pv"; path: string }
  | { t: "pr"; h: string }
  | { t: "ac"; h: string }
  | { t: "co" }
  | { t: "or"; n: number | string }
  | { t: "sr"; q: string }
  | { t: "hb" }

export type CollectInput = {
  sid: string
  vid: string
  device: string
  os?: string | null
  browser?: string | null
  country?: string | null
  start: { ref?: string | null; landing?: string | null; utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null; yclid?: boolean }
  events: SiteEvent[]
}

const ID = /^[A-Za-z0-9_-]{8,64}$/
const HANDLE = /^[a-z0-9][a-z0-9-]{0,199}$/
const DEVICES = new Set(["mobile", "tablet", "desktop"])
const mskDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })

/** Адрес страницы без параметров и лишнего: /men/kurtki, /product/… */
export function cleanPath(p: unknown): string | null {
  if (typeof p !== "string" || !p.startsWith("/")) return null
  const path = p.split(/[?#]/)[0].replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1").slice(0, 200)
  return /^\/[\p{L}\p{N}/_.~%-]*$/u.test(path) ? decodeURIComponentSafe(path) : null
}
function decodeURIComponentSafe(s: string) {
  try { return decodeURIComponent(s) } catch { return s }
}
const short = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null)

export async function collect(container: MedusaContainer, input: CollectInput, now = new Date()): Promise<boolean> {
  if (!ID.test(input.sid ?? "") || !ID.test(input.vid ?? "") || !Array.isArray(input.events)) return false
  const events = input.events.slice(0, 100)
  if (!events.length) return false

  let pageviews = 0, productViews = 0, carts = 0, checkout = false
  let order: number | null = null
  const pages = new Map<string, number>()
  const products = new Map<string, { v: number; a: number }>()
  const searches = new Map<string, number>()
  for (const e of events) {
    if (e?.t === "pv") {
      const p = cleanPath(e.path)
      if (!p) continue
      pageviews++
      pages.set(p, (pages.get(p) ?? 0) + 1)
    } else if ((e?.t === "pr" || e?.t === "ac") && typeof e.h === "string" && HANDLE.test(e.h)) {
      const r = products.get(e.h) ?? { v: 0, a: 0 }
      if (e.t === "pr") { r.v++; productViews++ } else { r.a++; carts++ }
      products.set(e.h, r)
    } else if (e?.t === "co") checkout = true
    else if (e?.t === "or") {
      const n = Number(String(e.n).replace(/\D/g, "").slice(0, 9))
      if (n > 0) order = n
    } else if (e?.t === "sr") {
      const q = short(e.q, 100)?.toLowerCase().replace(/\s+/g, " ")
      if (q) searches.set(q, (searches.get(q) ?? 0) + 1)
    }
  }

  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const day = mskDay(now)
  const s = input.start ?? {}
  const src = classify({ ref: short(s.ref, 500), utm_source: short(s.utm_source, 60), utm_medium: short(s.utm_medium, 60), yclid: s.yclid === true })
  const landing = cleanPath(s.landing) ?? [...pages.keys()][0] ?? "/"
  const device = DEVICES.has(input.device) ? input.device : "desktop"

  const res = await pg.raw(
    `insert into site_session (id, sid, visitor_id, day, started_at, last_at, source, channel, utm_campaign, referrer, landing, device, os, browser, country,
       pageviews, product_views, carts, checkout, order_display_id)
     values ('ss_' || md5(random()::text || clock_timestamp()::text), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (sid) do update set last_at = greatest(site_session.last_at, excluded.last_at),
       pageviews = site_session.pageviews + excluded.pageviews, product_views = site_session.product_views + excluded.product_views,
       carts = site_session.carts + excluded.carts, checkout = site_session.checkout or excluded.checkout,
       order_display_id = coalesce(excluded.order_display_id, site_session.order_display_id),
       country = coalesce(site_session.country, excluded.country), updated_at = now()
     returning (xmax = 0) as inserted`,
    [input.sid, input.vid, day, now, now, src.source, src.channel, short(s.utm_campaign, 100), src.referrer, landing, device,
      short(input.os, 40), short(input.browser, 40), typeof input.country === "string" && /^[A-Z]{2}$/.test(input.country) ? input.country : null, pageviews, productViews, carts, checkout, order]
  )
  const inserted = Boolean(res.rows?.[0]?.inserted)

  for (const [path, views] of pages) {
    await pg.raw(
      `insert into site_page_daily (id, day, path, views, entries) values ('spd_' || md5(random()::text || clock_timestamp()::text), ?, ?, ?, ?)
       on conflict (day, path) do update set views = site_page_daily.views + excluded.views, entries = site_page_daily.entries + excluded.entries, updated_at = now()`,
      [day, path, views, inserted && path === landing ? 1 : 0]
    )
  }
  for (const [handle, r] of products) {
    await pg.raw(
      `insert into site_product_daily (id, day, handle, views, carts) values ('sprd_' || md5(random()::text || clock_timestamp()::text), ?, ?, ?, ?)
       on conflict (day, handle) do update set views = site_product_daily.views + excluded.views, carts = site_product_daily.carts + excluded.carts, updated_at = now()`,
      [day, handle, r.v, r.a]
    )
  }
  for (const [query, count] of searches) {
    await pg.raw(
      `insert into site_search_daily (id, day, query, count) values ('ssd_' || md5(random()::text || clock_timestamp()::text), ?, ?, ?)
       on conflict (day, query) do update set count = site_search_daily.count + excluded.count, updated_at = now()`,
      [day, query, count]
    )
  }
  return true
}
