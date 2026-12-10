/**
 * Расчёт зарплат за месяц (ТЗ, п. 9.1). Чистые функции: без базы и МоегоСклада, чтобы покрыть тестами.
 * Все суммы — рубли «на руки», округление до рубля в конце.
 */

export type SaleType = "own" | "partner" | "wholesale"
export const SALE_TYPES: SaleType[] = ["own", "partner", "wholesale"]
export const SALE_TYPE_LABEL: Record<SaleType, string> = { own: "Свои", partner: "Партнёрские и маркетплейсы", wholesale: "Опт" }

export type Role = "seller" | "sub" | "backoffice" | "photo" | "onetime"
export const ROLE_LABEL: Record<Role, string> = {
  seller: "Продавец",
  sub: "Подменный продавец",
  backoffice: "Бэк-офис",
  photo: "Фотограф",
  onetime: "Разовая помощь",
}

export type KpiItem = { id: string; title: string; weight: number; hint?: string }

export type Employee = {
  id: string
  name: string
  role: Role
  /** Человек из раздела «Смены» */
  shift_person_id?: string
  /** Учётная запись админки — для «Моей зарплаты» */
  user_id?: string
  /** Ставка за смену, ₽ (продавец, подмена, фотограф) */
  rate: number
  /** Оклад в месяц, ₽ (бэк-офис) */
  salary: number
  /** Максимум KPI, ₽ */
  kpi_max: number
  /** Дата начала работы ГГГГ-ММ-ДД — для правила «новый продавец» */
  start_date?: string
  active: boolean
}

export type Settings = {
  /** Учётные записи админки владельца: им доступны настройки, расчёт и закрытие месяца */
  owners: string[]
  employees: Employee[]
  /** % в котёл с продаж по типам */
  pot_pct: Record<SaleType, number>
  /** Канал продаж МС → тип; канал не из списка и продажи без канала — «свои» */
  channels: Record<string, SaleType>
  kpi: { seller: KpiItem[]; backoffice: KpiItem[] }
  /** Новый продавец: сколько месяцев и какой % своей доли котла получает */
  new_seller_months: number
  new_seller_pct: number
  /** Аванс по окладу, % оклада */
  salary_advance_pct: number
}

export type BrandTask = {
  id: string
  brand: string
  goal: "share" | "sum"
  /** % доли или сумма, ₽ */
  target: number
  reward: "fixed" | "pct"
  /** Сумма в котёл, ₽, или дополнительный % с продаж бренда */
  value: number
  with_partner: boolean
}

export type Extra = { id: string; employee_id: string; title: string; amount: number }

/** Отметка пункта KPI: 100 — выполнено, 50 — частично, 0 — нет */
export type Mark = 0 | 50 | 100

export type MonthInput = {
  plan: { amount: number; bonus_pct: number; over_only: boolean }
  tasks: BrandTask[]
  extras: Extra[]
  /** id сотрудника → id пункта → отметка */
  kpi: Record<string, Record<string, Mark>>
}

export type Sales = {
  /** Продажи за вычетом возвратов, ₽ */
  by_type: Record<SaleType, number>
  returns: Record<SaleType, number>
  /** Бренд → продажи по типам, ₽ */
  brands: Record<string, Record<SaleType, number>>
  /** Канал (пусто — «Без канала») → продажи, ₽ */
  channels: Record<string, number>
  /** Своих чеков и отгрузок, товаров в них — для подсказки «товаров в заказе» */
  own_docs: number
  own_items: number
}

export type Shifts = Record<string, { month: number; first_half: number }>

export const DEFAULT_KPI: Settings["kpi"] = {
  seller: [
    { id: "consult", title: "Качество консультаций и коммуникации", weight: 25, hint: "Корректные ответы, отклик в чатах до 15 минут в рабочее время, нет обоснованных жалоб" },
    { id: "orders", title: "Заказы, касса, МойСклад, отправка", weight: 25, hint: "Нет ошибок в заказах, оплатах, возвратах и учёте; оплаченные заказы уходят с ближайшим забором СДЭК" },
    { id: "upsell", title: "Допродажи и «тяжёлые» позиции", weight: 20, hint: "Комплекты; помощь в продаже скидок, остатков, старых коллекций. Ориентир — 1,5+ товара в своём заказе" },
    { id: "hall", title: "Зал, склад, мерч", weight: 15, hint: "Порядок, уборка, выкладка, возврат вещей на места" },
    { id: "team", title: "Дисциплина и командная работа", weight: 15, hint: "Пунктуальность, договорённости, передача смен" },
  ],
  backoffice: [
    { id: "orders", title: "Заказы + МойСклад", weight: 30, hint: "Оформление, статусы, возвраты, корректность учёта" },
    { id: "site", title: "Сайт / выгрузка", weight: 30, hint: "Загрузка товаров, актуальность информации, исправление ошибок" },
    { id: "suppliers", title: "Поставщики / поручения", weight: 25, hint: "Первичная коммуникация, документы, организационные задачи" },
    { id: "terms", title: "Сроки и качество", weight: 15, hint: "Задачи закрываются в срок без постоянных напоминаний" },
  ],
}

