import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { SALARY_MODULE } from "../../modules/salary"
import SalaryModuleService from "../../modules/salary/service"
import { daysInMonth, hoursOf, fullHours, loadShifts, omskNow, spanHours } from "../shifts/shifts"
import {
  BrandTask, calcMonth, Deduction, emptySales, isNewSeller, DEDUCTION_LABEL, DeductionKind, defaultSettings, emptyMonth, Employee, Extra, fullKpi, KpiItem, Mark,
  MonthInput, MonthResult, PAY_PART_LABEL, PayoutRule, PayPart, Role, ROLE_LABEL, Sales, SALE_TYPES, SaleType, scaleSales, Settings, Shifts,
} from "./calc"
import { addMonths, loadMonthSales } from "./ms-sales"

/**
 * Раздел «Зарплаты» (ТЗ, п. 9.1): настройки, месяц, продажи из МС, смены — и сборка расчёта.
 * Владелец видит всё; сотрудник — только свою строку (сервер не отдаёт чужие суммы).
 */

export type MonthDoc = MonthInput & {
  /** Зафиксированный расчёт: суммы, продажи и настройки на момент закрытия (для перерасчёта по возвратам) */
  closed?: { at: string; by: string; result: MonthResult; sales: Sales; settings?: Settings }
}
type SalesDoc = { fetched_at: string; sales: Sales }

const svc = (c: MedusaContainer): SalaryModuleService => c.resolve(SALARY_MODULE)
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
/** Продажи текущего месяца перечитываются из МС не чаще раза в час, прошлых — только по кнопке */
const SALES_TTL = 3600_000

export const currentMonth = () => omskNow().date.slice(0, 7)
export function assertMonth(m: string) {
  if (!MONTH.test(m)) throw new Error("Неверный месяц")
}

export async function loadSettings(c: MedusaContainer): Promise<Settings> {
  const raw = await svc(c).getDoc<Partial<Settings>>("settings")
  const d = defaultSettings()
  return raw ? { ...d, ...raw, pot_pct: { ...d.pot_pct, ...raw.pot_pct }, kpi: { ...d.kpi, ...raw.kpi }, payouts: { ...d.payouts, ...raw.payouts } } : d
}

export async function loadMonth(c: MedusaContainer, month: string): Promise<MonthDoc> {
  assertMonth(month)
  const raw = await svc(c).getDoc<Partial<MonthDoc>>(`month:${month}`)
  return { ...emptyMonth(), ...(raw ?? {}) }
}

// ── Права ──

export type Who = { user_id: string; owner: boolean; employee: Employee | null; can_claim: boolean }

export async function whoAmI(c: MedusaContainer, userId: string | undefined): Promise<Who> {
  const s = await loadSettings(c)
  const uid = userId ?? ""
  return {
    user_id: uid,
    owner: !!uid && s.owners.includes(uid),
    employee: s.employees.find((e) => e.user_id && e.user_id === uid) ?? null,
    // Пока владелец не назначен, первый открывший раздел может назначить себя (сразу после запуска)
    can_claim: !!uid && s.owners.length === 0,
  }
}

export async function claimOwner(c: MedusaContainer, userId: string) {
  const s = await loadSettings(c)
  if (s.owners.length) throw new Error("Владелец уже назначен")
  await svc(c).putDoc("settings", { ...s, owners: [userId] })
}

// ── Сохранение ──

const money = (v: unknown, what: string) => {
  const n = Number(v ?? 0)
  if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw new Error(`${what}: неверная сумма`)
  return Math.round(n)
}
const pct = (v: unknown, what: string) => {
  const n = Number(v ?? 0)
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`${what}: процент от 0 до 100`)
  return Math.round(n * 100) / 100
}
const text = (v: unknown, max = 80) => String(v ?? "").trim().slice(0, max)
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const ROLES = Object.keys(ROLE_LABEL) as Role[]

