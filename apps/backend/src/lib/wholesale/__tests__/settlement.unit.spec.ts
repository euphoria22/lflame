import { orderMoney } from "../settlement"

const items = [{ qty: 1, returned_qty: 0, price: 9360, retail_price: 12000 }]

describe("деньги дроп-заказа", () => {
  it("обычный заказ: покупатель платит розницу, комиссия партнёру — разница", () => {
    const m = orderMoney({ deferred: false, delivery_cost: 0 }, items)
    expect(m.due).toBe(12000)
    expect(m.commission).toBe(2640)
  })
  it("заказ с сайта с комиссией: партнёр должен свою цену", () => {
    const m = orderMoney({ deferred: true, delivery_cost: 0 }, items)
    expect(m.due).toBe(9360)
  })
  it("заказ с сайта без комиссии: партнёр должен полную цену", () => {
    const m = orderMoney({ deferred: true, delivery_cost: 400, no_commission: true }, items)
    expect(m.due).toBe(12400)
    expect(m.commission).toBe(0)
  })
  it("распродажа: комиссии нет, депозит — сумма × множитель", () => {
    const m = orderMoney({ deferred: false, delivery_cost: 0, sale_pct: 15, deposit_k: 2 }, [{ qty: 1, returned_qty: 0, price: 10200, retail_price: 12000 }])
    expect(m.commission).toBe(0)
    expect(m.due).toBe(10200)
    expect(m.deposit).toBe(20400)
  })
})
