import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SALARY_MODULE } from "../../modules/salary"
import SalaryModuleService from "../../modules/salary/service"

/**
 * История предзаказов для «Финансов» (ТЗ, п. 9.1): отметка «Предзаказ» у товара на сайте со временем снимается,
 * а в статистике прошлых месяцев товар должен остаться предзаказом.
 * - products: id товара МС → месяцы, когда у него стояла отметка (отмечается каждый час и при загрузке);
 * - orders: id заказов МС, которые хоть раз были предзаказом (по статусу или товару) — навсегда;
 * - since: с какого месяца ведётся история; для более ранних месяцев — только текущие отметки (приблизительно).
 */
export type PreorderHistory = { since: string; products: Record<string, string[]>; orders: string[] }

const KEY = "preorder:history"
const svc = (c: MedusaContainer): SalaryModuleService => c.resolve(SALARY_MODULE)

export async function loadPreorderHistory(c: MedusaContainer): Promise<PreorderHistory | null> {
  return svc(c).getDoc<PreorderHistory>(KEY)
}

/** Товары с отметкой «Предзаказ» на сайте сейчас (id товара МС) */
export async function currentPreorderProducts(c: MedusaContainer): Promise<Set<string>> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["external_id", "metadata"], pagination: { take: 50000 } })
  return new Set((data as { external_id?: string | null; metadata?: Record<string, unknown> | null }[])
    .filter((p) => p.external_id && p.metadata?.preorder).map((p) => p.external_id!))
}

/** Запомнить текущие отметки за месяц month и заказы-предзаказы */
export async function notePreorders(c: MedusaContainer, month: string, now: Set<string>, orderIds: string[] = []) {
  const h = (await loadPreorderHistory(c)) ?? { since: month, products: {}, orders: [] }
  let changed = false
  for (const id of now) {
    const months = (h.products[id] ??= [])
    if (!months.includes(month)) { months.push(month); changed = true }
  }
  if (orderIds.length) {
    const set = new Set(h.orders)
    for (const id of orderIds) if (!set.has(id)) { set.add(id); changed = true }
    h.orders = [...set]
  }
  if (changed || !(await loadPreorderHistory(c))) await svc(c).putDoc(KEY, h)
}

/**
 * Товары-предзаказы для месяца: из истории (стояла отметка в этом месяце);
 * текущий месяц и месяцы до начала истории — плюс текущие отметки.
 */
export async function preorderProductsFor(c: MedusaContainer, month: string, current: string): Promise<{ ids: Set<string>; approx: boolean }> {
  const now = await currentPreorderProducts(c)
  if (month === current) await notePreorders(c, month, now)
  const h = await loadPreorderHistory(c)
  const ids = new Set<string>()
  for (const [id, months] of Object.entries(h?.products ?? {})) if (months.includes(month)) ids.add(id)
  const approx = !h || month < h.since
  if (approx || month === current) for (const id of now) ids.add(id)
  return { ids, approx }
}