function cleanKpi(items: unknown, role: string): KpiItem[] {
  if (!Array.isArray(items)) throw new Error("Пункты KPI: неверный формат")
  const out = items.map((i: Partial<KpiItem>) => {
    const title = text(i.title, 120)
    if (!title) throw new Error(`KPI (${role}): у пункта нет названия`)
    return { id: text(i.id, 40) || newId("k"), title, weight: pct(i.weight, `KPI «${title}»`), ...(i.hint ? { hint: text(i.hint, 300) } : {}) }
  })
  const sum = out.reduce((a, i) => a + i.weight, 0)
  if (out.length && Math.abs(sum - 100) > 0.01) throw new Error(`KPI (${role}): сумма весов ${sum} %, должна быть 100 %`)
  return out
}

export async function saveSettings(c: MedusaContainer, patch: Partial<Settings>): Promise<Settings> {
  const cur = await loadSettings(c)
  const next: Settings = { ...cur }
  if (patch.owners) {
    next.owners = [...new Set(patch.owners.map((o) => text(o, 80)).filter(Boolean))]
    if (!next.owners.length) throw new Error("Должен остаться хотя бы один владелец")
  }
  if (patch.employees) {
    const users = new Set<string>()
    next.employees = patch.employees.map((e) => {
      const name = text(e.name, 40)
      if (!name) throw new Error("У сотрудника не указано имя")
      if (!ROLES.includes(e.role)) throw new Error(`${name}: неверная должность`)
      if (e.user_id) {
        if (users.has(e.user_id)) throw new Error(`${name}: эта учётная запись уже привязана к другому сотруднику`)
        users.add(e.user_id)
      }
      if (e.start_date && !/^\d{4}-\d{2}-\d{2}$/.test(e.start_date)) throw new Error(`${name}: дата начала — ГГГГ-ММ-ДД`)
      return {
        id: text(e.id, 40) || newId("e"), name, role: e.role,
        ...(e.shift_person_id ? { shift_person_id: text(e.shift_person_id, 40) } : {}),
        ...(e.user_id ? { user_id: text(e.user_id, 80) } : {}),
        rate: money(e.rate, `${name}, ставка`), salary: money(e.salary, `${name}, оклад`), kpi_max: money(e.kpi_max, `${name}, KPI`),
        ...(e.start_date ? { start_date: e.start_date } : {}),
        active: e.active !== false,
      }
    })
  }
  if (patch.pot_pct) next.pot_pct = Object.fromEntries(SALE_TYPES.map((t) => [t, pct(patch.pot_pct![t], "Процент котла")])) as Record<SaleType, number>
  if (patch.channels) {
    next.channels = {}
    for (const [k, v] of Object.entries(patch.channels)) {
      if (!SALE_TYPES.includes(v)) throw new Error(`Канал «${k}»: неверный тип`)
      next.channels[text(k, 80)] = v
    }
  }
  if (patch.kpi) next.kpi = { seller: cleanKpi(patch.kpi.seller ?? cur.kpi.seller, "продавцы"), backoffice: cleanKpi(patch.kpi.backoffice ?? cur.kpi.backoffice, "бэк-офис") }
  if (patch.staff_from !== undefined) {
    if (!MONTH.test(String(patch.staff_from))) throw new Error("Месяц, с которого сотрудники видят зарплату, — в виде ГГГГ-ММ")
    next.staff_from = String(patch.staff_from)
  }
  if (patch.new_seller_months !== undefined) next.new_seller_months = Math.max(0, Math.min(24, Math.round(Number(patch.new_seller_months) || 0)))
  if (patch.new_seller_pct !== undefined) next.new_seller_pct = pct(patch.new_seller_pct, "Доля нового продавца")
  if (patch.payouts) {
    const parts = Object.keys(PAY_PART_LABEL) as PayPart[]
    next.payouts = { ...cur.payouts }
    for (const role of ROLES) {
      const rules = patch.payouts[role]
      if (!rules) continue
      const used = new Set<PayPart>()
      next.payouts[role] = rules.map((r: Partial<PayoutRule>) => {
        const label = text(r.label, 60)
        if (!label) throw new Error(`${ROLE_LABEL[role]}: у выплаты не указано, когда она`)
        const list = (r.parts ?? []).filter((p) => parts.includes(p))
        for (const p of list) {
          const clash = p === "shifts" ? ["shifts", "shifts_1", "shifts_2"] : p.startsWith("shifts_") ? [p, "shifts"] : [p]
          if (clash.some((c) => used.has(c as PayPart))) throw new Error(`${ROLE_LABEL[role]}: «${PAY_PART_LABEL[p]}» выплачивается дважды`)
          used.add(p)
        }
        return { id: text(r.id, 40) || newId("p"), label, parts: list }
      })
    }
  }
  await svc(c).putDoc("settings", next)
  return next
}

