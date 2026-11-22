import { ExecArgs } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { revalidateCatalog } from "../lib/brands/admin"
import { BRAND_MODULE } from "../modules/brand"
import type BrandModuleService from "../modules/brand/service"
// Импортом, а не чтением файла: так тексты попадают в сборку сервера
import texts from "./data/seo-texts.json"

/**
 * Тексты для страниц брендов и категорий (блок под товарами, только на первой странице).
 * Записывает только в пустые поля — то, что уже написано в админке, не трогает.
 *   npx medusa exec ./src/scripts/seo-texts.ts            — записать
 *   DRY_RUN=1 npx medusa exec ./src/scripts/seo-texts.ts  — только показать, что запишется
 * Тексты — в src/scripts/data/seo-texts.json.
 */
type Data = { brands: Record<string, string>; categories: Record<string, string> }

export default async function seoTexts({ container }: ExecArgs) {
  const dry = process.env.DRY_RUN === "1"
  const data = texts as Data

  const brands = container.resolve<BrandModuleService>(BRAND_MODULE)
  const all = await brands.listBrands({}, { take: 10000 })
  for (const [handle, text] of Object.entries(data.brands)) {
    const b = all.find((x) => x.handle === handle)
    if (!b) { console.log(`Бренд ${handle}: нет на сайте — пропуск`); continue }
    if (b.seo_text?.trim()) { console.log(`Бренд ${b.name}: текст уже есть — не трогаю`); continue }
    if (!dry) await brands.updateBrands({ id: b.id, seo_text: text })
    console.log(`Бренд ${b.name}: ${dry ? "будет записан" : "записан"} текст (${text.length} знаков)`)
  }

  const products = container.resolve(Modules.PRODUCT)
  const cats = await products.listProductCategories({ handle: Object.keys(data.categories) }, { take: 1000 })
  for (const [handle, text] of Object.entries(data.categories)) {
    const c = cats.find((x) => x.handle === handle)
    if (!c) { console.log(`Категория ${handle}: нет на сайте — пропуск`); continue }
    const meta = (c.metadata ?? {}) as Record<string, unknown>
    if (typeof meta.seo_text === "string" && meta.seo_text.trim()) { console.log(`Категория ${c.name}: текст уже есть — не трогаю`); continue }
    if (!dry) await products.updateProductCategories(c.id, { metadata: { ...meta, seo_text: text } })
    console.log(`Категория ${c.name}: ${dry ? "будет записан" : "записан"} текст (${text.length} знаков)`)
  }
  // Сайт сразу берёт новые тексты, без ожидания кэша
  if (!dry) await revalidateCatalog().catch(() => console.log("Сайт обновит страницы сам в течение 5 минут"))
  console.log(dry ? "Проверка закончена, ничего не записано" : "Готово")
}
