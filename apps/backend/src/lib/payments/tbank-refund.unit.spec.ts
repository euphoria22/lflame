import { buildRefundReceipt, refundLines } from "./tbank-client"

const order = [
  { name: "Куртка, M", price: 3000, quantity: 1 },
  { name: "Футболка, L", price: 416, quantity: 2 },
  { name: "Доставка", price: 605, quantity: 1, kind: "service" as const },
]

describe("Т-Касса: чек частичного возврата", () => {
  it("оформленный возврат товара", () => {
    expect(refundLines(832, order, [[{ name: "Футболка, L", price: 416, quantity: 2 }]])).toEqual([{ name: "Футболка, L", price: 416, quantity: 2 }])
  })
  it("возврат товара вместе с доставкой", () => {
    const r = refundLines(1437, order, [[{ name: "Футболка, L", price: 416, quantity: 2 }]])
    expect(r?.map((l) => l.name)).toEqual(["Футболка, L", "Доставка"])
  })
  it("без оформленного возврата — подбор товаров заказа", () => {
    expect(refundLines(3832, order, [])).toEqual([
      { name: "Куртка, M", price: 3000, quantity: 1 },
      { name: "Футболка, L", price: 416, quantity: 2 },
    ])
    expect(refundLines(605, order, [])).toEqual([{ name: "Доставка", price: 605, quantity: 1, kind: "service" }])
  })
  it("сумма ни с чем не совпадает — null", () => {
    expect(refundLines(1000, order, [])).toBeNull()
  })
  it("чек: копейки и признаки", () => {
    const r = buildRefundReceipt([{ name: "Футболка, L", price: 416, quantity: 2 }], { email: "a@b.ru" }, "usn_income")
    expect(r.Items[0]).toMatchObject({ Price: 41600, Quantity: 2, Amount: 83200, Tax: "none", PaymentObject: "commodity" })
    expect(r.Taxation).toBe("usn_income")
  })
})
