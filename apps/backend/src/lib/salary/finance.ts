import { MedusaContainer } from "@medusajs/framework/types"
import { SALARY_MODULE } from "../../modules/salary"
import SalaryModuleService from "../../modules/salary/service"
import { calcMonth, emptySales, Sales, SALE_TYPES, SaleType } from "./calc"
import { addMonths, loadMonthSales } from "./ms-sales"
import { loadMonthOrders, Orders } from "./ms-orders"
import { scanZeroCost, ZeroIndex } from "./ms-receipts"
import { assertMonth, currentMonth, loadMonth, loadSettings, monthSales, monthShifts } from "./salary"

/**
 * «Финансы» — внутренний учёт владельца по месяцам (только владелец, сотрудникам не отдаётся):
 * продажи, себестоимость и маржа из МойСклада, ФОТ из расчёта зарплат, расходы, которые владелец вносит сам.
 */

export type Expense = { id: string; title: string; category: string; amount: number }
/** Постоянный расход: действует каждый месяц с from по to включительно (to пусто — без конца) */
export type Recurring = Expense & { from: string; to?: string }
export type FinanceSettings = { categories: string[]; recurring: Recurring[] }
export type MonthExpenses = { items: Expense[]; /** id постоянных расходов, отключённых в этом месяце */ skip: string[] }

export const DEFAULT_CATEGORIES = [
  "Аренда", "Коммунальные услуги", "Интернет и связь", "Хозтовары", "Реклама и продвижение",
  "Упаковка и доставка", "Банк и эквайринг", "Налоги", "Сервисы и подписки", "Прочее",
]

const svc = (c: MedusaContainer): SalaryModuleService => c.resolve(SALARY_MODULE)
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const text = (v: unknown, max = 80) => String(v ?? "").trim().slice(0, max)
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const money = (v: unknown, what: string) => {
  const n = Number(v ?? 0)
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) throw new Error(`${what}: неверная сумма`)
  return Math.round(n)
}

export async function loadFinanceSettings(c: MedusaContainer): Promise<FinanceSettings> {
  const raw = await svc(c).getDoc<Partial<FinanceSettings>>("finance:settings")
  return { categories: raw?.categories?.length ? raw.categories : DEFAULT_CATEGORIES, recurring: raw?.recurring ?? [] }
}

export async function saveFinanceSettings(c: MedusaContainer, patch: Partial<FinanceSettings>): Promise<FinanceSettings> {
  const cur = await loadFinanceSettings(c)
  const next = { ...cur }
  if (patch.categories) {
    next.categories = [...new Set(patch.categories.map((x) => text(x, 60)).filter(Boolean))]
    if (!next.categories.length) throw new Error("Нужна хотя бы одна статья расходов")
  }
  if (patch.recurring) {
    next.recurring = patch.recurring.map((r) => {
      const title = text(r.title, 120)
      if (!title) throw new Error("Постоянный расход: укажите название")
      if (!MONTH.test(r.from ?? "")) throw new Error(`${title}: укажите, с какого месяца`)
      if (r.to && (!MONTH.test(r.to) || r.to < r.from)) throw new Error(`${title}: месяц окончания раньше начала`)
      return { id: text(r.id, 40) || newId("r"), title, category: text(r.category, 60) || "Прочее", amount: money(r.amount, title), from: r.from, ...(r.to ? { to: r.to } : {}) }
    })
  }
  await svc(c).putDoc("finance:settings", next)
  return next
}

export async function loadMonthExpenses(c: MedusaContainer, month: string): Promise<MonthExpenses> {
  const raw = await svc(c).getDoc<Partial<MonthExpenses>>(`expenses:${month}`)
  return { items: raw?.items ?? [], skip: raw?.skip ?? [] }
}

