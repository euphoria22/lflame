import { MedusaContainer } from "@medusajs/framework/types"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { idFromHref } from "./types"

/**
 * Сверка МойСклад (ТЗ, п. 9.11): ищет ошибки учёта за месяц, квартал, год или за всё время.
 * Только чтение МС (GET). Документы берутся «шапками» (без позиций) — по 1000 за запрос, себестоимость — из отчёта
 * «Прибыльность по модификациям». Суммы МС — в копейках, наружу отдаём рубли.
 */

type Meta = { href: string; type?: string }
type Ref = { meta: Meta } | undefined

export type MsOrder = { id: string; name: string; moment: string; sum: number; payedSum?: number; shippedSum?: number; state?: Ref; salesChannel?: Ref; agent?: Ref; applicable?: boolean }
export type MsDemand = { id: string; name: string; moment: string; sum: number; payedSum?: number; customerOrder?: Ref; salesChannel?: Ref; agent?: Ref; applicable?: boolean }
export type MsReturn = { id: string; name: string; moment: string; sum: number; payedSum?: number; demand?: Ref; agent?: Ref; applicable?: boolean }
export type MsPayment = { id: string; name: string; moment: string; sum: number; operations?: { meta: Meta }[]; agent?: Ref; applicable?: boolean }
export type MsProfitRow = { assortment?: { meta: Meta; name?: string; code?: string; article?: string }; sellQuantity?: number; sellSum?: number; sellCostSum?: number }

export type ReconInput = {
  orders: MsOrder[]
  demands: MsDemand[]
  returns: MsReturn[]
  retailReturns: MsReturn[]
  payments: (MsPayment & { kind: "paymentin" | "cashin" })[]
  profit: MsProfitRow[]
  /** id статуса заказа → название */
  states: Map<string, string>
  /** «Сейчас» для проверки «давно не отгружен» */
  now: Date
}

export type Severity = "error" | "warn" | "info"
export type Check = { code: string; title: string; hint: string; severity: Severity }

export const CHECKS: Check[] = [
  { code: "overshipped", severity: "error", title: "Отгружено больше, чем в заказе", hint: "Сумма отгрузок по заказу больше суммы заказа: лишняя отгрузка, задвоение или не тот заказ." },
  { code: "cancelled_shipped", severity: "error", title: "Заказ отменён, но есть отгрузка", hint: "Либо заказ не отменён на самом деле, либо отгрузку нужно удалить или оформить возврат." },
  { code: "zero_cost", severity: "error", title: "Продано без себестоимости", hint: "У товара нет закупочной цены в приёмке или оприходовании — прибыль по нему завышена." },
  { code: "zero_price", severity: "error", title: "Продано за 0 ₽", hint: "В отгрузке или чеке цена товара 0 ₽." },
  { code: "return_no_demand", severity: "error", title: "Возврат не связан с отгрузкой", hint: "Возврат покупателя оформлен без отгрузки — не видно, к какой продаже он относится." },
  { code: "return_gt_demand", severity: "error", title: "Возврат больше отгрузки", hint: "Сумма возвратов по отгрузке больше самой отгрузки." },
  { code: "unpaid", severity: "warn", title: "Отгружено, но не оплачено", hint: "Товар отдан, денег (или привязанного платежа) нет. Если оплата была — привяжите платёж к заказу." },
  { code: "overpaid", severity: "warn", title: "Оплачено больше суммы заказа", hint: "Переплата или платёж привязан не к тому заказу." },
  { code: "cancelled_paid", severity: "warn", title: "Заказ отменён, но есть оплата", hint: "Деньги нужно вернуть или перенести на другой заказ." },
  { code: "demand_no_order", severity: "warn", title: "Отгрузка без заказа", hint: "Отгрузка создана не из заказа покупателя." },
  { code: "partly_shipped", severity: "warn", title: "Заказ отгружен не полностью", hint: "Отгружено меньше суммы заказа больше 14 дней назад: поправьте заказ или допоставьте." },
  { code: "not_shipped", severity: "warn", title: "Заказ давно не отгружен", hint: "Заказ старше 14 дней без отгрузки (кроме предзаказов и отменённых)." },
  { code: "payment_unlinked", severity: "warn", title: "Платёж не привязан к документу", hint: "Входящий платёж или приходный ордер без заказа / отгрузки — непонятно, за что деньги." },
  { code: "no_channel", severity: "warn", title: "Без канала продаж", hint: "Без канала продажа не попадает в нужный тип в «Финансах» и зарплатах." },
  { code: "below_cost", severity: "info", title: "Продано дешевле себестоимости", hint: "Не ошибка, если это распродажа, — но проверьте цену и себестоимость." },
  { code: "return_not_refunded", severity: "info", title: "Деньги по возврату не выплачены", hint: "Возврат покупателя без исходящего платежа / расходного ордера." },
  { code: "retail_return_no_receipt", severity: "info", title: "Возврат в кассе без чека продажи", hint: "Розничный возврат не связан с чеком продажи." },
  { code: "not_applicable", severity: "info", title: "Документ не проведён", hint: "Непроведённый документ не учитывается в остатках и отчётах." },
]

