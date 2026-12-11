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
  /** График выплат по должностям: когда и какие части зарплаты выплачиваются */
  payouts: Record<Role, PayoutRule[]>
  /** С какого месяца сотрудники видят «Мою зарплату» (раньше была другая система оплаты) */
  staff_from: string
}

/**
 * Части зарплаты для графика выплат: shifts — ставка за все смены месяца, shifts_1 / shifts_2 — за смены
 * с 1 по 15 и с 16 числа, salary — оклад, kpi, pot — доля котла, extras — разовые выплаты
 */
export type PayPart = "shifts" | "shifts_1" | "shifts_2" | "salary" | "kpi" | "pot" | "extras"
export const PAY_PART_LABEL: Record<PayPart, string> = {
  shifts: "оклад за смены", shifts_1: "оклад за смены 1–15", shifts_2: "оклад за смены 16–конец", salary: "оклад", kpi: "KPI", pot: "процент", extras: "разовые выплаты",
}
export type PayoutRule = { id: string; label: string; parts: PayPart[] }

/** Удержание: не штраф, а возмещение — материальная ответственность, вещь в счёт зарплаты, переплата */
export type DeductionKind = "damage" | "goods" | "other" | "recalc" | "carry"
export const DEDUCTION_LABEL: Record<DeductionKind, string> = {
  damage: "Материальная ответственность",
  goods: "Вещь в счёт зарплаты",
  other: "Другое",
  recalc: "Перерасчёт по возвратам",
  carry: "Остаток удержаний",
}
export type Deduction = { id: string; employee_id: string; kind: DeductionKind; title: string; amount: number }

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
  /** Удержания, внесённые владельцем */
  deductions: Deduction[]
  /** Свои проценты котла для этого месяца (для прошлых месяцев со старой системой оплаты) */
  pot_pct?: Record<SaleType, number> | null
  /** Зарплата вручную: итог сотрудника за месяц без расчёта (id сотрудника → сумма) */
  manual?: Record<string, number>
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
  /** Для «Финансов»: число продаж (чеков и отгрузок), товаров и себестоимость по типам за вычетом возвратов */
  docs: Record<SaleType, number>
  items: Record<SaleType, number>
  cost: Record<SaleType, number>
  /** Продажи товаров с отметкой «Предзаказ» на сайте */
  preorder: { docs: number; items: number; revenue: number; cost: number }
  /** Товары месяца: id товара МС → название, бренд, штук, выручка, себестоимость */
  products: Record<string, { name: string; brand: string; qty: number; revenue: number; cost: number }>
  /** Проданных штук без себестоимости в МС — маржа по ним завышена */
  no_cost_items: number
  /** Какие товары проданы без себестоимости: id товара МС → название, бренд, штук, выручка */
  no_cost_products?: Record<string, { name: string; brand: string; qty: number; revenue: number }>
  /** Откуда себестоимость: «report» — отчёт МС «Прибыльность» (с 11.12.2026); нет — старый расчёт, перечитать */
  cost_source?: "report"
  /** Услуги (доставка и т. п.) за вычетом возвратов, ₽ — только для «Финансов», в котёл не входят */
  services?: number
  /** Месяц раньше начала истории предзаказов — предзаказы по текущим отметкам, приблизительно */
  preorder_approx?: boolean
  /** «order» — предзаказы посчитаны по заказам-предзаказам (отгрузки по таким заказам); без него — старый кэш по отметкам товаров */
  preorder_by?: "order"
  /** Себестоимость по брендам за вычетом возвратов, ₽ — для «Финансов» */
  brand_cost?: Record<string, number>
  /** Товары-предзаказы: id товара МС → название, бренд, штук, выручка, себестоимость (за вычетом возвратов) */
  /** Себестоимость взята из закупочной цены карточки товара (нет в отчёте МС): цена, валюта, в рублях за шт. */
  buyprice_products?: Record<string, { name: string; brand: string; qty: number; price: number; currency: string; rub: number }>
  preorder_products?: Record<string, { name: string; brand: string; qty: number; revenue: number; cost: number }>
  /** Продажи до вычета возвратов и возвраты: документов, штук */
  gross: Record<SaleType, number>
  return_docs: Record<SaleType, number>
  return_items: Record<SaleType, number>
  /** По каналам («Магазин (касса)», la:flamme, партнёры…): продажи, возвраты, себестоимость */
  channel_stats: Record<string, { type: SaleType; docs: number; items: number; revenue: number; cost: number; return_docs: number; return_items: number; returns: number }>
  /** Что возвращают: товары (первые 50) и бренды, ₽ */
  returned_products: Record<string, { name: string; brand: string; qty: number; revenue: number; cost: number }>
  returned_brands: Record<string, number>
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