export async function saveMonthExpenses(c: MedusaContainer, month: string, patch: Partial<MonthExpenses>) {
  assertMonth(month)
  const cur = await loadMonthExpenses(c, month)
  const next: MonthExpenses = {
    items: patch.items ? patch.items.map((x) => {
      const title = text(x.title, 120)
      if (!title) throw new Error("Расход: укажите, за что")
      return { id: text(x.id, 40) || newId("x"), title, category: text(x.category, 60) || "Прочее", amount: money(x.amount, title) }
    }) : cur.items,
    skip: patch.skip ? patch.skip.map((x) => text(x, 40)) : cur.skip,
  }
  await svc(c).putDoc(`expenses:${month}`, next)
}

/** Расходы месяца: постоянные (если не отключены в этом месяце) + разовые */
export function monthExpenseList(fs: FinanceSettings, me: MonthExpenses, month: string) {
  const recurring = fs.recurring
    .filter((r) => r.from <= month && (!r.to || r.to >= month))
    .map((r) => ({ id: r.id, title: r.title, category: r.category, amount: r.amount, recurring: true, skipped: me.skip.includes(r.id) }))
  const once = me.items.map((x) => ({ ...x, recurring: false, skipped: false }))
  return [...recurring, ...once]
}

// ── Итоги ──

type TypeRow = {
  docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; avg_check: number
  /** Продажи до возвратов, возвраты ₽, документов, штук, % возвратов от продаж */
  gross: number; returns: number; return_docs: number; return_items: number; return_pct: number
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0)

/** Продажи, себестоимость и маржа по типам и в целом */
export function salesSummary(sales: Sales) {
  const s = { ...emptySales(), ...sales }
  const row = (t: SaleType): TypeRow => {
    const revenue = s.by_type[t], cost = s.cost?.[t] ?? 0, docs = s.docs?.[t] ?? 0, gross = s.gross?.[t] ?? revenue + s.returns[t]
    return {
      docs, items: s.items?.[t] ?? 0, revenue, cost, margin: revenue - cost, margin_pct: pct(revenue - cost, revenue), avg_check: docs ? Math.round(gross / docs) : 0,
      gross, returns: s.returns[t], return_docs: s.return_docs?.[t] ?? 0, return_items: s.return_items?.[t] ?? 0, return_pct: pct(s.returns[t], gross),
    }
  }
  const by_type = Object.fromEntries(SALE_TYPES.map((t) => [t, row(t)])) as Record<SaleType, TypeRow>
  const sum = (k: keyof TypeRow) => SALE_TYPES.reduce((a, t) => a + by_type[t][k], 0)
  const revenue = sum("revenue"), cost = sum("cost"), docs = sum("docs"), gross = sum("gross"), returns = sum("returns")
  const total: TypeRow = {
    docs, items: sum("items"), revenue, cost, margin: revenue - cost, margin_pct: pct(revenue - cost, revenue), avg_check: docs ? Math.round(gross / docs) : 0,
    gross, returns, return_docs: sum("return_docs"), return_items: sum("return_items"), return_pct: pct(returns, gross),
  }
  const channels = Object.entries(s.channel_stats ?? {}).map(([name, c]) => ({
    name, ...c, gross: c.revenue + c.returns, margin: c.revenue - c.cost, margin_pct: pct(c.revenue - c.cost, c.revenue), return_pct: pct(c.returns, c.revenue + c.returns),
    avg_check: c.docs ? Math.round((c.revenue + c.returns) / c.docs) : 0,
  })).sort((a, b) => b.revenue - a.revenue)
  return {
    by_type, total, channels,
    returned_products: Object.values(s.returned_products ?? {}).slice(0, 20),
    returned_brands: Object.entries(s.returned_brands ?? {}).map(([name, sum]) => ({ name, sum })).sort((a, b) => b.sum - a.sum).slice(0, 15),
    partner_share: { docs: pct(by_type.partner.docs, docs), revenue: pct(by_type.partner.revenue, revenue) },
    preorder: { ...s.preorder, margin: s.preorder.revenue - s.preorder.cost, margin_pct: pct(s.preorder.revenue - s.preorder.cost, s.preorder.revenue), share: pct(s.preorder.revenue, revenue), approx: !!s.preorder_approx },
    no_cost_items: s.no_cost_items ?? 0,
    services: s.services ?? 0,
    no_cost_products: Object.entries(s.no_cost_products ?? {}).map(([id, v]) => ({ id, ...v })),
  }
}

