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

import { netLines } from "../import"

describe("загрузка из МС: отгрузки минус возвраты", () => {
  it("4 худи, одно вернули, дозаказали другой размер — 3 + 1", () => {
    const l = netLines(
      [{ key: "variant:m", retail: 10000, qty: 4 }, { key: "variant:l", retail: 10000, qty: 1 }],
      [{ key: "variant:m", retail: 10000, qty: 1 }],
    )
    expect(l.map((x) => [x.key, x.qty - x.returned])).toEqual([["variant:m", 3], ["variant:l", 1]])
  })
  it("возврат по другой цене списывается с того же товара; чужой возврат не учитывается", () => {
    const l = netLines([{ key: "a", retail: 100, qty: 2 }], [{ key: "a", retail: 90, qty: 1 }, { key: "b", retail: 50, qty: 1 }])
    expect(l).toEqual([{ key: "a", retail: 100, qty: 2, returned: 1 }])
  })
  it("одинаковые позиции из двух отгрузок складываются", () => {
    expect(netLines([{ key: "a", retail: 100, qty: 1 }, { key: "a", retail: 100, qty: 2 }], [])).toEqual([{ key: "a", retail: 100, qty: 3, returned: 0 }])
  })
})

import { customDropPrice } from "../dropship"
import { orderMoney as money } from "../settlement"

describe("своя цена партнёра", () => {
  it("комиссия от цены продажи: 11 000 ₽, 10% — партнёру 1 100, нам 9 900", () => {
    const price = customDropPrice("commission", 11000, 9990, 10)
    expect(price).toBe(9900)
    const m = money({ deferred: false, delivery_cost: 0, sale_pct: null }, [{ qty: 1, returned_qty: 0, price, retail_price: 11000 }])
    expect([m.retail, m.drop, m.commission, m.due, m.deposit]).toEqual([11000, 9900, 1100, 11000, 0])
  })
  it("скидка от розницы: 9 990 − 10% = 8 991 нам, партнёру 2 009", () => {
    const price = customDropPrice("discount", 11000, 9990, 10)
    expect(price).toBe(8991)
    const m = money({ deferred: true, delivery_cost: 0, sale_pct: null }, [{ qty: 1, returned_qty: 0, price, retail_price: 11000 }])
    expect([m.commission, m.due]).toEqual([2009, 8991])
  })
  it("заработок на депозит: во взаимозачёте комиссии нет, партнёр с сайта должен всю цену продажи", () => {
    const m = money({ deferred: true, delivery_cost: 0, sale_pct: null, custom_deposit: true }, [{ qty: 1, returned_qty: 0, price: 9900, retail_price: 11000 }])
    expect([m.commission, m.due, m.deposit]).toEqual([0, 11000, 1100])
  })
  it("доставка своей службой: входит в сумму к оплате, но не в комиссию и не в депозит", () => {
    const it2 = [{ qty: 1, returned_qty: 0, price: 9900, retail_price: 11000 }]
    const dep = money({ deferred: false, delivery_cost: 450, sale_pct: null, custom_deposit: true }, it2)
    expect([dep.due, dep.deposit, dep.commission]).toEqual([11450, 1100, 0])
    const sale = money({ deferred: false, delivery_cost: 450, sale_pct: 30, deposit_k: 2 }, [{ qty: 1, returned_qty: 0, price: 7000, retail_price: 10000 }])
    expect([sale.due, sale.deposit]).toEqual([7450, 14000])
    const plain = money({ deferred: false, delivery_cost: 450 }, it2)
    expect([plain.due, plain.commission]).toEqual([11450, 1100])
  })
})