/** График выплат (владелец, 10.12.2026); числа — следующего месяца, кроме первой выплаты фотографу */
export const DEFAULT_PAYOUTS: Record<Role, PayoutRule[]> = {
  seller: [
    { id: "p1", label: "30-го – 3-го числа", parts: ["shifts"] },
    { id: "p2", label: "14-го числа", parts: ["kpi"] },
    { id: "p3", label: "21-го числа", parts: ["pot", "extras"] },
  ],
  sub: [{ id: "p1", label: "30-го – 3-го числа", parts: ["shifts", "extras"] }],
  photo: [
    { id: "p1", label: "14-го – 16-го числа (этого месяца)", parts: ["shifts_1"] },
    { id: "p2", label: "30-го – 1-го числа", parts: ["shifts_2", "extras"] },
  ],
  backoffice: [
    { id: "p1", label: "1-го числа", parts: ["salary"] },
    { id: "p2", label: "21-го числа", parts: ["kpi", "extras"] },
  ],
  onetime: [{ id: "p1", label: "по договорённости", parts: ["extras"] }],
}

export function defaultSettings(): Settings {
  return {
    owners: [],
    employees: [],
    pot_pct: { own: 4, partner: 1.5, wholesale: 1 },
    channels: { "la:flamme": "own", ...Object.fromEntries(PARTNER_CHANNELS.map((c) => [c, "partner" as SaleType])), "Опт": "wholesale" },
    kpi: DEFAULT_KPI,
    new_seller_months: 2,
    new_seller_pct: 50,
    payouts: DEFAULT_PAYOUTS,
    staff_from: "2026-12",
  }
}

export const emptyMonth = (): MonthInput => ({ plan: { amount: 0, bonus_pct: 0, over_only: false }, tasks: [], extras: [], kpi: {}, deductions: [] })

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
  /** Итог вписан владельцем вручную, без расчёта */
  manual?: boolean
  kpi: number
  extras: number
  /** Заработано за месяц */
  total: number
  /** Удержания за месяц, применённые к выплатам */
  deductions: number
  /** К выплате всего = заработано − удержания (не меньше 0) */
  net: number
  /** Удержания, не покрытые выплатами месяца, — переходят на следующий месяц */
  carry: number
  /** what — за что выплата: «оклад за смены», «KPI», «процент» (только части, которые есть у сотрудника) */
  payouts: { label: string; what: string; amount: number }[]
}

export type MonthResult = {
  pot: Pot
  rows: Row[]
  fot: number
  revenue: number
  fot_pct: number
  avg_items: number
  /** Все удержания месяца: внесённые владельцем и автоматические (перерасчёт, остаток) */
  deductions: Deduction[]
}

export function kpiPct(items: KpiItem[], marks: Record<string, Mark> | undefined): { pct: number; set: boolean } {
  if (!items.length) return { pct: 0, set: true }
  const set = items.every((i) => marks?.[i.id] !== undefined)
  const pct = items.reduce((a, i) => a + i.weight * (marks?.[i.id] ?? 0) / 100, 0)
  return { pct: Math.round(pct * 10) / 10, set }
}

const round = (n: number) => Math.round(n)

/** Выплаты по графику: удержания снимаются с последней выплаты, не хватает — с предыдущих */
export function splitPayouts(rules: PayoutRule[], parts: Record<PayPart, number>, deduct: number) {
  const list = rules.length ? rules : [{ id: "p", label: "выплата", parts: [] as PayPart[] }]
  const amounts = list.map((r) => r.parts.reduce((a, p) => a + parts[p], 0))
  // Часть, которой нет в графике, всё равно выплачивается — с последней выплатой
  const all = new Set(list.flatMap((r) => r.parts))
  let rest = 0
  for (const p of ["salary", "kpi", "pot", "extras"] as PayPart[]) if (!all.has(p)) rest += parts[p]
  if (!all.has("shifts")) {
    if (!all.has("shifts_1")) rest += parts.shifts_1
    if (!all.has("shifts_2")) rest += parts.shifts_2
  }
  amounts[amounts.length - 1] += rest
  let left = deduct
  for (let i = amounts.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(amounts[i], left)
    amounts[i] -= take
    left -= take
  }
  const what = (r: PayoutRule, last: boolean) => {
    const names = r.parts.filter((p) => p !== "extras" || parts.extras > 0).map((p) => PAY_PART_LABEL[p])
    if (last && rest > 0) names.push("остальное")
    if (last && deduct > 0) names.push("минус удержания")
    return names.join(", ")
  }
  return { payouts: list.map((r, i) => ({ label: r.label, what: what(r, i === list.length - 1), amount: Math.round(amounts[i]) })), carry: Math.round(left) }
}