const PARTNER_CHANNELS = [
  "Almaz", "FS Sneakers", "MISBHV", "Neylonov", "Pablo MSK", "PahaAleks", "Sini", "Teskpoint", "TheBox",
  "Zames (Wonted)", "Алексей", "Ася", "Коробкин", "Озон", "ЯндексМаркет", "Oskelly",
]

export function defaultSettings(): Settings {
  return {
    owners: [],
    employees: [],
    pot_pct: { own: 4, partner: 1.5, wholesale: 1 },
    channels: { "la:flamme": "own", ...Object.fromEntries(PARTNER_CHANNELS.map((c) => [c, "partner" as SaleType])), "Опт": "wholesale" },
    kpi: DEFAULT_KPI,
    new_seller_months: 2,
    new_seller_pct: 50,
    salary_advance_pct: 50,
  }
}

export const emptyMonth = (): MonthInput => ({ plan: { amount: 0, bonus_pct: 0, over_only: false }, tasks: [], extras: [], kpi: {} })

export const typeOfChannel = (s: Settings, channel: string | null | undefined): SaleType => (channel ? s.channels[channel] : undefined) ?? "own"

export const kpiItemsFor = (s: Settings, role: Role): KpiItem[] =>
  role === "seller" ? s.kpi.seller : role === "backoffice" ? s.kpi.backoffice : []

/** Месяцев от начала работы до расчётного: начал в марте, расчёт за апрель — 1 */
export function monthsWorked(start: string | undefined, month: string): number {
  if (!start) return 99
  const [sy, sm] = start.split("-").map(Number)
  const [y, m] = month.split("-").map(Number)
  return (y - sy) * 12 + (m - sm)
}

export const isNewSeller = (s: Settings, e: Employee, month: string) =>
  e.role === "seller" && monthsWorked(e.start_date, month) < s.new_seller_months

// ── Котёл ──

export type TaskResult = { id: string; brand: string; done: boolean; actual: number; target: number; goal: BrandTask["goal"]; reward: number }

export type Pot = {
  base: Record<SaleType, number>
  plan: { amount: number; actual: number; done: boolean; bonus: number }
  tasks: TaskResult[]
  total: number
}

const brandSum = (sales: Sales, brand: string, withPartner: boolean) => {
  const key = Object.keys(sales.brands).find((b) => b.toLowerCase() === brand.trim().toLowerCase())
  const b = key ? sales.brands[key] : undefined
  return (b?.own ?? 0) + (withPartner ? b?.partner ?? 0 : 0)
}

export function calcPot(s: Settings, m: MonthInput, sales: Sales): Pot {
  const base = Object.fromEntries(SALE_TYPES.map((t) => [t, Math.max(0, sales.by_type[t]) * (s.pot_pct[t] ?? 0) / 100])) as Record<SaleType, number>
  const own = sales.by_type.own
  const planDone = m.plan.amount > 0 && own >= m.plan.amount
  const bonus = planDone ? (m.plan.over_only ? own - m.plan.amount : own) * m.plan.bonus_pct / 100 : 0
  const tasks = m.tasks.map((t): TaskResult => {
    const brand = brandSum(sales, t.brand, t.with_partner)
    const all = own + (t.with_partner ? sales.by_type.partner : 0)
    const actual = t.goal === "share" ? (all > 0 ? (brand / all) * 100 : 0) : brand
    const done = brand > 0 && actual >= t.target
    const reward = done ? (t.reward === "fixed" ? t.value : brand * t.value / 100) : 0
    return { id: t.id, brand: t.brand, done, actual: Math.round(actual * 10) / 10, target: t.target, goal: t.goal, reward }
  })
  const total = SALE_TYPES.reduce((a, t) => a + base[t], 0) + bonus + tasks.reduce((a, t) => a + t.reward, 0)
  return { base, plan: { amount: m.plan.amount, actual: own, done: planDone, bonus }, tasks, total }
}

// ── Строка сотрудника ──

export type Row = {
  employee_id: string
  name: string
  role: Role
  shifts: number
  shift_pay: number
  salary: number
  pot_share: number
  /** Удержано из доли котла по правилу «новый продавец» (досталось остальным) */
  new_cut: number
  kpi_pct: number
  /** KPI проставлен по всем пунктам */
  kpi_set: boolean
  kpi: number
  extras: number
  total: number
  advance: number
  to_pay: number
}

export type MonthResult = {
  pot: Pot
  rows: Row[]
  fot: number
  revenue: number
  fot_pct: number
  avg_items: number
}