export async function saveMonth(c: MedusaContainer, month: string, patch: Partial<MonthInput>): Promise<MonthDoc> {
  const cur = await loadMonth(c, month)
  if (cur.closed) throw new Error("Месяц закрыт — суммы зафиксированы")
  const next: MonthDoc = { ...cur }
  if (patch.plan) next.plan = { amount: money(patch.plan.amount, "План"), bonus_pct: pct(patch.plan.bonus_pct, "Надбавка за план"), over_only: !!patch.plan.over_only }
  if (patch.tasks) {
    next.tasks = patch.tasks.map((t: Partial<BrandTask>) => {
      const brand = text(t.brand, 60)
      if (!brand) throw new Error("Задача по бренду: не указан бренд")
      const goal = t.goal === "sum" ? "sum" : "share"
      const reward = t.reward === "pct" ? "pct" : "fixed"
      return {
        id: text(t.id, 40) || newId("t"), brand, goal,
        target: goal === "share" ? pct(t.target, `${brand}, доля`) : money(t.target, `${brand}, цель`),
        reward, value: reward === "pct" ? pct(t.value, `${brand}, награда`) : money(t.value, `${brand}, награда`),
        with_partner: !!t.with_partner,
      }
    })
  }
  if (patch.extras) {
    next.extras = patch.extras.map((x: Partial<Extra>) => {
      if (!x.employee_id) throw new Error("Разовая выплата: не выбран сотрудник")
      return { id: text(x.id, 40) || newId("x"), employee_id: text(x.employee_id, 40), title: text(x.title, 120) || "Разовая выплата", amount: money(x.amount, "Разовая выплата") }
    })
  }
  if (patch.kpi) {
    const kpi: MonthInput["kpi"] = {}
    for (const [eid, marks] of Object.entries(patch.kpi)) {
      kpi[eid] = {}
      for (const [item, v] of Object.entries(marks ?? {})) {
        if (v === null || v === undefined) continue
        if (![0, 50, 100].includes(Number(v))) throw new Error("KPI: отметка 100, 50 или 0")
        kpi[eid][item] = Number(v) as Mark
      }
    }
    next.kpi = kpi
  }
  if (patch.pot_pct !== undefined) {
    next.pot_pct = patch.pot_pct ? (Object.fromEntries(SALE_TYPES.map((t) => [t, pct(patch.pot_pct![t], "Процент котла месяца")])) as Record<SaleType, number>) : null
  }
  if (patch.manual) {
    const manual: Record<string, number> = {}
    for (const [eid, v] of Object.entries(patch.manual)) {
      if (v === null || v === undefined || (v as unknown) === "") continue
      manual[text(eid, 40)] = money(v, "Зарплата вручную")
    }
    next.manual = manual
  }
  if (patch.deductions) {
    const kinds: DeductionKind[] = ["damage", "goods", "other"]
    next.deductions = patch.deductions.map((d: Partial<Deduction>) => {
      if (!d.employee_id) throw new Error("Удержание: не выбран сотрудник")
      const kind = kinds.includes(d.kind as DeductionKind) ? (d.kind as DeductionKind) : "other"
      const amount = money(d.amount, "Удержание")
      if (!amount) throw new Error("Удержание: укажите сумму")
      return { id: text(d.id, 40) || newId("d"), employee_id: text(d.employee_id, 40), kind, title: text(d.title, 160) || DEDUCTION_LABEL[kind], amount }
    })
  }
  await svc(c).putDoc(`month:${month}`, next)
  return next
}

// ── Продажи и смены ──

