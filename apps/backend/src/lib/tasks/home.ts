import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ACCOUNT_MODULE } from "../../modules/account"
import AccountModuleService from "../../modules/account/service"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { SALARY_MODULE } from "../../modules/salary"
import SalaryModuleService from "../../modules/salary/service"
import { WHOLESALE_MODULE } from "../../modules/wholesale"
import WholesaleModuleService from "../../modules/wholesale/service"
import { abandonedStats } from "../abandoned/abandoned"
import { loadCatalogItems, variantStock } from "../catalog/store-catalog"
import { moyskladTime } from "../moysklad/context"
import { salesSummary } from "../salary/finance"
import { addMonths } from "../salary/ms-sales"
import { currentMonth, loadMonth, myReport, ownerReport } from "../salary/salary"
import { Sales } from "../salary/calc"
import { omskNow } from "../shifts/shifts"
import { siteReport } from "../site-stats/report"
import { orderStats } from "../stats/order-stats"
import { loadReviews } from "../vk/reviews"
import { Actor, tasksSvc } from "./settings"
import { TaskRow } from "./tasks"

/**
 * Остальные блоки «Главной» (ТЗ, п. 9.2): опт, кого ждут при приёмке, отзывы ВК, план месяца,
 * и только для владельца — продажи, сайт, хиты, которые кончаются, работа команды, проблемы данных.
 */

/** Оптовые заявки и новые партнёры, которые ждут ответа */
export async function wholesaleWaiting(c: MedusaContainer) {
  const ws = c.resolve<WholesaleModuleService>(WHOLESALE_MODULE)
  const [orders, partners] = await Promise.all([
    ws.listWholesaleOrders({ status: "new" }, { take: 50, order: { created_at: "ASC" } }) as Promise<{ id: string; number: number; partner_id: string; kind: string; units: number; total: number; created_at: Date }[]>,
    ws.listWholesalePartners({ status: "pending" }, { take: 50 }) as Promise<{ id: string; company: string; city: string; created_at: Date }[]>,
  ])
  const names = new Map(((await ws.listWholesalePartners({ id: [...new Set(orders.map((o) => o.partner_id))] }, { take: 100 })) as { id: string; company: string }[]).map((p) => [p.id, p.company]))
  return {
    orders: orders.map((o) => ({ id: o.id, number: o.number, partner: names.get(o.partner_id) ?? "", kind: o.kind, units: o.units, created_at: new Date(o.created_at).toISOString() })),
    partners: partners.map((p) => ({ id: p.id, company: p.company, city: p.city, created_at: new Date(p.created_at).toISOString() })),
  }
}

/** «Сообщить о поступлении»: какие размеры ждут покупатели (по числу ждущих) */
export async function restockWaiting(c: MedusaContainer) {
  const acc = c.resolve<AccountModuleService>(ACCOUNT_MODULE)
  const list = (await acc.listRestockRequests({ notified_at: null }, { take: 5000 })) as { variant_id: string; product_title: string; product_handle: string; size: string }[]
  const by = new Map<string, { variant_id: string; title: string; handle: string; size: string; count: number }>()
  for (const r of list) {
    const x = by.get(r.variant_id) ?? { variant_id: r.variant_id, title: r.product_title, handle: r.product_handle, size: r.size, count: 0 }
    x.count++
    by.set(r.variant_id, x)
  }
  const rows = [...by.values()].sort((a, b) => b.count - a.count)
  return { total: list.length, rows: rows.slice(0, 15) }
}

/** Отзывы в обсуждении ВК за 7 дней */
export async function recentReviews(c: MedusaContainer) {
  const r = await loadReviews(c)
  const since = Date.now() - 7 * 86400_000
  return { url: r.url, items: r.items.filter((i) => Date.parse(i.date) >= since).slice(0, 5) }
}

/** План месяца: сотруднику — по своему расчёту (как в «Моей зарплате»), владельцу — общий */
export async function monthPlan(c: MedusaContainer, a: Actor, emp: Parameters<typeof myReport>[1] | null) {
  const month = currentMonth()
  const today = omskNow().date
  const dim = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  const daysLeft = dim - Number(today.slice(8)) + 1
  let pot: { total: number; plan: { amount: number; actual: number; done: boolean; bonus: number } } | null = null
  let fetched_at: string | null = null
  if (a.owner) {
    const r = await ownerReport(c, month)
    pot = { total: Math.round(r.result.pot.total), plan: r.result.pot.plan }
    fetched_at = r.fetched_at
  } else if (emp) {
    const r = await myReport(c, emp, month)
    if (r.pot) pot = { total: r.pot.total, plan: r.pot.plan }
    fetched_at = (r as { fetched_at?: string }).fetched_at ?? null
  }
  if (!pot) return null
  const left = Math.max(0, pot.plan.amount - pot.plan.actual)
  return { month, ...pot, left, days_left: daysLeft, per_day: daysLeft ? Math.ceil(left / daysLeft) : left, fetched_at }
}