/** Отчёт владельца за месяц: продажи, маржа, ФОТ, расходы, прибыль, товары и бренды месяца */
const ORDERS_TTL = 3600_000

/** Заказы покупателей месяца: кэш на час (отгрузки идут и после месяца), ?refresh — перечитать */
/** Продажи для «Финансов» — как в МС «Прибыли и убытки» (календарный месяц по Москве, возвраты — по дате возврата) */
export async function financeSales(c: MedusaContainer, month: string, refresh = false): Promise<{ fetched_at: string; sales: Sales }> {
  const cached = await svc(c).getDoc<{ fetched_at: string; sales: Sales }>(`fsales:${month}`)
  const old = month < addMonths(currentMonth(), -1)
  if (cached && !refresh && (old || Date.now() - Date.parse(cached.fetched_at) < ORDERS_TTL)) return cached
  const doc = { fetched_at: new Date().toISOString(), sales: await loadMonthSales(c, await loadSettings(c), month, await loadManualCosts(c), "finance") }
  await svc(c).putDoc(`fsales:${month}`, doc)
  return doc
}

export async function monthOrders(c: MedusaContainer, month: string, refresh: boolean): Promise<{ fetched_at: string; orders: Orders }> {
  const cached = await svc(c).getDoc<{ fetched_at: string; orders: Orders }>(`orders:${month}`)
  if (cached && !refresh && Date.now() - Date.parse(cached.fetched_at) < ORDERS_TTL) return cached
  const doc = { fetched_at: new Date().toISOString(), orders: await loadMonthOrders(c, await loadSettings(c), month) }
  await svc(c).putDoc(`orders:${month}`, doc)
  return doc
}

const ZERO_TTL = 6 * 3600_000

/** Проверить все оприходования и приёмки на партии с ценой 0 (несколько минут): ночью и по «Обновить», если проверка старше 6 часов */
export async function zeroCostIndex(c: MedusaContainer): Promise<ZeroIndex> {
  const doc = await scanZeroCost(c)
  await svc(c).putDoc("zero-cost:index", doc)
  return doc
}

/** Себестоимость за штуку (₽), проставленная владельцем товарам, у которых её нет в МС: id товара МС → ₽ */
export async function loadManualCosts(c: MedusaContainer): Promise<Record<string, number>> {
  return (await svc(c).getDoc<{ costs: Record<string, number> }>("finance:costs"))?.costs ?? {}
}

/** Сохранить себестоимость товаров (пусто или 0 — убрать); месяц потом перечитывается из МС */
export async function saveManualCosts(c: MedusaContainer, patch: Record<string, unknown>) {
  const costs = await loadManualCosts(c)
  for (const [id, v] of Object.entries(patch ?? {})) {
    const key = text(id, 40)
    if (!key) continue
    const n = money(v, "Себестоимость")
    if (n > 0) costs[key] = n
    else delete costs[key]
  }
  await svc(c).putDoc("finance:costs", { costs })
  return costs
}

