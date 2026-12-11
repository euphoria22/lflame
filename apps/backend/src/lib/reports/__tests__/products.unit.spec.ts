import { abc, byProduct, deadStock, joinLines, sellThrough, sizeGrid, SiteVariant } from "../products"

const href = (id: string) => ({ href: `https://api.moysklad.ru/api/remap/1.2/entity/variant/${id}` })
const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`

const site = new Map<string, SiteVariant>([
  [ID(1), { product_id: "prod_a", title: "Худи A", handle: "a", thumbnail: null, brand: "Stone Island", category: "Худи", size: "M" }],
  [ID(2), { product_id: "prod_a", title: "Худи A", handle: "a", thumbnail: null, brand: "Stone Island", category: "Худи", size: "L" }],
  [ID(3), { product_id: "prod_b", title: "Куртка B", handle: "b", thumbnail: null, brand: "C.P. Company", category: "Куртки", size: "M" }],
])

const stock = [
  { meta: href(ID(1)), stock: 1, price: 500000, salePrice: 1500000, stockDays: 20 },
  { meta: href(ID(2)), stock: 3, price: 500000, salePrice: 1500000, stockDays: 20 },
  { meta: href(ID(3)), stock: 2, price: 1000000, salePrice: 3000000, stockDays: 200 },
  { meta: href(ID(4)), name: "Носки X (OS)", stock: 5, price: 10000, salePrice: 50000, stockDays: 400, folder: { pathName: "Аксессуары/Носки" } },
]
const profit = [
  { assortment: { meta: href(ID(1)) }, sellQuantity: 4, sellSum: 6000000, sellCostSum: 2000000 },
  { assortment: { meta: href(ID(2)) }, sellQuantity: 1, sellSum: 1500000, sellCostSum: 500000, returnQuantity: 1, returnSum: 1500000, returnCostSum: 500000 },
]

describe("отчёты по товару", () => {
  const lines = joinLines(stock, profit, site)
  const products = byProduct(lines)

  it("сводит остатки и продажи по товарам", () => {
    const a = products.find((p) => p.id === "prod_a")!
    expect(a.sold).toBe(4)
    expect(a.stock).toBe(4)
    expect(a.revenue).toBe(60000)
    expect(a.profit).toBe(40000)
    expect(a.sell_through).toBe(50)
    expect(a.sizes.map((s) => s.size)).toEqual(["M", "L"])
    const x = products.find((p) => p.title === "Носки X")!
    expect(x.on_site).toBe(false)
    expect(x.category).toBe("Носки")
  })

  it("мёртвый остаток: не продавалось и лежит дольше периода", () => {
    expect(deadStock(products, 90).map((p) => p.id)).toEqual(["prod_b", "ms:Носки X"])
  })

  it("ABC по выручке", () => {
    const b = abc(products, "brand")
    expect(b[0]).toMatchObject({ name: "Stone Island", abc: "A", share: 100 })
    expect(b.find((g) => g.name === "C.P. Company")!.abc).toBe("C")
  })

  it("размерная сетка: доли продаж и склада", () => {
    const h = sizeGrid(lines).find((c) => c.category === "Худи")!
    expect(h.sizes).toEqual([
      { size: "M", sold: 4, stock: 1, sold_share: 100, stock_share: 25, sell_through: 80 },
      { size: "L", sold: 0, stock: 3, sold_share: 0, stock_share: 75, sell_through: 0 },
    ])
  })

  it("продаваемость", () => {
    expect(sellThrough(0, 0)).toBe(0)
    expect(sellThrough(3, 1)).toBe(75)
  })
})