export async function monthSales(c: MedusaContainer, s: Settings, month: string, refresh = false): Promise<SalesDoc> {
  const cached = await svc(c).getDoc<SalesDoc>(`sales:${month}`)
  // Кэш со старым расчётом себестоимости (до отчёта МС о прибыльности) — перечитываем
  const fresh = cached && cached.sales.cost_source === "report" && (month < addMonths(currentMonth(), -1) || Date.now() - Date.parse(cached.fetched_at) < SALES_TTL)
  if (cached && fresh && !refresh) return cached
  const manual = (await svc(c).getDoc<{ costs: Record<string, number> }>("finance:costs"))?.costs ?? {}
  const doc = { fetched_at: new Date().toISOString(), sales: await loadMonthSales(c, s, month, manual) }
  await svc(c).putDoc(`sales:${month}`, doc)
  return doc
}

/** Смены сотрудников за месяц из «Смен»: неполная смена — доля обычной. upTo — считать только дни до этой даты включительно */
export async function monthShifts(s: Settings, month: string, upTo?: string): Promise<Shifts> {
  const sh = await loadShifts()
  const full = fullHours(sh)
  const out: Shifts = {}
  for (const e of s.employees) {
    if (!e.shift_person_id) continue
    let month_h = 0, first_h = 0
    for (let d = 1; d <= daysInMonth(month); d++) {
      const date = `${month}-${String(d).padStart(2, "0")}`
      if (upTo && date > upTo) break
      const h = hoursOf(sh, e.shift_person_id, date)
      if (!h) continue
      const hours = spanHours(h.from, h.to)
      month_h += hours
      if (d <= 15) first_h += hours
    }
    const r = (h: number) => Math.round((h / full) * 100) / 100
    out[e.id] = { month: r(month_h), first_half: r(first_h) }
  }
  return out
}

// ── Отчёт владельца ──

const MONTHS_PREP = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
const monthName = (m: string) => `${MONTHS_PREP[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`

/**
 * Автоматические удержания месяца из закрытого прошлого месяца:
 * - перерасчёт по возвратам: продажи прошлого месяца перечитываются из МС (возвраты после закрытия уменьшают их),
 *   котёл пересчитывается по зафиксированным правилам; уменьшение доли котла удерживается в этом месяце;
 * - остаток удержаний, которые не покрыли выплаты прошлого месяца.
 */
export async function autoDeductions(c: MedusaContainer, month: string, refresh = false): Promise<{ list: Deduction[]; recheck: { month: string; fetched_at: string; by_type: Sales["by_type"]; was: Sales["by_type"] } | null }> {
  const prev = addMonths(month, -1)
  const pm = await loadMonth(c, prev)
  if (!pm.closed) return { list: [], recheck: null }
  const list: Deduction[] = []
  for (const r of pm.closed.result.rows) {
    if (r.carry > 0) list.push({ id: `carry-${r.employee_id}`, employee_id: r.employee_id, kind: "carry", title: `Остаток удержаний за ${monthName(prev)}`, amount: r.carry })
  }
  const s = pm.closed.settings ?? (await loadSettings(c))
  let recheck: { month: string; fetched_at: string; by_type: Sales["by_type"]; was: Sales["by_type"] } | null = null
  try {
    const key = `recheck:${prev}`
    let doc = await svc(c).getDoc<SalesDoc>(key)
    if (!doc || refresh || Date.now() - Date.parse(doc.fetched_at) > SALES_TTL) {
      doc = { fetched_at: new Date().toISOString(), sales: await loadMonthSales(c, s, prev) }
      await svc(c).putDoc(key, doc)
    }
    const shifts: Shifts = Object.fromEntries(pm.closed.result.rows.map((r) => [r.employee_id, { month: r.shifts, first_half: 0 }]))
    const again = calcMonth(s, prev, pm, doc.sales, shifts)
    for (const r of pm.closed.result.rows) {
      const now = again.rows.find((x) => x.employee_id === r.employee_id)?.pot_share ?? 0
      const diff = r.pot_share - now
      if (diff >= 1) list.push({ id: `recalc-${r.employee_id}`, employee_id: r.employee_id, kind: "recalc", title: `Перерасчёт за ${monthName(prev)}: возвраты после закрытия`, amount: Math.round(diff) })
    }
    recheck = { month: prev, fetched_at: doc.fetched_at, by_type: doc.sales.by_type, was: pm.closed.sales.by_type }
  } catch {
    // МС недоступен — перерасчёт появится при следующем обновлении
  }
  return { list, recheck }
}

