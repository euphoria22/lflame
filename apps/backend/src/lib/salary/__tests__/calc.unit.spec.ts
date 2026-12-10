import { calcMonth, defaultSettings, emptyMonth, emptySales, Employee, fullKpi, kpiPct, MonthInput, Sales, Settings } from "../calc"
import { monthRange } from "../ms-sales"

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
    expect(ivan.advance).toBe(12_000)
    expect(ivan.to_pay).toBe(90_500)
    const dan = r.rows.find((x) => x.employee_id === "dan")!
    expect(dan.total).toBe(70_000)
    expect(dan.advance).toBe(20_000)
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
    expect(r.rows.find((x) => x.employee_id === "liza")).toMatchObject({ total: 7500, advance: 2500 })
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


describe("зарплаты: границы месяца по Омску во времени МС", () => {
  it("1-е число 00:00 по Омску = 21:00 по Москве накануне", () => {
    expect(monthRange("2026-12")).toEqual({ from: "2026-11-30 21:00:00", to: "2026-12-31 21:00:00" })
    expect(monthRange("2027-01").from).toBe("2026-12-31 21:00:00")
  })
})
