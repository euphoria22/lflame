import { cleanChange } from "../../catalog/bulk-edit"
import { withoutTexts } from "../fields"
import { changedFacts, describeFacts, Facts, readFacts } from "../review"
import { decide, dropUntouched, sentByCard } from "../stale"

const facts: Facts = { title: "Шапка", brand: "Stone Island", category: "Шапки", color: "Чёрный", specs: "Состав: 100% шерсть" }

describe("исходные данные, по которым согласовали текст", () => {
  it("расхождение названо по полям; пробелы и цена не считаются", () => {
    expect(changedFacts(facts, { ...facts, specs: "Состав:  100% шерсть " })).toEqual([])
    expect(changedFacts(facts, { ...facts, specs: "Состав: 100% хлопок", color: "Зелёный" })).toEqual(["color", "specs"])
    expect(describeFacts(facts, { ...facts, specs: "Состав: 100% хлопок", color: "Зелёный" })).toBe("цвет: «Чёрный» → «Зелёный»; характеристики")
    expect(describeFacts(facts, { ...facts, color: "" })).toBe("цвет: «Чёрный» → пусто")
  })
  it("неполные данные не принимаются", () => {
    expect(readFacts(facts)).toEqual(facts)
    for (const x of [undefined, null, {}, { ...facts, specs: undefined }, "строка"]) expect(readFacts(x)).toBeNull()
  })
})

describe("устаревшая вкладка", () => {
  it("текст не правили — остаётся то, что на сайте", () => expect(decide({ sent: "старый", base: "старый", current: "новый" })).toBe("keep"))
  it("правили по свежему — записывается", () => expect(decide({ sent: "мой", base: "старый", current: "старый" })).toBe("write"))
  it("правили по старому — конфликт", () => expect(decide({ sent: "мой", base: "старый", current: "новый" })).toBe("conflict"))
  it("на сайте уже такой текст — менять нечего; null, пустая строка и переносы строк не различаются", () => {
    expect(decide({ sent: "новый", base: "старый", current: "новый" })).toBe("same")
    expect(decide({ sent: null, base: "", current: "" })).toBe("same")
    expect(decide({ sent: "а\nб", base: "x", current: "а\r\nб" })).toBe("same")
  })
  it("очистили описание: по свежему — записывается, по старому — конфликт", () => {
    expect(decide({ sent: null, base: "текст", current: "текст" })).toBe("write")
    expect(decide({ sent: null, base: "текст", current: "новый" })).toBe("conflict")
  })
  it("base не прислан: прежний текст не пишется, новый — конфликт", () => {
    expect(decide({ sent: "старый", current: "новый", older: [null, "старый", "новый"] })).toBe("keep")
    expect(decide({ sent: "мой", current: "новый", older: ["старый", "новый"] })).toBe("conflict")
    expect(decide({ sent: "", current: "новый", older: [null, ""] })).toBe("conflict")
  })
})

describe("что отправила карточка", () => {
  it("форма: описание сверяется с открытым, поле убирается из запроса и его проверенной копии", () => {
    const body = { title: "Т", description: "а", additional_data: { opened_with: { description: null, title: "Т" } } }, copy = { title: "Т", description: "а" }
    const [s, ...rest] = sentByCard("/admin/products/prod_1", body, copy)
    expect([s.id, s.key, s.text, s.base, rest.length]).toEqual(["prod_1", "description", "а", "", 0])
    s.drop()
    expect("description" in body || "description" in copy).toBe(false)
  })
  it("нетронутые поля формы не отправляются, изменённые остаются", () => {
    const body: Record<string, unknown> = { title: "Т", status: "draft", subtitle: null, discountable: true, additional_data: { opened_with: { title: "Т", status: "published", subtitle: "", discountable: true } } }
    dropUntouched(body)
    expect(Object.keys(body)).toEqual(["status", "additional_data"])
    const plain = { title: "Т" }; dropUntouched(plain); expect(plain).toEqual({ title: "Т" })
  })
  it("метаданные, характеристики и пакетная правка; размеры и флажки не затрагиваются", () => {
    expect(sentByCard("/admin/products/prod_1", { metadata: { seo_title: "а", pinned: true } }).map((s) => [s.key, s.base])).toEqual([["seo_title", undefined]])
    expect(sentByCard("/admin/product-flags/prod_1", { specs: "б", specs_base: "а" }).map((s) => [s.key, s.text, s.base])).toEqual([["old_site_specs", "б", "а"]])
    expect(sentByCard("/admin/products/batch", { update: [{ id: "prod_1", description: "а" }, { id: "prod_2", title: "б" }] }).map((s) => s.id)).toEqual(["prod_1"])
    expect(sentByCard("/admin/product-flags/prod_1", { pinned: true })).toEqual([])
    expect(sentByCard("/admin/products/prod_1/variants", { description: "а" })).toEqual([])
  })
})

it("служебная запись metadata не несёт тексты: прочитанное раньше не ляжет поверх правки", () => {
  expect(withoutTexts({ pinned: true, old_site_specs: "а", seo_title: "б", seo_description: null, color: "black" })).toEqual({ pinned: true, color: "black" })
  expect(withoutTexts(null)).toEqual({})
})

it("массовая правка: base принимается только у своих полей", () => {
  expect(cleanChange({ id: "prod_1", description: " а ", base: { description: "б", title: "в", specs: 5 } })).toEqual({ id: "prod_1", description: "а", base: { description: "б" } })
})