/** Отчёт владельца за месяц: продажи, маржа, ФОТ, расходы, прибыль, заказы, товары и бренды месяца */
export async function financeReport(c: MedusaContainer, month: string, refresh = false) {
  assertMonth(month)
  const settings = await loadSettings(c)
  const m = await loadMonth(c, month)
  // Для финансов — всегда свежие продажи с себестоимостью (зафиксированные при закрытии зарплаты не трогаем)
  const [sd, od] = await Promise.all([
    financeSales(c, month, refresh),
    monthOrders(c, month, refresh).then((x) => ({ ...x, error: null as string | null }))
      .catch((e: Error) => ({ fetched_at: "", orders: null, error: e.message })),
  ])
  const sales = sd.sales
  // Партии с нулевой ценой: при «Обновить» — перепроверить, если проверка старше 6 часов
  const zc = await svc(c).getDoc<ZeroIndex>("zero-cost:index")
  const zero = refresh && (!zc || Date.now() - Date.parse(zc.fetched_at) > ZERO_TTL)
    ? await zeroCostIndex(c).catch(() => zc) : zc
  // ФОТ — по продажам для зарплат (свои правила месяца и возвратов)
  const salarySales = m.closed ? null : (await monthSales(c, settings, month)).sales
  const fot = m.closed ? m.closed.result.fot : calcMonth(settings, month, m, salarySales!, await monthShifts(settings, month)).fot
  const fs = await loadFinanceSettings(c)
  const expenses = monthExpenseList(fs, await loadMonthExpenses(c, month), month)
  const expTotal = expenses.filter((x) => !x.skipped).reduce((a, x) => a + x.amount, 0)
  const byCat: Record<string, number> = {}
  for (const x of expenses) if (!x.skipped) byCat[x.category] = (byCat[x.category] ?? 0) + x.amount
  const s = salesSummary(sales)
  // Выручка как в МС «Прибыли и убытки»: товары + услуги (доставка); себестоимости у услуг нет
  const revenue = s.total.revenue + s.services
  const gross = s.total.margin + s.services
  const profit = gross - fot - expTotal
  const products = Object.entries(sales.products ?? {}).map(([id, p]) => ({ id, ...p }))
  const brands = Object.entries(sales.brands)
    .map(([name, v]) => {
      const revenue = v.own + v.partner + v.wholesale, cost = sales.brand_cost?.[name] ?? 0
      return { name, revenue, own: v.own, partner: v.partner, wholesale: v.wholesale, cost, margin: revenue - cost, margin_pct: pct(revenue - cost, revenue) }
    })
    .sort((a, b) => b.revenue - a.revenue).slice(0, 30)
  return {
    month, fetched_at: sd.fetched_at, salary_closed: !!m.closed,
    sales: s, orders: od.orders, orders_error: od.error, manual_costs: await loadManualCosts(c),
    pnl: {
      revenue, goods: s.total.revenue, services: s.services, cost: s.total.cost, gross, gross_pct: pct(gross, revenue),
      fot, fot_pct: pct(fot, revenue), expenses: expTotal, expenses_pct: pct(expTotal, revenue),
      profit, profit_pct: pct(profit, revenue),
    },
    expenses, expenses_by_category: byCat, categories: fs.categories, recurring: fs.recurring,
    top_revenue: [...products].sort((a, b) => b.revenue - a.revenue).slice(0, 20).map((p) => ({ ...p, margin_pct: pct(p.revenue - p.cost, p.revenue) })),
    top_qty: [...products].sort((a, b) => b.qty - a.qty).slice(0, 20).map((p) => ({ ...p, margin_pct: pct(p.revenue - p.cost, p.revenue) })),
    brands,
    zero_checked_at: zero?.fetched_at ?? null,
    // Проданные товары с себестоимостью, у которых хоть одна партия поступила с ценой 0 — маржа завышена
    partial_cost: Object.entries(sales.products ?? {})
      .filter(([id, p]) => p.cost > 0 && p.qty > 0 && zero?.products[id]?.length)
      .map(([id, p]) => ({ id, name: p.name, brand: p.brand, qty: p.qty, revenue: p.revenue, cost: p.cost, margin_pct: pct(p.revenue - p.cost, p.revenue), batches: zero!.products[id] }))
      .sort((a, b) => b.revenue - a.revenue),
    zero_batches: Object.fromEntries(Object.keys(sales.no_cost_products ?? {}).filter((id) => zero?.products[id]).map((id) => [id, zero!.products[id]])),
  }
}

/**
 * Свод по месяцам (до 12): только из уже загруженных продаж (без обращения к МС).
 * Месяц, который ни разу не открывали, — «нет данных».
 */
