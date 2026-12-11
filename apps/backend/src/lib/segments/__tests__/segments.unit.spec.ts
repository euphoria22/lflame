import { cleanFilters, matches, Person } from "../segments"

const DAY = 86400_000
const now = Date.parse("2026-12-11T12:00:00Z")
const person = (over: Partial<Person> = {}): Person => ({
  key: "p:+79990000000", name: "Анна", email: "a@test.local", phone: "+79990000000", customer_id: "cus_1", city: "Омск", tags: ["vip"], level: "MEMBER", subscribed: true,
  sum: 50000, count: 3, site: 1, shop: 2, first: now - 300 * DAY, last: now - 120 * DAY,
  items: [
    { date: now - 120 * DAY, amount: 0, brand: "Stone Island", category: "Худи", size: "M", source: "shop" },
    { date: now - 300 * DAY, amount: 0, brand: "C.P. Company", category: "Куртки", size: "L", source: "site" },
  ],
  ...over,
})

describe("сегменты клиентов", () => {
  it("покупал бренд и размер — в одной вещи", () => {
    expect(matches(person(), { brands: ["stone island"], sizes: ["M"] }, now)).toBe(true)
    expect(matches(person(), { brands: ["Stone Island"], sizes: ["L"] }, now)).toBe(false)
  })

  it("покупки за период", () => {
    expect(matches(person(), { brands: ["C.P. Company"], bought_days: 180 }, now)).toBe(false)
    expect(matches(person(), { brands: ["C.P. Company"], bought_days: 365 }, now)).toBe(true)
  })

  it("не покупал N дней / покупал недавно", () => {
    expect(matches(person(), { inactive_days: 90 }, now)).toBe(true)
    expect(matches(person(), { inactive_days: 180 }, now)).toBe(false)
    expect(matches(person(), { active_days: 90 }, now)).toBe(false)
    expect(matches(person({ last: null }), { inactive_days: 90 }, now)).toBe(false)
  })

  it("сумма, уровень, теги, город, подписка, канал", () => {
    expect(matches(person(), { min_sum: 40000, levels: ["MEMBER"], tags: ["VIP"], city: "омск", subscribed: "yes", source: "both" }, now)).toBe(true)
    expect(matches(person(), { max_sum: 10000 }, now)).toBe(false)
    expect(matches(person(), { source: "shop" }, now)).toBe(false)
    expect(matches(person({ email: null }), { contact: "email" }, now)).toBe(false)
  })

  it("чистит фильтры из запроса", () => {
    expect(cleanFilters({ brands: ["  A ", ""], min_sum: "-5", subscribed: "maybe", source: "shop", inactive_days: "90" }))
      .toMatchObject({ brands: ["A"], min_sum: 0, subscribed: "", source: "shop", inactive_days: 90 })
  })
})