export async function ownerReport(c: MedusaContainer, month: string, refresh = false) {
  const s = await loadSettings(c)
  const m = await loadMonth(c, month)
  if (m.closed) return { month, input: m, closed: { at: m.closed.at, by: m.closed.by }, result: m.closed.result, sales: m.closed.sales, fetched_at: m.closed.at, recheck: null }
  const sd = await monthSales(c, s, month, refresh)
  const shifts = await monthShifts(s, month)
  const auto = await autoDeductions(c, month, refresh)
  return { month, input: m, closed: null, result: calcMonth(s, month, m, sd.sales, shifts, auto.list), sales: sd.sales, fetched_at: sd.fetched_at, recheck: auto.recheck }
}

export async function closeMonth(c: MedusaContainer, month: string, by: string) {
  const s = await loadSettings(c)
  const m = await loadMonth(c, month)
  if (m.closed) throw new Error("Месяц уже закрыт")
  if (month >= currentMonth()) throw new Error("Закрыть можно только прошедший месяц")
  const sd = await monthSales(c, s, month, true)
  const auto = await autoDeductions(c, month, true)
  const result = calcMonth(s, month, m, sd.sales, await monthShifts(s, month), auto.list)
  await svc(c).putDoc(`month:${month}`, { ...m, closed: { at: new Date().toISOString(), by, result, sales: sd.sales, settings: s } })
}

export async function reopenMonth(c: MedusaContainer, month: string) {
  const m = await loadMonth(c, month)
  const { closed: _, ...rest } = m
  await svc(c).putDoc(`month:${month}`, rest)
}

