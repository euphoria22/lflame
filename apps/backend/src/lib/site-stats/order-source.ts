import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { CHANNEL_LABEL, Channel } from "./source"

/**
 * Откуда пришёл покупатель конкретного заказа — по визитам из «Статистики» (site_session).
 * Считается на лету, поэтому работает и для старых заказов — всех, что оформлены после начала сбора статистики.
 *
 * Источник заказа — последний «значимый» визит этого посетителя до заказа (как в Метрике):
 * прямой заход, возврат со страницы оплаты или банка и открытие страницы заказа источником не считаются —
 * иначе почти все заказы оказались бы «Прямыми заходами» или «pay.yandex.ru».
 * Первый визит показываем отдельно: кто привёл человека на сайт впервые.
 */
export type VisitInfo = {
  source: string
  channel: string
  channel_label: string
  utm_campaign: string | null
  referrer: string | null
  landing: string
  device: string
  at: string
}
export type OrderSource = {
  /** Есть ли визиты с этим заказом */
  found: boolean
  /** Источник заказа (последний значимый визит) */
  source: VisitInfo | null
  /** Самый первый визит посетителя */
  first: VisitInfo | null
  /** Визит, в котором оформили заказ */
  order_visit: VisitInfo | null
  /** Визитов до заказа, включая визит с заказом */
  visits: number
  /** Партнёр, по чьей ссылке пришёл (metadata.affiliate_ref) */
  partner: string | null
  /** Почему нет данных */
  reason: string | null
}

type Row = { source: string; channel: string; utm_campaign: string | null; referrer: string | null; landing: string; device: string; started_at: Date | string }

/** Возврат с оплаты или банка (3-D Secure): не источник */
const PAYMENT = /(^|\.)(pay\.yandex\.ru|split\.yandex\.ru|yoomoney\.ru|tbank\.ru|tinkoff\.ru|cloudpayments\.ru|sberbank\.ru|vtb\.ru|alfabank\.ru|mirpayonline\.ru|nspk\.ru|payture\.com|cdek\.ru)$|(^|\.)(acs|3ds|3dsecure|securepay)[\w.-]*\.[a-z]+$/i
const SERVICE_PAGE = /^\/(order|checkout|account|cart|unsubscribe)(\/|$)/

export function isTechnical(r: Pick<Row, "channel" | "referrer" | "landing">): boolean {
  if (r.channel === "direct") return true
  if (r.referrer && PAYMENT.test(r.referrer)) return true
  return SERVICE_PAGE.test(r.landing)
}

const info = (r: Row): VisitInfo => ({
  source: r.source, channel: r.channel, channel_label: CHANNEL_LABEL[r.channel as Channel] ?? r.channel,
  utm_campaign: r.utm_campaign, referrer: r.referrer, landing: r.landing, device: r.device,
  at: new Date(r.started_at).toISOString(),
})

/** Источник по визитам посетителя до заказа (по времени, от первого). Последний визит — тот, где оформили заказ. */
export function attribute(visits: Row[]): Pick<OrderSource, "source" | "first" | "order_visit" | "visits"> {
  if (!visits.length) return { source: null, first: null, order_visit: null, visits: 0 }
  const sig = [...visits].reverse().find((v) => !isTechnical(v))
  const last = visits[visits.length - 1]
  return { source: info(sig ?? visits[0]), first: info(visits[0]), order_visit: info(last), visits: visits.length }
}

/** Источники для списка заказов: display_id → откуда пришёл покупатель */
export async function orderSources(container: MedusaContainer, orders: { display_id: number; created_at: Date | string; metadata?: Record<string, unknown> | null }[]): Promise<Map<number, OrderSource>> {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const out = new Map<number, OrderSource>()
  if (!orders.length) return out
  const ids = orders.map((o) => o.display_id)
  // Визит с заказом (если их несколько — самый ранний) и все визиты того же посетителя до него, не раньше чем за 90 дней
  const rows = (await pg.raw(
    `with o as (
       select distinct on (order_display_id) order_display_id as n, visitor_id, started_at
       from site_session where order_display_id = any(?) and deleted_at is null
       order by order_display_id, started_at)
     select o.n, s.source, s.channel, s.utm_campaign, s.referrer, s.landing, s.device, s.started_at
     from o join site_session s on s.visitor_id = o.visitor_id and s.deleted_at is null
       and s.started_at <= o.started_at and s.started_at > o.started_at - interval '90 days'
     order by o.n, s.started_at`, [ids]
  )).rows as (Row & { n: number })[]
  const by = new Map<number, Row[]>()
  for (const r of rows) { const l = by.get(Number(r.n)); if (l) l.push(r); else by.set(Number(r.n), [r]) }

  const since = (await pg.raw(`select min(started_at) as d from site_session where deleted_at is null`)).rows[0]?.d as Date | null
  for (const o of orders) {
    const ref = o.metadata?.affiliate_ref as { code?: string } | null | undefined
    const partner = typeof ref?.code === "string" ? ref.code : null
    const visits = by.get(o.display_id) ?? []
    const a = attribute(visits)
    let reason: string | null = null
    if (!visits.length) {
      reason = !since || new Date(o.created_at) < new Date(since)
        ? "Заказ оформлен до начала сбора статистики"
        : "Нет данных о визите: заказ создан в админке или у покупателя блокировщик рекламы"
    }
    out.set(o.display_id, { found: visits.length > 0, ...a, partner, reason })
  }
  return out
}