export type IssueDoc = { type: string; id: string; name: string; moment: string; agent_id?: string | null; agent?: string }
export type Issue = { code: string; doc: IssueDoc; text: string; amount: number }

const CANCELLED = /отмен|отказ|cancel/i
const PREORDER = /предзаказ|pre-?order/i
const DAY = 86_400_000
const rub = (k?: number) => Math.round((k ?? 0)) / 100
const fmt = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const agentOf = (d: { agent?: Ref }) => idFromHref(d.agent?.meta.href)
const docOf = (type: string, d: { id: string; name: string; moment: string; agent?: Ref }): IssueDoc =>
  ({ type, id: d.id, name: d.name, moment: d.moment, agent_id: agentOf(d) })
/** Время МС «2026-12-01 10:00:00.000» (Москва) → Date */
const msDate = (m: string) => new Date(`${m.slice(0, 19).replace(" ", "T")}+03:00`)

/** Все ошибки учёта по загруженным документам. Чистая функция — проверяется тестами. */
export function findIssues(x: ReconInput): Issue[] {
  const out: Issue[] = []
  const add = (code: string, doc: IssueDoc, text: string, amount = 0) => out.push({ code, doc, text, amount: Math.round(amount * 100) / 100 })

  // Оплаты отгрузок по заказу: платёж могли привязать и к отгрузке, а не к заказу
  const demandPaidByOrder = new Map<string, number>()
  for (const d of x.demands) {
    const oid = idFromHref(d.customerOrder?.meta.href)
    if (oid && d.applicable !== false) demandPaidByOrder.set(oid, (demandPaidByOrder.get(oid) ?? 0) + rub(d.payedSum))
  }

  for (const o of x.orders) {
    const doc = docOf("customerorder", o)
    if (o.applicable === false) { add("not_applicable", doc, `Заказ на ${fmt(rub(o.sum))} не проведён`, rub(o.sum)); continue }
    const sum = rub(o.sum), shipped = rub(o.shippedSum), paid = Math.max(rub(o.payedSum), demandPaidByOrder.get(o.id) ?? 0)
    const state = x.states.get(idFromHref(o.state?.meta.href) ?? "") ?? ""
    const cancelled = CANCELLED.test(state)
    const old = x.now.getTime() - msDate(o.moment).getTime() > 14 * DAY
    if (cancelled) {
      if (shipped > 0) add("cancelled_shipped", doc, `Статус «${state}», отгружено ${fmt(shipped)}`, shipped)
      if (paid > 0) add("cancelled_paid", doc, `Статус «${state}», оплачено ${fmt(paid)}`, paid)
      continue
    }
    if (shipped > sum + 1) add("overshipped", doc, `Заказ на ${fmt(sum)}, отгружено на ${fmt(shipped)}`, shipped - sum)
    else if (shipped > 0 && shipped < sum - 1 && old) add("partly_shipped", doc, `Заказ на ${fmt(sum)}, отгружено ${fmt(shipped)}${state ? ` · «${state}»` : ""}`, sum - shipped)
    else if (shipped === 0 && sum > 0 && old && !PREORDER.test(state)) add("not_shipped", doc, `Заказ на ${fmt(sum)} не отгружен${state ? ` · «${state}»` : ""}`, sum)
    if (shipped > paid + 1) add("unpaid", doc, `Отгружено ${fmt(shipped)}, оплачено ${fmt(paid)}`, shipped - paid)
    if (paid > sum + 1) add("overpaid", doc, `Заказ на ${fmt(sum)}, оплачено ${fmt(paid)}`, paid - sum)
    if (!o.salesChannel) add("no_channel", doc, `Заказ на ${fmt(sum)} без канала продаж`, sum)
  }

  const demandSum = new Map<string, MsDemand>()
  for (const d of x.demands) {
    const doc = docOf("demand", d)
    demandSum.set(d.id, d)
    if (d.applicable === false) { add("not_applicable", doc, `Отгрузка на ${fmt(rub(d.sum))} не проведена`, rub(d.sum)); continue }
    if (!d.customerOrder) {
      add("demand_no_order", doc, `Отгрузка на ${fmt(rub(d.sum))} без заказа`, rub(d.sum))
      // Без заказа оплату видно только у самой отгрузки
      if (rub(d.sum) > rub(d.payedSum) + 1) add("unpaid", doc, `Отгрузка на ${fmt(rub(d.sum))}, оплачено ${fmt(rub(d.payedSum))}`, rub(d.sum) - rub(d.payedSum))
      if (!d.salesChannel) add("no_channel", doc, `Отгрузка на ${fmt(rub(d.sum))} без канала продаж`, rub(d.sum))
    }
  }

  const returnedByDemand = new Map<string, { sum: number; docs: MsReturn[] }>()
  for (const r of x.returns) {
    const doc = docOf("salesreturn", r)
    if (r.applicable === false) { add("not_applicable", doc, `Возврат на ${fmt(rub(r.sum))} не проведён`, rub(r.sum)); continue }
    const did = idFromHref(r.demand?.meta.href)
    if (!did) add("return_no_demand", doc, `Возврат на ${fmt(rub(r.sum))} без отгрузки`, rub(r.sum))
    else {
      const g = returnedByDemand.get(did) ?? { sum: 0, docs: [] }
      g.sum += rub(r.sum); g.docs.push(r)
      returnedByDemand.set(did, g)
    }
    if (rub(r.sum) > rub(r.payedSum) + 1) add("return_not_refunded", doc, `Возврат на ${fmt(rub(r.sum))}, выплачено ${fmt(rub(r.payedSum))}`, rub(r.sum) - rub(r.payedSum))
  }
  for (const [did, g] of returnedByDemand) {
    const d = demandSum.get(did)
    if (d && g.sum > rub(d.sum) + 1) add("return_gt_demand", docOf("demand", d), `Отгрузка на ${fmt(rub(d.sum))}, возвратов на ${fmt(g.sum)} (${g.docs.map((r) => r.name).join(", ")})`, g.sum - rub(d.sum))
  }

  for (const r of x.retailReturns) {
    const doc = docOf("retailsalesreturn", r)
    if (r.applicable === false) { add("not_applicable", doc, `Возврат в кассе на ${fmt(rub(r.sum))} не проведён`, rub(r.sum)); continue }
    if (!r.demand) add("retail_return_no_receipt", doc, `Возврат в кассе на ${fmt(rub(r.sum))} без чека продажи`, rub(r.sum))
  }

  for (const p of x.payments) {
    const doc = docOf(p.kind, p)
    if (p.applicable === false) continue
    if (!p.operations?.length) add("payment_unlinked", doc, `${p.kind === "cashin" ? "Приходный ордер" : "Входящий платёж"} на ${fmt(rub(p.sum))} без заказа и отгрузки`, rub(p.sum))
  }

  for (const r of x.profit) {
    const a = r.assortment
    const qty = r.sellQuantity ?? 0
    if (!a || qty <= 0) continue
    const type = a.meta.type === "variant" ? "variant" : a.meta.type === "service" ? "service" : "product"
    if (type === "service") continue
    const doc: IssueDoc = { type, id: idFromHref(a.meta.href) ?? "", name: a.name ?? "Без названия", moment: "" }
    const sum = rub(r.sellSum), cost = rub(r.sellCostSum)
    if (sum <= 0) add("zero_price", doc, `Продано ${qty} шт. за 0 ₽`, 0)
    if (cost <= 0) add("zero_cost", doc, `Продано ${qty} шт. на ${fmt(sum)}, себестоимость 0 ₽`, sum)
    else if (sum > 0 && sum < cost - 1) add("below_cost", doc, `Продано ${qty} шт. на ${fmt(sum)}, себестоимость ${fmt(cost)}`, cost - sum)
  }
  return out
}