export function kpiPct(items: KpiItem[], marks: Record<string, Mark> | undefined): { pct: number; set: boolean } {
  if (!items.length) return { pct: 0, set: true }
  const set = items.every((i) => marks?.[i.id] !== undefined)
  const pct = items.reduce((a, i) => a + i.weight * (marks?.[i.id] ?? 0) / 100, 0)
  return { pct: Math.round(pct * 10) / 10, set }
}

const round = (n: number) => Math.round(n)

export function calcMonth(s: Settings, month: string, m: MonthInput, sales: Sales, shifts: Shifts): MonthResult {
  const pot = calcPot(s, m, sales)
  const staff = s.employees.filter((e) => e.active || (shifts[e.id]?.month ?? 0) > 0 || m.extras.some((x) => x.employee_id === e.id))
  const sellers = staff.filter((e) => e.role === "seller" && (shifts[e.id]?.month ?? 0) > 0)
  const totalShifts = sellers.reduce((a, e) => a + shifts[e.id].month, 0)

  // Доли котла по сменам; новый продавец получает new_seller_pct %, остальное делится между «старыми» по сменам
  const share = new Map<string, number>()
  const cut = new Map<string, number>()
  let withheld = 0
  for (const e of sellers) {
    const full = totalShifts ? pot.total * shifts[e.id].month / totalShifts : 0
    const keep = isNewSeller(s, e, month) ? full * s.new_seller_pct / 100 : full
    share.set(e.id, keep)
    cut.set(e.id, full - keep)
    withheld += full - keep
  }
  const veterans = sellers.filter((e) => !isNewSeller(s, e, month))
  const vetShifts = veterans.reduce((a, e) => a + shifts[e.id].month, 0)
  if (withheld > 0 && vetShifts > 0) for (const e of veterans) share.set(e.id, share.get(e.id)! + withheld * shifts[e.id].month / vetShifts)

  const rows = staff.map((e): Row => {
    const sh = shifts[e.id] ?? { month: 0, first_half: 0 }
    const byShift = e.role === "seller" || e.role === "sub" || e.role === "photo"
    const shiftPay = byShift ? e.rate * sh.month : 0
    const salary = e.role === "backoffice" ? e.salary : 0
    const k = kpiPct(kpiItemsFor(s, e.role), m.kpi[e.id])
    const kpi = e.role === "seller" || e.role === "backoffice" ? e.kpi_max * k.pct / 100 : 0
    const extras = m.extras.filter((x) => x.employee_id === e.id).reduce((a, x) => a + x.amount, 0)
    const potShare = share.get(e.id) ?? 0
    const total = round(shiftPay + salary + potShare + kpi + extras)
    const advance = round(byShift ? e.rate * sh.first_half : salary * s.salary_advance_pct / 100)
    return {
      employee_id: e.id, name: e.name, role: e.role, shifts: sh.month,
      shift_pay: round(shiftPay), salary: round(salary), pot_share: round(potShare), new_cut: round(cut.get(e.id) ?? 0),
      kpi_pct: k.pct, kpi_set: k.set, kpi: round(kpi), extras: round(extras),
      total, advance: Math.min(advance, total), to_pay: total - Math.min(advance, total),
    }
  })
  const fot = rows.reduce((a, r) => a + r.total, 0)
  const revenue = SALE_TYPES.reduce((a, t) => a + sales.by_type[t], 0)
  return {
    pot, rows, fot, revenue: round(revenue),
    fot_pct: revenue > 0 ? Math.round((fot / revenue) * 1000) / 10 : 0,
    avg_items: sales.own_docs ? Math.round((sales.own_items / sales.own_docs) * 100) / 100 : 0,
  }
}

// ── Кабинет сотрудника: прогноз и калькулятор ──

/** Продажи, растянутые на весь месяц при текущем темпе (прошла доля месяца part от 0 до 1) */
export function scaleSales(sales: Sales, part: number): Sales {
  const k = part > 0 ? 1 / part : 1
  const mul = (r: Record<SaleType, number>) => Object.fromEntries(SALE_TYPES.map((t) => [t, r[t] * k])) as Record<SaleType, number>
  return {
    ...sales,
    by_type: mul(sales.by_type),
    returns: mul(sales.returns),
    brands: Object.fromEntries(Object.entries(sales.brands).map(([b, r]) => [b, mul(r)])),
  }
}

/** Все пункты KPI выполнены — для прогноза и калькулятора */
export function fullKpi(s: Settings): MonthInput["kpi"] {
  return Object.fromEntries(s.employees.map((e) => [e.id, Object.fromEntries(kpiItemsFor(s, e.role).map((i) => [i.id, 100 as Mark]))]))
}

export const emptySales = (): Sales => ({
  by_type: { own: 0, partner: 0, wholesale: 0 }, returns: { own: 0, partner: 0, wholesale: 0 },
  brands: {}, channels: {}, own_docs: 0, own_items: 0,
})
