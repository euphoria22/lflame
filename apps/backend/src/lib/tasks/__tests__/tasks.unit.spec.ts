import { cleanRule, ruleOn, Rule } from "../settings"
import { diffStock, partnerText } from "../stock"

const rule = (p: Partial<Rule>): Rule => ({ id: "r", title: "Полы", note: "", assignee: null, repeat: "weekly", weekdays: [0], month_day: 1, date: "2026-12-01", enabled: true, ...p })

describe("повторяющиеся задачи", () => {
  it("каждую неделю — по выбранным дням (0 — понедельник)", () => {
    expect(ruleOn(rule({ weekdays: [0] }), "2026-12-14")).toBe(true) // понедельник
    expect(ruleOn(rule({ weekdays: [0] }), "2026-12-15")).toBe(false)
  })
  it("не раньше даты начала и не когда выключена", () => {
    expect(ruleOn(rule({ repeat: "daily", date: "2026-12-20" }), "2026-12-19")).toBe(false)
    expect(ruleOn(rule({ repeat: "daily", enabled: false }), "2026-12-19")).toBe(false)
  })
  it("раз в месяц: 31-е в коротком месяце — последний день", () => {
    expect(ruleOn(rule({ repeat: "monthly", month_day: 31 }), "2027-02-28")).toBe(true)
    expect(ruleOn(rule({ repeat: "monthly", month_day: 15 }), "2026-12-15")).toBe(true)
    expect(ruleOn(rule({ repeat: "monthly", month_day: 15 }), "2026-12-16")).toBe(false)
  })
  it("один раз — только в свой день", () => {
    expect(ruleOn(rule({ repeat: "once", date: "2026-12-20" }), "2026-12-20")).toBe(true)
    expect(ruleOn(rule({ repeat: "once", date: "2026-12-20" }), "2026-12-27")).toBe(false)
  })
  it("проверка правила: без дней недели — ошибка", () => {
    expect(() => cleanRule({ title: "Пыль", repeat: "weekly", weekdays: [], date: "2026-12-01" })).toThrow("дни недели")
  })
})

describe("остатки для витрин", () => {
  const products = [{ id: "p1", title: "Худи", handle: "hudi", thumbnail: null, sizes: [{ id: "v1", size: "S", product_id: "p1" }, { id: "v2", size: "M", product_id: "p1" }] }]
  it("размер закончился и появился", () => {
    expect(diffStock(products, { v1: 1, v2: 0 }, new Map([["v1", 0], ["v2", 3]]))).toEqual([{ product_id: "p1", out: ["S"], back: ["M"], left: ["M"] }])
  })
  it("новый размер (нет в снимке) — не событие", () => {
    expect(diffStock(products, { v1: 2 }, new Map([["v1", 2], ["v2", 1]]))).toEqual([])
  })
  it("текст для партнёра", () => {
    expect(partnerText("stock_out", "Худи", ["S"], false)).toBe("Закончился размер S: Худи")
    expect(partnerText("stock_out", "Худи", ["S", "M"], true)).toBe("Закончился полностью: Худи")
    expect(partnerText("stock_back", "Худи", ["S", "M"], false)).toBe("Снова в наличии размеры S, M: Худи")
  })
})

describe("заказ с полным возвратом денег", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { fullyRefunded } = require("../orders") as typeof import("../orders")
  it("не попадает в «Собрать и упаковать»", () => {
    expect(fullyRefunded({ payment_collections: [{ captured_amount: 17990, refunded_amount: 17990 }] })).toBe(true)
    expect(fullyRefunded({ payment_collections: [{ captured_amount: { numeric: 17990 }, refunded_amount: { numeric: 17990 } }] })).toBe(true)
    expect(fullyRefunded({ payment_collections: [{ captured_amount: 17990, refunded_amount: 5000 }] })).toBe(false)
    expect(fullyRefunded({ payment_collections: [{ captured_amount: 0, refunded_amount: 0 }] })).toBe(false)
    expect(fullyRefunded({ payment_collections: [] })).toBe(false)
  })
})
