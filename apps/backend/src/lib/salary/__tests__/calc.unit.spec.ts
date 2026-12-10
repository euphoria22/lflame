import { calcMonth, defaultSettings, emptyMonth, emptySales, Employee, fullKpi, kpiPct, MonthInput, Sales, Settings } from "../calc"
import { monthRange, msMonth, returnMonth } from "../ms-sales"

const seller = (id: string, extra: Partial<Employee> = {}): Employee =>
  ({ id, name: id, role: "seller", rate: 1500, salary: 0, kpi_max: 5000, active: true, start_date: "2025-01-01", ...extra })

function setup(): { s: Settings; m: MonthInput; sales: Sales } {
  const s = defaultSettings()
  s.employees = [
    seller("ivan"),
    seller("maxim"),
    { id: "dan", name: "Даниил", role: "backoffice", rate: 0, salary: 40000, kpi_max: 30000, active: true },
    { id: "liza", name: "Лиза", role: "photo", rate: 2500, salary: 0, kpi_max: 0, active: true },
  ]
  const sales = emptySales()
  sales.by_type = { own: 2_000_000, partner: 1_000_000, wholesale: 500_000 }
  sales.brands = { "C.P. Company": { own: 500_000, partner: 100_000, wholesale: 0 } }
  return { s, m: emptyMonth(), sales }
}

describe("зарплаты: расчёт месяца (ТЗ, п. 9.1)", () => {
  it("котёл 4 / 1,5 / 1 % делится по сменам, ставка за смену и KPI", () => {
    const { s, m, sales } = setup()
    m.kpi = fullKpi(s)
    const r = calcMonth(s, "2026-12", m, sales, { ivan: { month: 15, first_half: 8 }, maxim: { month: 5, first_half: 5 } })
    // 80 000 + 15 000 + 5 000
    expect(r.pot.total).toBe(100_000)
    const ivan = r.rows.find((x) => x.employee_id === "ivan")!
    expect(ivan.pot_share).toBe(75_000)
    expect(ivan.shift_pay).toBe(22_500)
    expect(ivan.kpi).toBe(5000)
    expect(ivan.total).toBe(102_500)
    // 30-го–3-го — смены, 14-го — KPI, 21-го — процент
    expect(ivan.payouts.map((p) => p.amount)).toEqual([22_500, 5000, 75_000])
    const dan = r.rows.find((x) => x.employee_id === "dan")!
    expect(dan.total).toBe(70_000)
    expect(dan.payouts.map((p) => p.amount)).toEqual([40_000, 30_000])
  })

  it("план: надбавка на все свои продажи или только на превышение", () => {
    const { s, m, sales } = setup()
    m.plan = { amount: 1_500_000, bonus_pct: 1, over_only: false }
    expect(calcMonth(s, "2026-12", m, sales, {}).pot.plan.bonus).toBe(20_000)
    m.plan.over_only = true
    expect(calcMonth(s, "2026-12", m, sales, {}).pot.plan.bonus).toBe(5_000)
    m.plan.amount = 3_000_000
    expect(calcMonth(s, "2026-12", m, sales, {}).pot.plan.bonus).toBe(0)
  })

  it("задачи по брендам: доля и сумма, фиксированная награда и процент", () => {
    const { s, m, sales } = setup()
    m.tasks = [
      { id: "a", brand: "c.p. company", goal: "share", target: 25, reward: "fixed", value: 10_000, with_partner: false },
      { id: "b", brand: "C.P. Company", goal: "share", target: 30, reward: "fixed", value: 10_000, with_partner: false },
      { id: "c", brand: "C.P. Company", goal: "sum", target: 600_000, reward: "pct", value: 1, with_partner: true },
    ]
    const t = calcMonth(s, "2026-12", m, sales, {}).pot.tasks
    expect(t.map((x) => x.done)).toEqual([true, false, true])
    expect(t[0].actual).toBe(25)
    expect(t[2].reward).toBe(6_000)
  })

  it("новый продавец получает 50 % доли, остальное — старым продавцам", () => {
    const { s, m, sales } = setup()
    s.employees[1] = seller("maxim", { start_date: "2026-11-15" })
    const r = calcMonth(s, "2026-12", m, sales, { ivan: { month: 10, first_half: 5 }, maxim: { month: 10, first_half: 5 } })
    const ivan = r.rows.find((x) => x.employee_id === "ivan")!
    const maxim = r.rows.find((x) => x.employee_id === "maxim")!
    expect(maxim.pot_share).toBe(25_000)
    expect(maxim.new_cut).toBe(25_000)
    expect(ivan.pot_share).toBe(75_000)
    // Через 2 месяца — уже полная доля
    expect(calcMonth(s, "2027-01", m, sales, { ivan: { month: 10, first_half: 5 }, maxim: { month: 10, first_half: 5 } }).rows.find((x) => x.employee_id === "maxim")!.pot_share).toBe(50_000)
  })

  it("подменный продавец и фотограф — только ставка за смену", () => {
    const { s, m, sales } = setup()
    s.employees.push({ id: "sub", name: "Подмена", role: "sub", rate: 1500, salary: 0, kpi_max: 5000, active: true })
    const r = calcMonth(s, "2026-12", { ...m, kpi: fullKpi(s) }, sales, { ivan: { month: 10, first_half: 5 }, sub: { month: 4, first_half: 4 }, liza: { month: 3, first_half: 1 } })
    expect(r.rows.find((x) => x.employee_id === "sub")).toMatchObject({ pot_share: 0, kpi: 0, total: 6000 })
    expect(r.rows.find((x) => x.employee_id === "liza")).toMatchObject({ total: 7500, payouts: [{ amount: 2500 }, { amount: 5000 }] })
    expect(r.rows.find((x) => x.employee_id === "ivan")!.pot_share).toBe(100_000)
  })

  it("KPI: 100 / 50 / 0 по весам, неполная отметка видна", () => {
    const { s } = setup()
    expect(kpiPct(s.kpi.backoffice, { orders: 100, site: 50, suppliers: 0, terms: 100 })).toEqual({ pct: 60, set: true })
    expect(kpiPct(s.kpi.seller, { consult: 100 })).toEqual({ pct: 25, set: false })
  })

  it("разовые выплаты и ФОТ в % от выручки", () => {
    const { s, m, sales } = setup()
    m.extras = [{ id: "x", employee_id: "dan", title: "Пиковая нагрузка", amount: 10_000 }]
    const r = calcMonth(s, "2026-12", m, sales, {})
    expect(r.rows.find((x) => x.employee_id === "dan")!.total).toBe(50_000)
    expect(r.fot_pct).toBe(Math.round((r.fot / 3_500_000) * 1000) / 10)
  })
})