/* ---------------- Период ---------------- */

export type Period = { kind: "month" | "quarter" | "year" | "all"; at: string }

/** Период → границы во времени МС (Москва) и подпись. at: «2026-12», «2026-Q4», «2026». */
export function periodRange(p: Period, now = new Date()): { from: string; to: string; label: string; key: string } {
  const msk = new Date(now.getTime() + 3 * 3600_000)
  const y0 = msk.getUTCFullYear(), m0 = msk.getUTCMonth() + 1
  const pad = (n: number) => String(n).padStart(2, "0")
  const day = (y: number, m: number) => (m > 12 ? `${y + 1}-01-01 00:00:00` : `${y}-${pad(m)}-01 00:00:00`)
  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
  if (p.kind === "all") return { from: "2000-01-01 00:00:00", to: day(y0, m0 + 1), label: "за всё время", key: "all" }
  if (p.kind === "year") {
    const y = /^\d{4}$/.test(p.at) ? Number(p.at) : y0
    return { from: `${y}-01-01 00:00:00`, to: `${y + 1}-01-01 00:00:00`, label: `${y} год`, key: `y${y}` }
  }
  if (p.kind === "quarter") {
    const m = /^(\d{4})-Q([1-4])$/.exec(p.at)
    const y = m ? Number(m[1]) : y0, q = m ? Number(m[2]) : Math.ceil(m0 / 3)
    return { from: day(y, (q - 1) * 3 + 1), to: day(y, q * 3 + 1), label: `${q} квартал ${y}`, key: `q${y}-${q}` }
  }
  const m = /^(\d{4})-(\d{2})$/.exec(p.at)
  const y = m ? Number(m[1]) : y0, mm = m ? Math.min(12, Math.max(1, Number(m[2]))) : m0
  return { from: day(y, mm), to: day(y, mm + 1), label: `${MONTHS[mm - 1]} ${y}`, key: `m${y}-${pad(mm)}` }
}

