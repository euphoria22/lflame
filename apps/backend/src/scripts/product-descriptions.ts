import { ExecArgs } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { revalidateCatalog } from "../lib/brands/admin"
// Импортом, а не чтением файла: так тексты попадают в сборку сервера
import data from "./data/product-descriptions.json"

/**
 * Новые описания товаров: шаблонные тексты переписаны коротко и по делу, плюс исправление опечаток.
 *   DRY_RUN=1 npx medusa exec ./src/scripts/product-descriptions.ts  — только показать, что поменяется
 *   npx medusa exec ./src/scripts/product-descriptions.ts            — записать
 *
 * Описание меняется, только если оно всё ещё совпадает со старым текстом (тем, что был на сайте при подготовке).
 * Если описание успели поправить руками — товар пропускается. Опечатки исправляются точечной заменой.
 */
type Data = { rewrite: Record<string, { old: string; new: string }>; fix: [string, string][]; fixHandles: string[] }

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim()

export default async function productDescriptions({ container }: ExecArgs) {
  const dry = process.env.DRY_RUN === "1"
  const { rewrite, fix, fixHandles } = data as unknown as Data
  const svc = container.resolve(Modules.PRODUCT)
  const handles = [...new Set([...Object.keys(rewrite), ...fixHandles])]
  const products = await svc.listProducts({ handle: handles }, { select: ["id", "handle", "title", "description"], take: 5000 })
  const byHandle = new Map(products.map((p) => [p.handle, p]))

  let changed = 0, skipped = 0, missing = 0
  const changedHandles: string[] = []
  for (const handle of handles) {
    const p = byHandle.get(handle)
    if (!p) { missing++; continue }
    const cur = p.description ?? ""
    let next: string | null = null
    const r = rewrite[handle]
    if (r) {
      // Старый текст на сайте = описание (+ иногда строки из характеристик). Описание должно быть его основной частью
      const c = norm(cur), o = norm(r.old)
      if (c && o.includes(c) && c.length >= o.length * 0.6) next = r.new
    } else {
      let t = cur
      for (const [a, b] of fix) t = t.split(a).join(b)
      if (t !== cur) next = t
    }
    if (next === null) { skipped++; console.log(`Пропуск (описание уже другое): ${p.title}`); continue }
    if (!dry) await svc.updateProducts(p.id, { description: next })
    changed++
    changedHandles.push(handle)
  }
  console.log(`${dry ? "Будет изменено" : "Изменено"}: ${changed}, пропущено: ${skipped}, нет на сайте: ${missing}`)
  if (!dry && changed) {
    await revalidateCatalog(["catalog", ...changedHandles.map((h) => `product:${h}`)]).catch(() => console.log("Сайт обновит страницы сам в течение 5 минут"))
  }
}