export async function financeSummary(c: MedusaContainer, months = 12) {
  const settings = await loadSettings(c)
  const fs = await loadFinanceSettings(c)
  type Row = {
    month: string; loaded: boolean; expenses: number; closed?: boolean
    orders?: number; orders_sum?: number; orders_unshipped?: number; preorders?: number
    docs?: number; revenue?: number; cost?: number; gross?: number; gross_pct?: number
    partner_docs?: number; partner_share?: number; partner_margin_pct?: number
    return_docs?: number; returns?: number; return_pct?: number; fot?: number; profit?: number; profit_pct?: number
  }
  const out: Row[] = []
  for (let i = 0; i < months; i++) {
    const month = addMonths(currentMonth(), -i)
    const m = await loadMonth(c, month)
    const sales = (await svc(c).getDoc<{ sales: Sales }>(`fsales:${month}`))?.sales ?? null
    const salarySales = (await svc(c).getDoc<{ sales: Sales }>(`sales:${month}`))?.sales
    const od = (await svc(c).getDoc<{ orders: Orders }>(`orders:${month}`))?.orders
    const exp = monthExpenseList(fs, await loadMonthExpenses(c, month), month).filter((x) => !x.skipped).reduce((a, x) => a + x.amount, 0)
    if (!sales) { out.push({ month, loaded: false, expenses: exp }); continue }
    const s = salesSummary(sales)
    const fot = m.closed ? m.closed.result.fot : salarySales ? calcMonth(settings, month, m, salarySales, await monthShifts(settings, month)).fot : 0
    const revenue = s.total.revenue + s.services
    const gross = s.total.margin + s.services
    const profit = gross - fot - exp
    out.push({
      month, loaded: true, closed: !!m.closed,
      orders: od?.total.docs, orders_sum: od?.total.sum, orders_unshipped: od?.total.unshipped, preorders: od?.preorder.docs,
      docs: s.total.docs, revenue, cost: s.total.cost, gross, gross_pct: pct(gross, revenue),
      partner_docs: s.by_type.partner.docs, partner_share: s.partner_share.revenue, partner_margin_pct: s.by_type.partner.margin_pct,
      return_docs: s.total.return_docs, returns: s.total.returns, return_pct: s.total.return_pct, fot, expenses: exp, profit, profit_pct: pct(profit, revenue),
    })
  }
  return out
}

/** Фоновое обновление из МС: текущий и прошлый месяц — каждый час, остальные за год — ночью (job finance-refresh) */
export async function refreshFinance(c: MedusaContainer, months: string[]) {
  const settings = await loadSettings(c)
  for (const month of months) {
    await monthSales(c, settings, month, true)
    await financeSales(c, month, true)
    await monthOrders(c, month, true)
  }
  if (months.length > 2) await zeroCostIndex(c)
}