/* ---------------- Загрузка из МС ---------------- */

export type ReconResult = {
  label: string
  from: string
  to: string
  checked_at: string
  docs: { orders: number; demands: number; returns: number; payments: number; products: number }
  groups: (Check & { count: number; amount: number; items: Issue[] })[]
}

const MAX_ITEMS = 500

async function load(container: MedusaContainer, from: string, to: string): Promise<ReconInput> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const filter = `moment>=${from};moment<${to}`
  const list = <T>(entity: string) => ms.api.listAll<T>(`entity/${entity}`, { filter })
  const [orders, demands, returns, retailReturns, paymentin, cashin, profit, meta] = await Promise.all([
    list<MsOrder>("customerorder"), list<MsDemand>("demand"), list<MsReturn>("salesreturn"), list<MsReturn>("retailsalesreturn"),
    list<MsPayment>("paymentin"), list<MsPayment>("cashin"),
    ms.api.listAll<MsProfitRow>("report/profit/byvariant", { momentFrom: from, momentTo: to }),
    ms.api.get<{ states?: { id: string; name: string }[] }>("entity/customerorder/metadata"),
  ])
  return {
    orders, demands, returns, retailReturns, profit,
    payments: [...paymentin.map((p) => ({ ...p, kind: "paymentin" as const })), ...cashin.map((p) => ({ ...p, kind: "cashin" as const }))],
    states: new Map((meta.states ?? []).map((s) => [s.id, s.name])),
    now: new Date(),
  }
}

/** Названия контрагентов для найденных документов (пачками по 40 id) */
async function agentNames(container: MedusaContainer, ids: string[]): Promise<Map<string, string>> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  const out = new Map<string, string>()
  for (let i = 0; i < ids.length && i < 800; i += 40) {
    const part = ids.slice(i, i + 40)
    const rows = await ms.api.listAll<{ id: string; name: string }>("entity/counterparty", { filter: part.map((id) => `id=${id}`).join(";") }).catch(() => [])
    for (const r of rows) out.set(r.id, r.name)
  }
  return out
}

export function groupIssues(issues: Issue[]): ReconResult["groups"] {
  return CHECKS.map((c) => {
    const items = issues.filter((i) => i.code === c.code).sort((a, b) => b.amount - a.amount || (b.doc.moment ?? "").localeCompare(a.doc.moment ?? ""))
    return { ...c, count: items.length, amount: Math.round(items.reduce((s, i) => s + i.amount, 0)), items: items.slice(0, MAX_ITEMS) }
  })
}

const cache = new Map<string, { at: number; p: Promise<ReconResult> }>()
const TTL = 20 * 60_000

/** Сверка за период: результат держим 20 минут, «Обновить» — заново из МС */
export function reconcile(container: MedusaContainer, period: Period, fresh = false): Promise<ReconResult> {
  const r = periodRange(period)
  const hit = cache.get(r.key)
  if (hit && !fresh && Date.now() - hit.at < TTL) return hit.p
  const p = (async () => {
    const input = await load(container, r.from, r.to)
    const issues = findIssues(input)
    const agents = await agentNames(container, [...new Set(issues.map((i) => i.doc.agent_id).filter((x): x is string => !!x))])
    for (const i of issues) if (i.doc.agent_id) i.doc.agent = agents.get(i.doc.agent_id)
    return {
      label: r.label, from: r.from, to: r.to, checked_at: new Date().toISOString(),
      docs: { orders: input.orders.length, demands: input.demands.length, returns: input.returns.length + input.retailReturns.length, payments: input.payments.length, products: input.profit.length },
      groups: groupIssues(issues),
    }
  })()
  cache.set(r.key, { at: Date.now(), p })
  p.catch(() => cache.delete(r.key))
  return p
}
