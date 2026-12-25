import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { revalidateCatalog } from "../brands/admin"
import { sendTelegram } from "../notify/telegram"
import { addNotice, storeRow } from "./new-flag"
import { currentPreorderDate } from "./preorder"
import { loadCatalogItems } from "./store-catalog"

/**
 * Предзаказ, у которого дата поступления прошла или не указана (ТЗ, п. 2.3). Заказать его по-прежнему можно,
 * но дата с сайта пропадает, а в Google такие размеры не передаются. Дату и отметку не меняем — просим уточнить.
 */
type Item = { id: string; handle: string; title: string; in_stock: boolean; preorder: boolean; preorder_sizes: string[]; preorder_date: string | null; sizes: { size: string; in_stock: boolean }[] }
export type Overdue = { id: string; handle: string; title: string; sizes: string[]; date: string | null }

export function overduePreorders(items: Item[], now = Date.now()): Overdue[] {
  return items.flatMap((i) => {
    if (!i.in_stock || (!i.preorder && !i.preorder_sizes.length) || currentPreorderDate(i.preorder_date, now)) return []
    const sizes = i.sizes.filter((s) => s.in_stock && (i.preorder || i.preorder_sizes.includes(s.size))).map((s) => s.size)
    return sizes.length ? [{ id: i.id, handle: i.handle, title: i.title, sizes, date: i.preorder_date }] : []
  })
}

const NO_DATE = "нет даты"
const day = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join(".") : NO_DATE)

/** После сброса кэша первый запрос ещё получает прежнюю страницу — делаем его сами, чтобы старую дату не увидел покупатель */
async function openPages(handles: string[]): Promise<void> {
  const url = process.env.STOREFRONT_URL?.replace(/\/+$/, "")
  if (!url) return
  for (const h of handles.slice(0, 200)) await fetch(`${url}/product/${encodeURIComponent(h)}`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.text()).catch(() => null)
}

/** Раз в сутки после полуночи по Омску. Об одном товаре с одной и той же датой сообщаем один раз */
export async function checkPreorderDates(container: MedusaContainer, now = Date.now()): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const list = overduePreorders(await loadCatalogItems(container), now)
  const told = ((await storeRow(container))?.metadata?.preorder_overdue ?? {}) as Record<string, string>
  const fresh = list.filter((o) => told[o.id] !== (o.date ?? NO_DATE))
  if (fresh.length) {
    const line = (o: Overdue) => `${o.title} — ${o.sizes.join(", ")} (${o.date ? `было ${day(o.date)}` : NO_DATE})`
    const text = "Предзаказ без действующей даты поступления: на сайте дата скрыта, в Google эти размеры не передаются. Уточните дату в карточке или снимите отметку «Предзаказ»"
    await addNotice(container, { text, items: fresh.slice(0, 100).map((o) => ({ id: o.id, title: line(o) })) })
    await sendTelegram(`⏳ ${text}\n${fresh.slice(0, 15).map((o) => `• ${line(o)}`).join("\n")}${fresh.length > 15 ? `\n… и ещё ${fresh.length - 15}` : ""}`, logger)
    // Дата должна пропасть с сайта и из выгрузок сразу, а не при следующем фоновом обновлении
    await revalidateCatalog().catch(() => null)
    await openPages(fresh.map((o) => o.handle))
    logger.info(`Предзаказы: без действующей даты ${fresh.length}`)
  }
  const state = Object.fromEntries(list.map((o) => [o.id, o.date ?? NO_DATE]))
  if (JSON.stringify(state) !== JSON.stringify(told)) {
    const s = await storeRow(container)
    await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...(s.metadata ?? {}), preorder_overdue: state } })
  }
  return fresh.length
}