const cell = (v: unknown) => {
  const s = typeof v === "number" ? String(v).replace(".", ",") : String(v ?? "")
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (lines: unknown[][]) => "﻿" + lines.map((l) => l.map(cell).join(";")).join("\r\n")

/** Месяц в CSV для Excel — его же можно отдать на анализ */
export function financeCsv(r: Awaited<ReturnType<typeof financeReport>>): string {
  const T: Record<SaleType, string> = { own: "Свои", partner: "Партнёрские", wholesale: "Опт" }
  const head = ["Продаж", "Товаров", "Продажи до возвратов", "Возвраты ₽", "Возвратов", "Возвращено штук", "Возвраты %", "Выручка", "Себестоимость", "Маржа", "Маржа %", "Средний чек"]
  const vals = (x: TypeRow) => [x.docs, x.items, x.gross, x.returns, x.return_docs, x.return_items, x.return_pct, x.revenue, x.cost, x.margin, x.margin_pct, x.avg_check]
  const L: unknown[][] = [[`Финансы за ${r.month}`], [], ["Тип", ...head]]
  for (const t of SALE_TYPES) L.push([T[t], ...vals(r.sales.by_type[t])])
  L.push(["Итого", ...vals(r.sales.total)])
  L.push([], ["Канал", "Тип", "Продаж", "Товаров", "Выручка", "Себестоимость", "Маржа %", "Средний чек", "Возвратов", "Возвраты ₽", "Возвраты %"])
  for (const c of r.sales.channels) L.push([c.name, T[c.type], c.docs, c.items, c.revenue, c.cost, c.margin_pct, c.avg_check, c.return_docs, c.returns, c.return_pct])
  L.push([], ["Доля партнёрских: продаж %", r.sales.partner_share.docs], ["Доля партнёрских: выручки %", r.sales.partner_share.revenue])
  L.push(["Предзаказы: продаж", r.sales.preorder.docs], ["Предзаказы: выручка", r.sales.preorder.revenue], ["Предзаказы: маржа %", r.sales.preorder.margin_pct])
  const p = r.pnl
  L.push([], ["Итоги"], ["Выручка", p.revenue], ["  товары", p.goods], ["  услуги (доставка)", p.services], ["Себестоимость", p.cost], ["Валовая маржа", p.gross, `${p.gross_pct} %`], ["ФОТ", p.fot, `${p.fot_pct} %`], ["Расходы", p.expenses, `${p.expenses_pct} %`], ["Прибыль", p.profit, `${p.profit_pct} %`])
  const o = r.orders
  if (o) {
    L.push([], ["Заказы покупателей (созданные в месяце)", "Заказов", "Сумма", "Отгружено", "Не отгружено"])
    L.push(["Всего (без отменённых)", o.total.docs, o.total.sum, o.total.shipped, o.total.unshipped])
    L.push(["С предзаказом", o.preorder.docs, o.preorder.sum, o.preorder.shipped, o.preorder.unshipped])
    L.push(["Отменённые", o.cancelled.docs, o.cancelled.sum])
    for (const x of o.by_state) L.push([`Статус: ${x.name}`, x.docs, x.sum, x.shipped, x.unshipped])
    for (const x of o.by_channel) L.push([`Канал: ${x.name}`, x.docs, x.sum, x.shipped, x.unshipped])
  }
  L.push([], ["Расходы", "Статья", "Сумма", "Постоянный"])
  for (const e of r.expenses) if (!e.skipped) L.push([e.title, e.category, e.amount, e.recurring ? "да" : ""])
  L.push([], ["Товары месяца", "Бренд", "Штук", "Выручка", "Себестоимость", "Маржа %"])
  for (const t of r.top_revenue) L.push([t.name, t.brand, t.qty, t.revenue, t.cost, t.margin_pct])
  L.push([], ["Без себестоимости", "Бренд", "Штук", "Выручка"])
  for (const t of r.sales.no_cost_products) L.push([t.name, t.brand, t.qty, t.revenue])
  L.push([], ["Что возвращают", "Бренд", "Штук", "Сумма"])
  for (const t of r.sales.returned_products) L.push([t.name, t.brand, t.qty, t.revenue])
  L.push([], ["Бренд", "Выручка", "Себестоимость", "Валовая маржа", "Маржа %", "Свои", "Партнёрские", "Опт"])
  for (const b of r.brands) L.push([b.name, b.revenue, b.cost, b.margin, b.margin_pct, b.own, b.partner, b.wholesale])
  return csv(L)
}

export function summaryCsv(rows: Awaited<ReturnType<typeof financeSummary>>): string {
  const L: unknown[][] = [["Месяц", "Заказов", "Сумма заказов", "Не отгружено", "Предзаказов", "Продаж (отгружено)", "Выручка", "Себестоимость", "Валовая маржа", "Маржа %", "Партнёрских продаж", "Доля партнёрских %", "Маржа партнёрских %", "Возвратов", "Возвраты ₽", "Возвраты %", "ФОТ", "Расходы", "Прибыль", "Прибыль %"]]
  for (const r of rows) {
    if (!r.loaded) { L.push([r.month, "нет данных"]); continue }
    L.push([r.month, r.orders, r.orders_sum, r.orders_unshipped, r.preorders, r.docs, r.revenue, r.cost, r.gross, r.gross_pct, r.partner_docs, r.partner_share, r.partner_margin_pct, r.return_docs, r.returns, r.return_pct, r.fot, r.expenses, r.profit, r.profit_pct])
  }
  return csv(L)
}