/** Выгрузка расчёта месяца в CSV для Excel (разделитель «;», BOM для кириллицы) */
export function toCsv(report: Awaited<ReturnType<typeof ownerReport>>): string {
  const r = report.result
  const head = ["Сотрудник", "Должность", "Смены", "За смены", "Оклад", "Доля котла", "KPI %", "KPI", "Разовые", "Заработано", "Удержано", "К выплате", "Остаток удержаний", "Выплаты"]
  const lines: unknown[][] = [head, ...r.rows.map((x) => [
    x.name, ROLE_LABEL[x.role], x.shifts, x.shift_pay, x.salary, x.pot_share, x.kpi_pct, x.kpi, x.extras, x.total, x.deductions, x.net, x.carry,
    x.payouts.map((p) => `${p.label}${p.what ? ` (${p.what})` : ""}: ${p.amount}`).join("; "),
  ])]
  const names = new Map(r.rows.map((x) => [x.employee_id, x.name]))
  if (r.deductions?.length) {
    lines.push([], ["Удержания"])
    for (const d of r.deductions) lines.push([names.get(d.employee_id) ?? "", DEDUCTION_LABEL[d.kind], d.title, d.amount])
  }
  lines.push([], ["Котёл", r.pot.total.toFixed(0)], ["ФОТ", r.fot], ["Выручка", r.revenue], ["ФОТ, % выручки", r.fot_pct])
  for (const t of SALE_TYPES) lines.push([`Продажи: ${t === "own" ? "свои" : t === "partner" ? "партнёрские" : "опт"}`, report.sales.by_type[t]])
  const cell = (v: unknown) => {
    const s = typeof v === "number" ? String(v).replace(".", ",") : String(v ?? "")
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return "﻿" + lines.map((l) => l.map(cell).join(";")).join("\r\n")
}

// ── Кабинет сотрудника ──

/** Только своя строка, общий котёл, план и задачи — без чужих сумм */
export async function myReport(c: MedusaContainer, emp: Employee, month: string) {
  const s = await loadSettings(c)
  assertMonth(month)
  // Месяцы до перехода на эту систему оплаты сотрудникам не показываем
  if (month < s.staff_from) throw new Error("Расчёт доступен с месяца перехода на новую систему оплаты")
  const m = await loadMonth(c, month)
  const pick = (res: MonthResult) => res.rows.find((r) => r.employee_id === emp.id) ?? null
  const mine = (res: MonthResult) => (res.deductions ?? []).filter((d) => d.employee_id === emp.id).map((d) => ({ kind: d.kind, title: d.title, amount: d.amount }))
  const items = s.kpi[emp.role === "backoffice" ? "backoffice" : "seller"]
  const kpiView = (emp.role === "seller" || emp.role === "backoffice") ? items.map((i) => ({ title: i.title, weight: i.weight, hint: i.hint ?? "", mark: m.kpi[emp.id]?.[i.id] ?? null })) : []
  // Правила для блока «Как считается» — только общие ставки и свои условия, без чужих сумм
  const rules = {
    pot_pct: s.pot_pct,
    new_seller_months: s.new_seller_months,
    new_seller_pct: s.new_seller_pct,
    is_new: isNewSeller(s, emp, month),
    plan_over_only: m.plan.over_only,
    plan_bonus_pct: m.plan.bonus_pct,
    payouts: (s.payouts?.[emp.role] ?? []).map((r) => ({ label: r.label, what: r.parts.map((p) => PAY_PART_LABEL[p]).join(", ") })),
  }
  const base = { month, employee: { name: emp.name, role: emp.role, rate: emp.rate, salary: emp.salary, kpi_max: emp.kpi_max }, kpi_items: kpiView, rules }

  if (m.closed) {
    const res = m.closed.result
    return { ...base, closed: true, row: pick(res), pot: potView(res), deductions: mine(res), forecast: null, today: null }
  }
  const sd = await monthSales(c, s, month)
  const today = omskNow().date
  const isCurrent = month === currentMonth()
  // На сегодня: продажи с начала месяца и отработанные смены
  const auto = (await autoDeductions(c, month)).list
  const now = calcMonth(s, month, m, sd.sales, await monthShifts(s, month, isCurrent ? today : undefined), auto)
  let forecast: Row | null = null
  if (isCurrent) {
    // Прогноз: продажи при текущем темпе, смены — по графику на весь месяц, KPI 100 %
    const part = Number(today.slice(8)) / daysInMonth(month)
    const f = calcMonth(s, month, { ...m, kpi: fullKpi(s) }, scaleSales(sd.sales, part), await monthShifts(s, month), auto)
    forecast = pick(f)
  }
  return { ...base, closed: false, row: pick(now), pot: potView(now), deductions: mine(now), forecast, today: isCurrent ? today : null, fetched_at: sd.fetched_at }
}
type Row = MonthResult["rows"][number]

function potView(res: MonthResult) {
  return { total: Math.round(res.pot.total), plan: res.pot.plan, tasks: res.pot.tasks, avg_items: res.avg_items }
}

/** Калькулятор «а если»: обороты по типам и число своих смен → зарплата по действующим правилам (KPI 100 %) */
export async function whatIf(c: MedusaContainer, emp: Employee, input: { own: number; partner: number; wholesale: number; shifts: number }) {
  const s = await loadSettings(c)
  const month = currentMonth()
  const m = await loadMonth(c, month)
  const shifts = await monthShifts(s, month)
  const n = (v: unknown) => Math.max(0, Math.min(1e9, Number(v) || 0))
  shifts[emp.id] = { month: n(input.shifts), first_half: Math.min(n(input.shifts), shifts[emp.id]?.first_half ?? 0) }
  const sales: Sales = { ...emptySales(), by_type: { own: n(input.own), partner: n(input.partner), wholesale: n(input.wholesale) } }
  // Задачи по брендам в калькуляторе не учитываются: оборот по брендам сотрудник не вводит
  const res = calcMonth(s, month, { ...m, tasks: [], kpi: fullKpi(s) }, sales, shifts)
  return { row: res.rows.find((r) => r.employee_id === emp.id) ?? null, pot: Math.round(res.pot.total) }
}

/** Пользователи админки и люди из «Смен» — для привязки в настройках */
export async function linkOptions(c: MedusaContainer) {
  const users = (await c.resolve(Modules.USER).listUsers({}, { take: 500 })) as { id: string; email: string; first_name?: string | null; last_name?: string | null }[]
  const sh = await loadShifts()
  return {
    users: users.map((u) => ({ id: u.id, label: [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email, email: u.email })),
    people: sh.people.map((p) => ({ id: p.id, name: p.name })),
  }
}
