import { sectionOf } from "../../access/sections"
import { sentTexts } from "../actor"
import { needsApproval } from "../batch"
import { changedKeys, cleanDescription, textsOf } from "../fields"
import { needsText, QueueRow, Review } from "../review"
import { textRights } from "../rights"

const role = (products: "none" | "view" | "edit") => ({ id: "r", name: "Роль", sections: { products } })

describe("права на тексты (ТЗ, п. 9.12)", () => {
  it("партия — только владелец; товар — владелец или явное право «менять»", () => {
    expect(textRights("own", "user", ["own"], null)).toEqual({ batch: true, edit: true })
    expect(textRights("u", "user", ["own"], role("edit"))).toEqual({ batch: false, edit: true })
    expect(textRights("u", "user", ["own"], role("view"))).toEqual({ batch: false, edit: false })
    expect(textRights("u", "user", ["own"], role("none"))).toEqual({ batch: false, edit: false })
  })
  it("нет роли, владелец не назначен, ключ API, гость — прав нет", () => {
    const no = { batch: false, edit: false }
    expect(textRights("u", "user", ["own"], null)).toEqual(no)
    expect(textRights("u", "user", [], null)).toEqual(no)
    expect(textRights("own", "api-key", ["own"], null)).toEqual(no)
    expect(textRights(undefined, undefined, ["own"], role("edit"))).toEqual(no)
    expect(textRights("u", "user", ["own"], { id: "r", name: "Роль", sections: {} })).toEqual(no)
  })
  it("адреса относятся к разделу «Товары»", () => expect(sectionOf("/admin/product-texts/batches/x/publish")?.id).toBe("products"))
})

describe("поля текста", () => {
  it("нет ключа, null и пустая строка — разные исходные значения", () => {
    const none = textsOf({ description: null, metadata: null }), nul = textsOf({ description: null, metadata: { seo_title: null } }), empty = textsOf({ description: "", metadata: { seo_title: "" } })
    expect(changedKeys(none, nul)).toEqual(["seo_title"])
    expect(changedKeys(nul, empty)).toEqual(["description", "seo_title"])
    expect(changedKeys(none, textsOf({ description: null, metadata: { pinned: true, preorder_date: "2027-01-01" } }))).toEqual([])
  })
  it("пустое и слишком длинное описание не принимается", () => {
    expect(() => cleanDescription(" \n ")).toThrow("пустое")
    expect(() => cleanDescription("я".repeat(5001))).toThrow("5000")
    expect(cleanDescription(" а\r\nб ")).toBe("а\nб")
  })
})

it("строка, изменённая после согласования, снова ждёт владельца", () => {
  expect(needsApproval({ status: "pending", next: "б", approved_next: "а" })).toBe(true)
  expect(needsApproval({ status: "pending", next: "а", approved_next: "а" })).toBe(false)
  expect(needsApproval({ status: "applied", next: "а", approved_next: null })).toBe(false)
})

describe("«Нужно описание»", () => {
  const r = (id: string, description: string | null, x: Partial<QueueRow> = {}): QueueRow => ({ id, handle: id, title: `Товар ${id}`, brand: "Бренд", category: "Шапки", color: "Чёрный", specs: "Состав: 100% шерсть", description, thumbnail: null, created_at: "", ...x })
  const seen = (row: QueueRow): Map<string, Review> => new Map([[row.id, { description: row.description!, facts: row }]])
  const reasons = (rows: QueueRow[], m = new Map<string, Review>()) => needsText(rows, m).map((x) => `${x.id}: ${x.reasons.join("; ")}`)
  const long = "Шапка из шерсти связана в рубчик, на отвороте нашивка с логотипом бренда, внутри мягкая подкладка."

  it("пусто, служебный текст, повтор, коротко", () => {
    expect(reasons([r("a", null), r("b", "  "), r("c", "Оригинальный товар бренда Diesel."), r("d", "Короткий текст."), r("e", long), r("f", long), r("g", `${long} Чёрная.`)])).toEqual([
      "a: Описания нет", "b: Описания нет", "c: Служебный текст", "d: Короткий текст: 15 знаков", "e: Один текст у 2 товаров", "f: Один текст у 2 товаров"])
  })
  it("проверенный короткий текст не возвращается; цена и фото не считаются", () => {
    const x = r("a", "Короткий текст.")
    expect(reasons([x], seen(x))).toEqual([])
    expect(reasons([{ ...x, thumbnail: "новое.jpg", created_at: "2027" }], seen(x))).toEqual([])
  })
  it("изменились исходные данные или сам текст — снова в списке", () => {
    const x = r("a", "Короткий текст.")
    expect(reasons([{ ...x, specs: "Состав: 90% шерсть", color: "Серый" }], seen(x))).toEqual(["a: Изменились исходные данные: цвет, характеристики"])
    expect(reasons([{ ...x, description: "Другой текст." }], seen(x))).toEqual(["a: Короткий текст: 13 знаков"])
  })
})

it("имя сотрудника: что именно отправила карточка и массовая правка", () => {
  expect(sentTexts("/admin/products/prod_1", { description: " а  б ", metadata: { seo_title: "Т", pinned: true } })).toEqual({ source: "card", items: [{ id: "prod_1", texts: { description: "а б", seo_title: "Т" } }] })
  expect(sentTexts("/admin/product-flags/prod_1", { specs: "Состав: лён" })).toEqual({ source: "card", items: [{ id: "prod_1", texts: { old_site_specs: "Состав: лён" } }] })
  expect(sentTexts("/admin/bulk", { changes: [{ id: "prod_2", description: "" }] })).toEqual({ source: "bulk", items: [{ id: "prod_2", texts: { description: "" } }] })
  expect(sentTexts("/admin/products/prod_1/variants", { title: "S" }).items).toEqual([])
})
