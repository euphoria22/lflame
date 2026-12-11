import { cleanBody, describe as describeAction, entityOf } from "../describe"
import { allowed, PRESETS, sectionOf } from "../sections"

const seller = PRESETS.find((r) => r.id === "seller")!

describe("права", () => {
  it("раздел по самому длинному адресу", () => {
    expect(sectionOf("/admin/orders/order_1/fulfillments")?.id).toBe("orders")
    expect(sectionOf("/admin/wholesale/orders/1")?.id).toBe("wholesale")
    expect(sectionOf("/admin/product-flags/prod_1")?.id).toBe("products")
  })
  it("продавец: заказы меняет, товары только смотрит, опт закрыт", () => {
    expect(allowed(seller, "POST", "/admin/orders/order_1/fulfillments").ok).toBe(true)
    expect(allowed(seller, "GET", "/admin/products").ok).toBe(true)
    expect(allowed(seller, "POST", "/admin/products/prod_1").ok).toBe(false)
    expect(allowed(seller, "GET", "/admin/wholesale/orders").ok).toBe(false)
  })
  it("справочники смотреть можно всем, менять — только с настройками", () => {
    expect(allowed(seller, "GET", "/admin/regions").ok).toBe(true)
    expect(allowed(seller, "POST", "/admin/regions/reg_1").ok).toBe(false)
    expect(allowed(seller, "POST", "/admin/home/tasks/stask1").ok).toBe(true)
    expect(allowed(seller, "GET", "/admin/users/me").ok).toBe(true)
    expect(allowed(seller, "POST", "/admin/invites").ok).toBe(false)
  })
})

describe("журнал", () => {
  it("описание действия", () => {
    expect(describeAction("POST", "/admin/orders/order_01ABC/fulfillments")).toBe("Заказ: создано отправление")
    expect(describeAction("DELETE", "/admin/products/prod_1/variants/variant_1")).toBe("Товар: удалён размер")
    expect(describeAction("POST", "/admin/products/prod_1/variants/variant_1")).toBe("Товар: изменён размер (цена, артикул…)")
    expect(describeAction("POST", "/admin/unknown/x")).toBe("Прочее: изменение")
  })
  it("ссылка на сущность", () => {
    expect(entityOf("/admin/orders/order_01ABC/cancel")).toBe("order_01ABC")
    expect(entityOf("/admin/products/prod_01XY")).toBe("prod_01XY")
  })
  it("пароли и ключи не пишутся", () => {
    expect(cleanBody({ email: "a@b.c", password: "123", nested: { api_key: "x", title: "y" } })).toEqual({ email: "a@b.c", password: "•••", nested: { api_key: "•••", title: "y" } })
  })
})
