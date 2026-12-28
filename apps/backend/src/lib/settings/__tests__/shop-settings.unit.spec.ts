const listStores = jest.fn()
jest.mock("@medusajs/framework", () => ({ container: { resolve: () => ({ listStores }) } }))

import { getShopSettings, readShopSettings } from "../shop-settings"

describe("настройки оплаты", () => {
  it("база недоступна или магазин не найден — ошибка, а не ручная оплата по умолчанию", async () => {
    listStores.mockRejectedValueOnce(new Error("нет связи с базой"))
    await expect(readShopSettings()).rejects.toThrow("нет связи с базой")
    listStores.mockResolvedValueOnce([])
    await expect(readShopSettings()).rejects.toThrow("не найдены")
    // Прочим разделам по-прежнему хватает значений по умолчанию
    listStores.mockRejectedValueOnce(new Error("нет связи с базой"))
    await expect(getShopSettings()).resolves.toMatchObject({ payments: { cod_methods: [] } })
  })
  it("отключённая в админке ручная оплата остаётся отключённой", async () => {
    listStores.mockResolvedValueOnce([{ id: "s", metadata: { shop_settings: { payments: { manual: false } } } }])
    await expect(readShopSettings()).resolves.toMatchObject({ payments: { manual: false, split: true } })
  })
})
