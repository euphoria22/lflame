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

import { saleOwnItems } from "../dropship"
import { moscowMonthStart } from "../settlement"

describe("распродажа со своей ценой", () => {
  const sites = new Map([["hat", 10500], ["tee", 5000]])
  const line = (variant_id: string, qty = 1) => ({ variant_id, title: variant_id, qty, price: 9000, retail_price: 12000 })
  it("продал по цене сайта или дешевле — заработка нет, депозит × множитель от фактической суммы", () => {
    const r = saleOwnItems([line("hat"), line("tee")], { hat: 10500, tee: 4500 }, sites, 2)
    expect(r.items.map((i) => [i.price, i.retail_price])).toEqual([[10500, 10500], [4500, 4500]])
    expect(r.earn).toBe(0)
    expect(r.deposit_k).toBe(2)
    const m = orderMoney({ deferred: true, delivery_cost: 0, sale_own: true, deposit_k: r.deposit_k }, r.items.map((i) => ({ ...i, returned_qty: 0 })))
    expect(m.due).toBe(15000)
    expect(m.deposit).toBe(30000)
    expect(m.commission).toBe(0)
  })
  it("дороже сайта в пределах 3% (округления) — всё равно «по цене сайта»: нам вся сумма, заработка нет, депозит есть", () => {
    const r = saleOwnItems([line("hat")], { hat: 5650 }, new Map([["hat", 5590]]), 2)
    expect(r.items[0].price).toBe(5650)
    expect(r.earn).toBe(0)
    const m = orderMoney({ deferred: true, delivery_cost: 0, sale_own: true, deposit_k: 2 }, r.items.map((i) => ({ ...i, returned_qty: 0 })))
    expect(m.commission).toBe(0)
    expect(m.deposit).toBe(11300)
    // Больше 3% — уже заработок, без депозита
    const r2 = saleOwnItems([line("hat")], { hat: 5800 }, new Map([["hat", 5590]]), 2)
    expect([r2.items[0].price, r2.earn]).toEqual([5590, 210])
  })
  it("продал дороже цены сайта — разница его заработок, этот товар без депозита; другой товар по цене сайта — в депозит", () => {
    const r = saleOwnItems([line("hat"), line("tee")], { hat: 12000, tee: 5000 }, sites, 2)
    expect(r.earn).toBe(1500)
    const site = orderMoney({ deferred: true, delivery_cost: 0, sale_own: true, deposit_k: r.deposit_k }, r.items.map((i) => ({ ...i, returned_qty: 0 })))
    expect(site.due).toBe(15500)
    // Шапка с заработком — без депозита, футболка по цене сайта — 5 000 × 2
    expect(site.deposit).toBe(10000)
    expect(site.sale_retail).toBe(17000)
    const prepay = orderMoney({ deferred: false, delivery_cost: 0, sale_own: true, deposit_k: 2 }, r.items.map((i) => ({ ...i, returned_qty: 0 })))
    expect(prepay.due).toBe(17000)
    expect(prepay.commission).toBe(1500)
  })
  it("смешанный заказ: джинсы обычной продажей (заработок), толстовка по распродаже (депозит)", () => {
    // Джинсы: на сайте 12 000, цена дропа 9 600 (−20%), продал за 12 000. Толстовка: была 10 000, по распродаже 4 000, продал за 4 000
    const items = [
      { variant_id: "jeans", title: "Джинсы", qty: 1, price: 9600, retail_price: 12000 },
      { variant_id: "hoodie", title: "Толстовка", qty: 1, price: 3200, retail_price: 10000 },
    ]
    const r = saleOwnItems(items, { jeans: 12000, hoodie: 4000 }, new Map([["jeans", 12000], ["hoodie", 4000]]), 2, { deposit: { jeans: false, hoodie: true } })
    expect(r.items.map((i) => [i.variant_id, i.price, i.retail_price, i.deposit])).toEqual([["jeans", 9600, 12000, false], ["hoodie", 4000, 4000, true]])
    const m = orderMoney({ deferred: true, delivery_cost: 0, sale_own: true, deposit_k: 2 }, r.items.map((i) => ({ ...i, returned_qty: 0 })))
    expect(m.due).toBe(13600) // партнёр должен: 9 600 + 4 000
    expect(m.commission).toBe(2400) // заработок только с джинсов
    expect(m.deposit).toBe(8000) // 4 000 × 2 — только толстовка
    expect(m.sale_retail).toBe(4000) // в план — только распродажа
  })
  it("обычный товар дешевле цены партнёра — ошибка; с сайта без комиссии — партнёр должен всю цену", () => {
    const it1 = [{ variant_id: "jeans", title: "Джинсы", qty: 1, price: 9600, retail_price: 12000 }]
    expect(() => saleOwnItems(it1, { jeans: 9000 }, new Map(), 2, { deposit: { jeans: false } })).toThrow("ниже вашей цены")
    const r = saleOwnItems(it1, { jeans: 9000 }, new Map(), 2, { deposit: { jeans: false }, noCommission: true })
    expect(r.items[0]).toMatchObject({ price: 9000, retail_price: 9000, deposit: false })
  })
  it("без цены продажи — ошибка", () => {
    expect(() => saleOwnItems([line("hat")], {}, sites, 2)).toThrow("укажите цену продажи")
  })
  it("месяц — по Москве", () => {
    expect(moscowMonthStart(new Date("2026-12-31T22:00:00Z")).toISOString()).toBe("2026-12-31T21:00:00.000Z")
    expect(moscowMonthStart(new Date("2026-12-15T10:00:00Z")).toISOString()).toBe("2026-11-30T21:00:00.000Z")
  })
})