describe("зарплаты: удержания", () => {
  it("удержание снимается с последней выплаты, не хватило — с предыдущих, остаток — на следующий месяц", () => {
    const { s, m, sales } = setup()
    m.deductions = [{ id: "d", employee_id: "liza", kind: "goods", title: "Куртка в счёт зарплаты", amount: 6000 }]
    const r = calcMonth(s, "2026-12", m, sales, { liza: { month: 3, first_half: 1 } })
    expect(r.rows.find((x) => x.employee_id === "liza")).toMatchObject({ total: 7500, deductions: 6000, net: 1500, carry: 0, payouts: [{ amount: 1500 }, { amount: 0 }] })
    m.deductions[0].amount = 9000
    expect(calcMonth(s, "2026-12", m, sales, { liza: { month: 3, first_half: 1 } }).rows.find((x) => x.employee_id === "liza"))
      .toMatchObject({ deductions: 7500, net: 0, carry: 1500 })
  })

  it("автоматические удержания (перерасчёт) складываются с внесёнными", () => {
    const { s, m, sales } = setup()
    const auto = [{ id: "r", employee_id: "dan", kind: "recalc" as const, title: "Перерасчёт", amount: 1000 }]
    m.deductions = [{ id: "d", employee_id: "dan", kind: "damage", title: "Обратная доставка", amount: 500 }]
    const r = calcMonth(s, "2026-12", m, sales, {}, auto)
    expect(r.rows.find((x) => x.employee_id === "dan")).toMatchObject({ total: 40_000, deductions: 1500, net: 38_500 })
    expect(r.deductions).toHaveLength(2)
    expect(r.fot).toBe(r.rows.reduce((a, x) => a + x.total, 0))
  })
})

describe("зарплаты: месяц возврата", () => {
  it("возврат относится к месяцу продажи, если продажа в этом или прошлом месяце", () => {
    expect(returnMonth("2026-12-05 12:00:00.000", "2026-11-20 12:00:00.000")).toBe("2026-11")
    expect(returnMonth("2026-12-05 12:00:00.000", "2026-12-01 12:00:00.000")).toBe("2026-12")
    expect(returnMonth("2026-12-05 12:00:00.000", "2026-10-20 12:00:00.000")).toBe("2026-12")
    expect(returnMonth("2026-12-05 12:00:00.000", undefined)).toBe("2026-12")
    // 30 ноября 22:00 по Москве — уже 1 декабря по Омску
    expect(msMonth("2026-11-30 22:00:00.000")).toBe("2026-12")
  })
})

describe("зарплаты: границы месяца по Омску во времени МС", () => {
  it("1-е число 00:00 по Омску = 21:00 по Москве накануне", () => {
    expect(monthRange("2026-12")).toEqual({ from: "2026-11-30 21:00:00", to: "2026-12-31 21:00:00" })
    expect(monthRange("2027-01").from).toBe("2026-12-31 21:00:00")
  })
})

describe("зарплаты: подписи выплат", () => {
  it("у каждой даты указано, за что выплата", () => {
    const s = defaultSettings()
    s.employees = [{ id: "ivan", name: "Иван", role: "seller", rate: 1500, salary: 0, kpi_max: 5000, active: true }]
    const r = calcMonth(s, "2026-12", emptyMonth(), emptySales(), { ivan: { month: 0, first_half: 0 } })
    expect(r.rows[0].payouts.map((p) => `${p.label} — ${p.what}`)).toEqual(["30-го – 3-го числа — оклад за смены", "14-го числа — KPI", "21-го числа — процент"])
  })
})

describe("зарплаты: правила месяца", () => {
  it("свои проценты котла месяца и итог вручную", () => {
    const s = defaultSettings()
    s.employees = [
      { id: "ivan", name: "Иван", role: "seller", rate: 1500, salary: 0, kpi_max: 5000, active: true },
      { id: "max", name: "Максим", role: "seller", rate: 1500, salary: 0, kpi_max: 5000, active: true },
    ]
    const sales = emptySales()
    sales.by_type = { own: 1_000_000, partner: 0, wholesale: 0 }
    const m = { ...emptyMonth(), pot_pct: { own: 5, partner: 0, wholesale: 0 }, manual: { max: 70_000 } }
    const r = calcMonth(s, "2026-06", m, sales, { ivan: { month: 10, first_half: 5 }, max: { month: 10, first_half: 5 } })
    expect(r.pot.total).toBe(50_000)
    expect(r.rows.find((x) => x.employee_id === "max")).toMatchObject({ manual: true, total: 70_000, net: 70_000 })
    // Котёл делится по сменам как обычно: доля Максима при ручном итоге просто не выплачивается
    expect(r.rows.find((x) => x.employee_id === "ivan")!.pot_share).toBe(25_000)
  })
})