// ── Только владелец ──

let storeToday: { at: number; date: string; revenue: number; checks: number } | null = null

/** Магазин сегодня (по Омску): розничные чеки минус возвраты из МойСклад, только чтение, кэш 5 минут */
async function shopToday(c: MedusaContainer) {
  const today = omskNow().date
  if (storeToday && storeToday.date === today && Date.now() - storeToday.at < 300_000) return storeToday
  const ms = c.resolve<MoyskladModuleService>(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) return null
  const since = moyskladTime(new Date(Date.parse(`${today}T00:00:00+06:00`)))
  const sum = async (entity: string) => {
    let total = 0, count = 0
    for (let offset = 0; ; offset += 1000) {
      const page = await ms.api.get<{ rows: { sum?: number }[] }>(`entity/${entity}`, { filter: `moment>=${since}`, limit: 1000, offset })
      for (const d of page.rows) { total += (d.sum ?? 0) / 100; count++ }
      if (page.rows.length < 1000) break
    }
    return { total, count }
  }
  const [sales, returns] = await Promise.all([sum("retaildemand"), sum("retailsalesreturn")])
  storeToday = { at: Date.now(), date: today, revenue: Math.round(sales.total - returns.total), checks: sales.count }
  return storeToday
}

const salaryDoc = <T,>(c: MedusaContainer, key: string) => c.resolve<SalaryModuleService>(SALARY_MODULE).getDoc<T>(key)

/** Продажи: сегодня (сайт и магазин), месяц из «Финансов» рядом с планом и прошлым годом */
export async function ownerSales(c: MedusaContainer) {
  const today = omskNow().date
  const dayFrom = new Date(Date.parse(`${today}T00:00:00+06:00`))
  const weekFrom = new Date(dayFrom.getTime() - 6 * 86400_000)
  const month = currentMonth()
  const [day, week, shop, fs, fsYear, m] = await Promise.all([
    orderStats(c, dayFrom, new Date()),
    orderStats(c, weekFrom, new Date()),
    shopToday(c).catch(() => null),
    salaryDoc<{ fetched_at: string; sales: Sales }>(c, `fsales:${month}`),
    salaryDoc<{ fetched_at: string; sales: Sales }>(c, `fsales:${addMonths(month, -12)}`),
    loadMonth(c, month),
  ])
  const total = (s?: { sales: Sales } | null) => (s ? salesSummary(s.sales).total.revenue : null)
  // Прошлый год — тот же отрезок месяца (до сегодняшнего числа), если месяц прошлого года загружен целиком
  const part = Number(today.slice(8)) / new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  return {
    today: { site: { orders: day.summary.orders, revenue: day.summary.revenue }, shop },
    week: { site: { orders: week.summary.orders, revenue: week.summary.revenue } },
    month: {
      month, revenue: total(fs), own: fs ? fs.sales.by_type.own : null, fetched_at: fs?.fetched_at ?? null,
      plan: m.plan.amount || null,
      year_ago: total(fsYear), year_ago_part: fsYear ? Math.round((total(fsYear) ?? 0) * part) : null,
    },
  }
}

/** Сайт: посетители и конверсия сегодня и за 7 дней, брошенные корзины за 30 дней */
export async function ownerSite(c: MedusaContainer) {
  // Посещаемость считается по Москве (как в «Аналитике»): число и начало дня — московские. Омское число здесь давало
  // с 21:00 по Москве «сегодня» с завтрашней полуночи — и ноль посетителей
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
  const dayFrom = new Date(Date.parse(`${today}T00:00:00+03:00`))
  const [day, week, carts] = await Promise.all([
    siteReport(c, dayFrom, new Date()).catch(() => null),
    siteReport(c, new Date(dayFrom.getTime() - 6 * 86400_000), new Date()).catch(() => null),
    abandonedStats(c).catch(() => null),
  ])
  const pick = (r: Awaited<ReturnType<typeof siteReport>> | null) => (r ? { visitors: r.summary.visitors, visits: r.summary.visits, orders: r.summary.orders, conversion: r.summary.conversion, prev_visitors: r.summary.prev_visitors } : null)
  return { today: pick(day), week: pick(week), carts }
}