export function calcMonth(settings: Settings, month: string, m: MonthInput, sales: Sales, shifts: Shifts, auto: Deduction[] = []): MonthResult {
  // Свои проценты котла месяца — поверх общих настроек
  const s: Settings = m.pot_pct ? { ...settings, pot_pct: { ...settings.pot_pct, ...m.pot_pct } } : settings
  const pot = calcPot(s, m, sales)
  const deductions = [...auto, ...(m.deductions ?? [])].filter((d) => d.amount > 0)
  const manual = m.manual ?? {}
  const staff = s.employees.filter((e) => e.active || (shifts[e.id]?.month ?? 0) > 0 || m.extras.some((x) => x.employee_id === e.id) || deductions.some((x) => x.employee_id === e.id) || manual[e.id] !== undefined)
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
    const first = byShift ? round(e.rate * Math.min(sh.first_half, sh.month)) : 0
    const parts: Record<PayPart, number> = {
      shifts: round(shiftPay), shifts_1: first, shifts_2: round(shiftPay) - first,
      salary: round(salary), kpi: round(kpi), pot: round(potShare), extras: round(extras),
    }
    const ded = round(deductions.filter((d) => d.employee_id === e.id).reduce((a, d) => a + d.amount, 0))
    if (manual[e.id] !== undefined) {
      // Итог вручную: без смен, котла и KPI; одна выплата
      const amount = round(manual[e.id])
      const sp = splitPayouts([{ id: "m", label: "вручную", parts: ["extras"] }], { shifts: 0, shifts_1: 0, shifts_2: 0, salary: 0, kpi: 0, pot: 0, extras: amount }, ded)
      return {
        employee_id: e.id, name: e.name, role: e.role, shifts: sh.month, shift_pay: 0, salary: 0, pot_share: 0, new_cut: 0,
        kpi_pct: 0, kpi_set: true, kpi: 0, extras: 0, manual: true,
        total: amount, deductions: ded - sp.carry, net: Math.max(0, amount - ded), carry: sp.carry, payouts: [{ label: "вручную", what: "итог за месяц", amount: sp.payouts[0].amount }],
      }
    }
    const split = splitPayouts(s.payouts?.[e.role] ?? DEFAULT_PAYOUTS[e.role], parts, ded)
    return {
      employee_id: e.id, name: e.name, role: e.role, shifts: sh.month,
      shift_pay: round(shiftPay), salary: round(salary), pot_share: round(potShare), new_cut: round(cut.get(e.id) ?? 0),
      kpi_pct: k.pct, kpi_set: k.set, kpi: round(kpi), extras: round(extras),
      total, deductions: ded - split.carry, net: Math.max(0, total - ded), carry: split.carry, payouts: split.payouts,
    }
  })
  const fot = rows.reduce((a, r) => a + r.total, 0)
  const revenue = SALE_TYPES.reduce((a, t) => a + sales.by_type[t], 0)
  return {
    pot, rows, fot, revenue: round(revenue),
    fot_pct: revenue > 0 ? Math.round((fot / revenue) * 1000) / 10 : 0,
    avg_items: sales.own_docs ? Math.round((sales.own_items / sales.own_docs) * 100) / 100 : 0,
    deductions,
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
  docs: { own: 0, partner: 0, wholesale: 0 }, items: { own: 0, partner: 0, wholesale: 0 }, cost: { own: 0, partner: 0, wholesale: 0 },
  preorder: { docs: 0, items: 0, revenue: 0, cost: 0 }, products: {}, no_cost_items: 0,
  gross: { own: 0, partner: 0, wholesale: 0 }, return_docs: { own: 0, partner: 0, wholesale: 0 }, return_items: { own: 0, partner: 0, wholesale: 0 },
  channel_stats: {}, returned_products: {}, returned_brands: {},
})
