import { deliveryPatch } from "../change"

describe("deliveryPatch — смена доставки заказа сайта", () => {
  it("пункт выдачи СДЭК: адрес и данные как при оформлении на сайте", () => {
    const p = deliveryPatch({ code: "cdek-pvz", city: "Новосибирск", city_code: 270, pvz_code: "NSK12", pvz_address: "ул. Ленина, 1", postal_code: "630000" })
    expect(p.data).toEqual({ city_code: 270, city: "Новосибирск", pvz_code: "NSK12", pvz_address: "ул. Ленина, 1" })
    expect(p.address.address_1).toBe("ПВЗ СДЭК NSK12: ул. Ленина, 1")
    expect(p.address.city).toBe("Новосибирск")
  })

  it("курьер СДЭК: без пункта, адрес обязателен", () => {
    expect(deliveryPatch({ code: "cdek-door", city: "Омск", city_code: 1, address: "ул. Мира, 5, кв. 2" }).data).toEqual({ city_code: 1, city: "Омск", pvz_code: null, pvz_address: null })
    expect(() => deliveryPatch({ code: "cdek-door", city: "Омск", city_code: 1, address: "" })).toThrow("адрес")
  })

  it("без города или пункта — понятная ошибка", () => {
    expect(() => deliveryPatch({ code: "cdek-pvz", city: "Омск", city_code: null, pvz_code: "X" })).toThrow("город")
    expect(() => deliveryPatch({ code: "cdek-pvz", city: "Омск", city_code: 1 })).toThrow("пункт")
  })

  it("Почта: индекс из 6 цифр", () => {
    expect(deliveryPatch({ code: "pochta", postal_code: "644000", city: "Омск", address: "ул. Мира, 5" }).data).toEqual({ postal_code: "644000" })
    expect(() => deliveryPatch({ code: "pochta", postal_code: "64400", city: "Омск", address: "ул. Мира, 5" })).toThrow("индекс")
  })

  it("самовывоз — адрес магазина, без данных доставки", () => {
    const p = deliveryPatch({ code: "pickup" })
    expect(p.address.address_1.startsWith("Самовывоз:")).toBe(true)
    expect(p.data).toEqual({})
  })
})