/** Хиты, которые кончаются: хорошо продаются (сайт и магазин), а в наличии осталось 1–2 размера или 1–2 штуки */
export async function runningOut(c: MedusaContainer) {
  const items = await loadCatalogItems(c)
  const rows = items
    .filter((i) => !i.preorder && (i.sales_units ?? 0) >= 3)
    .map((i) => ({ i, left: i.sizes.filter((s) => s.in_stock) }))
    .filter(({ i, left }) => left.length > 0 && (left.length <= 2 || (i.stock_units ?? 0) <= 2))
    .sort((a, b) => (b.i.sales_units ?? 0) - (a.i.sales_units ?? 0))
    .slice(0, 12)
  const stock = await variantStock(c, rows.flatMap((r) => r.left.map((s) => s.variant_id)))
  return rows.map(({ i, left }) => ({
    id: i.id, title: i.title, handle: i.handle, thumbnail: i.thumbnail, sold: i.sales_units ?? 0,
    left: left.map((s) => ({ size: s.size, qty: stock.get(s.variant_id) ?? 0 })),
  }))
}

/** Работа команды за 7 дней: кто сколько отметил, что просрочено */
export async function teamWork(c: MedusaContainer) {
  const today = omskNow().date
  const [done, overdue] = await Promise.all([
    tasksSvc(c).listStaffTasks({ status: "done", done_at: { $gte: new Date(Date.now() - 7 * 86400_000) } }, { take: 3000 }) as unknown as Promise<TaskRow[]>,
    tasksSvc(c).listStaffTasks({ status: "open", date: { $lt: today } }, { take: 1000 }) as unknown as Promise<TaskRow[]>,
  ])
  const by = new Map<string, number>()
  for (const t of done) {
    // Отметки по витринам — каждая отдельно: задачу «закончился» могли делать двое
    const checks = (t.checks as { done_by: string | null }[] | null) ?? []
    if (checks.length) for (const x of checks) { if (x.done_by) by.set(x.done_by, (by.get(x.done_by) ?? 0) + 1) }
    else if (t.done_by) by.set(t.done_by, (by.get(t.done_by) ?? 0) + 1)
  }
  return {
    people: [...by.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    done: done.length,
    overdue: overdue.filter((t) => t.kind === "recurring" || t.kind === "manual").map((t) => ({ id: t.id, title: t.title, date: t.date })).slice(0, 20),
    overdue_stock: overdue.filter((t) => t.kind === "stock_out" || t.kind === "stock_back").length,
  }
}

type Run = { kind: string; status: string; error: string | null; started_at: string }

/** Проблемы данных: ошибки синхронизации, товары с проблемами, себестоимость */
export async function dataProblems(c: MedusaContainer) {
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const [problems, runs, zero, fs] = await Promise.all([
    pg.raw(`select count(*)::int as n from product where deleted_at is null and status = 'published' and jsonb_array_length(coalesce(metadata->'problems', '[]'::jsonb)) > 0`).then((r: { rows: { n: number }[] }) => r.rows[0]?.n ?? 0).catch(() => null),
    pg.raw(`select kind, status, error, started_at from moysklad_sync_run where started_at > now() - interval '1 day' order by started_at desc limit 20`).then((r: { rows: Run[] }) => r.rows).catch((): Run[] => []),
    salaryDoc<{ products?: Record<string, unknown> }>(c, "zero-cost:index").catch(() => null),
    salaryDoc<{ sales: Sales }>(c, `fsales:${currentMonth()}`).catch(() => null),
  ])
  const lastFail = runs.find((r) => r.status === "failed")
  const lastOk = runs.find((r) => r.status === "success" || r.status === "partial")
  const zeroCount = zero?.products ? Object.keys(zero.products).length : null
  return {
    products_with_problems: problems,
    sync_failed: lastFail && (!lastOk || lastFail.started_at > lastOk.started_at) ? { kind: lastFail.kind, error: lastFail.error, at: lastFail.started_at } : null,
    no_cost_items: fs?.sales.no_cost_items ?? null,
    zero_cost_docs: zeroCount,
  }
}
