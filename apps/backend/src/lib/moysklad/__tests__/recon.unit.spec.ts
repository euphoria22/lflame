import { findIssues, groupIssues, periodRange, ReconInput } from "../recon"

const H = "https://api.moysklad.ru/api/remap/1.2"
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`
const ref = (type: string, n: number) => ({ meta: { href: `${H}/entity/${type}/${id(n)}`, type } })
const state = (n: number) => ({ meta: { href: `${H}/entity/customerorder/metadata/states/${id(n)}` } })
const ch = ref("saleschannel", 900)
const base = (): ReconInput => ({
  orders: [], demands: [], returns: [], retailReturns: [], payments: [], profit: [],
  states: new Map([[id(1), "Новый"], [id(2), "Отменён"], [id(3), "Предзаказ"]]), now: new Date("2026-12-11T12:00:00+03:00"),
})
const codes = (x: ReconInput) => findIssues(x).map((i) => i.code).sort()

describe("сверка МойСклад", () => {
  it("заказ на 10 000, отгружено на 20 000 — «отгружено больше»", () => {
    const x = base()
    x.orders = [{ id: id(10), name: "00010", moment: "2026-12-01 10:00:00.000", sum: 1_000_000, shippedSum: 2_000_000, payedSum: 2_000_000, state: state(1), salesChannel: ch }]
    x.demands = [{ id: id(20), name: "D1", moment: "2026-12-02 10:00:00.000", sum: 2_000_000, payedSum: 0, customerOrder: ref("customerorder", 10), salesChannel: ch }]
    const i = findIssues(x)
    expect(i.map((v) => v.code).sort()).toEqual(["overpaid", "overshipped"])
    expect(i.find((v) => v.code === "overshipped")!.amount).toBe(10_000)
  })

  it("правильный заказ — без ошибок; оплата, привязанная к отгрузке, тоже считается", () => {
    const x = base()
    x.orders = [{ id: id(10), name: "1", moment: "2026-11-01 10:00:00.000", sum: 500_000, shippedSum: 500_000, payedSum: 0, state: state(1), salesChannel: ch }]
    x.demands = [{ id: id(20), name: "D", moment: "2026-11-02 10:00:00.000", sum: 500_000, payedSum: 500_000, customerOrder: ref("customerorder", 10), salesChannel: ch }]
    expect(codes(x)).toEqual([])
  })

  it("отгружено, но не оплачено; без канала", () => {
    const x = base()
    x.orders = [{ id: id(10), name: "1", moment: "2026-12-10 10:00:00.000", sum: 300_000, shippedSum: 300_000, payedSum: 100_000, state: state(1) }]
    const i = findIssues(x)
    expect(i.map((v) => v.code).sort()).toEqual(["no_channel", "unpaid"])
    expect(i.find((v) => v.code === "unpaid")!.amount).toBe(2000)
  })

  it("отменённый заказ с отгрузкой и оплатой", () => {
    const x = base()
    x.orders = [{ id: id(10), name: "1", moment: "2026-12-10 10:00:00.000", sum: 300_000, shippedSum: 300_000, payedSum: 300_000, state: state(2), salesChannel: ch }]
    expect(codes(x)).toEqual(["cancelled_paid", "cancelled_shipped"])
  })

  it("давно не отгружен / частично; предзаказ и свежий заказ — не ошибка", () => {
    const x = base()
    x.orders = [
      { id: id(10), name: "old", moment: "2026-11-01 10:00:00.000", sum: 300_000, shippedSum: 0, payedSum: 0, state: state(1), salesChannel: ch },
      { id: id(11), name: "part", moment: "2026-11-01 10:00:00.000", sum: 300_000, shippedSum: 100_000, payedSum: 100_000, state: state(1), salesChannel: ch },
      { id: id(12), name: "pre", moment: "2026-11-01 10:00:00.000", sum: 300_000, shippedSum: 0, payedSum: 300_000, state: state(3), salesChannel: ch },
      { id: id(13), name: "new", moment: "2026-12-10 10:00:00.000", sum: 300_000, shippedSum: 0, payedSum: 0, state: state(1), salesChannel: ch },
    ]
    expect(findIssues(x).map((i) => `${i.code}:${i.doc.name}`).sort()).toEqual(["not_shipped:old", "partly_shipped:part"])
  })

  it("отгрузка без заказа, возвраты без отгрузки и больше отгрузки, непроведённые", () => {
    const x = base()
    x.demands = [
      { id: id(20), name: "D", moment: "2026-12-02 10:00:00.000", sum: 100_000, payedSum: 100_000, salesChannel: ch },
      { id: id(21), name: "D2", moment: "2026-12-02 10:00:00.000", sum: 100_000, applicable: false },
    ]
    x.returns = [
      { id: id(30), name: "R1", moment: "2026-12-03 10:00:00.000", sum: 80_000, payedSum: 80_000, demand: ref("demand", 20) },
      { id: id(31), name: "R2", moment: "2026-12-03 10:00:00.000", sum: 80_000, payedSum: 0, demand: ref("demand", 20) },
      { id: id(32), name: "R3", moment: "2026-12-03 10:00:00.000", sum: 10_000, payedSum: 10_000 },
    ]
    x.retailReturns = [{ id: id(40), name: "RR", moment: "2026-12-03 10:00:00.000", sum: 5_000 }]
    expect(codes(x)).toEqual(["demand_no_order", "not_applicable", "retail_return_no_receipt", "return_gt_demand", "return_no_demand", "return_not_refunded"])
  })

  it("платёж без документа, себестоимость и цена 0", () => {
    const x = base()
    x.payments = [
      { kind: "paymentin", id: id(50), name: "P", moment: "2026-12-03 10:00:00.000", sum: 10_000, operations: [] },
      { kind: "cashin", id: id(51), name: "C", moment: "2026-12-03 10:00:00.000", sum: 10_000, operations: [ref("customerorder", 10)] },
    ]
    x.profit = [
      { assortment: { ...ref("variant", 60), name: "Куртка (M)" }, sellQuantity: 2, sellSum: 2_000_000, sellCostSum: 0 },
      { assortment: { ...ref("product", 61), name: "Кепка" }, sellQuantity: 1, sellSum: 0, sellCostSum: 100_000 },
      { assortment: { ...ref("product", 62), name: "Шапка" }, sellQuantity: 1, sellSum: 50_000, sellCostSum: 100_000 },
      { assortment: { ...ref("service", 63), name: "Доставка" }, sellQuantity: 1, sellSum: 50_000, sellCostSum: 0 },
    ]
    expect(findIssues(x).map((i) => `${i.code}:${i.doc.name}`).sort()).toEqual(["below_cost:Шапка", "payment_unlinked:P", "zero_cost:Куртка (M)", "zero_price:Кепка"])
  })

  it("группы: все проверки по порядку, сумма и счётчик", () => {
    const x = base()
    x.orders = [{ id: id(10), name: "1", moment: "2026-12-10 10:00:00.000", sum: 300_000, shippedSum: 300_000, payedSum: 0, state: state(1), salesChannel: ch }]
    const g = groupIssues(findIssues(x))
    expect(g.find((v) => v.code === "unpaid")).toMatchObject({ count: 1, amount: 3000 })
    expect(g.filter((v) => v.count).length).toBe(1)
  })

  it("периоды по Москве", () => {
    const now = new Date("2026-12-31T22:30:00Z") // 1 января 01:30 по Москве
    expect(periodRange({ kind: "month", at: "" }, now)).toMatchObject({ from: "2027-01-01 00:00:00", to: "2027-02-01 00:00:00" })
    expect(periodRange({ kind: "month", at: "2026-12" }, now)).toMatchObject({ from: "2026-12-01 00:00:00", to: "2027-01-01 00:00:00", label: "декабрь 2026" })
    expect(periodRange({ kind: "quarter", at: "2026-Q4" }, now)).toMatchObject({ from: "2026-10-01 00:00:00", to: "2027-01-01 00:00:00" })
    expect(periodRange({ kind: "year", at: "2026" }, now)).toMatchObject({ from: "2026-01-01 00:00:00", to: "2027-01-01 00:00:00" })
    expect(periodRange({ kind: "all", at: "" }, now).from).toBe("2000-01-01 00:00:00")
  })
})
