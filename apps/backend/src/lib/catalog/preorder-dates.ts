import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { sendTelegram } from "../notify/telegram"
import { storeRow, withNotice } from "./new-flag"
import { currentPreorderDate } from "./preorder"
import { refreshPages, type StalePage } from "./refresh-pages"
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

const omskDay = (now: number) => new Date(now + 6 * 3_600_000).toISOString().slice(0, 10)

/** Отметки в метаданных магазина. Рассылка и обновление страниц — отдельно: сбой одного не мешает другому */
type Pending = StalePage & { id: string; tries: number }
type State = {
  /** О каком товаре и какой дате уже сообщили */
  preorder_overdue?: Record<string, string>
  /** Страницы, с которых прошедшая дата ещё не убрана */
  preorder_refresh?: Pending[]
  /** День по Омску, за который проверка уже прошла */
  preorder_checked?: string
}
/** Столько запусков подряд (раз в 10 минут) пробуем упорную страницу, дальше — раз в сутки */
const MAX_TRIES = 12

const readState = async (container: MedusaContainer) => ((await storeRow(container))?.metadata ?? {}) as State & Record<string, unknown>
async function writeState(container: MedusaContainer, patch: (meta: State & Record<string, unknown>) => State & Record<string, unknown>): Promise<void> {
  const s = await storeRow(container)
  const meta = (s.metadata ?? {}) as State & Record<string, unknown>
  await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...meta, ...patch(meta) } })
}

type Deps = { now?: number; load?: (c: MedusaContainer) => Promise<Item[]>; wait?: (ms: number) => Promise<unknown> }
let running = false

/**
 * Запускается раз в 10 минут. Первый запуск после полуночи по Омску ищет прошедшие даты и сообщает о новых
 * (один раз на товар и дату); следующие — только доделывают обновление страниц, если оно не удалось.
 */
export async function checkPreorderDates(container: MedusaContainer, deps: Deps = {}): Promise<{ told: number; pending: number }> {
  // Прошлый запуск ещё ждёт медленный сайт — второй не нужен
  if (running) return { told: 0, pending: 0 }
  running = true
  try {
    const now = deps.now ?? Date.now()
    const daily = (await readState(container)).preorder_checked !== omskDay(now)
    const told = daily ? await notify(container, now, deps.load ?? loadCatalogItems) : 0
    return { told, pending: await refresh(container, daily, deps.wait) }
  } finally {
    running = false
  }
}

async function notify(container: MedusaContainer, now: number, load: NonNullable<Deps["load"]>): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const items = await load(container)
  const list = overduePreorders(items, now)
  const before = (await readState(container)).preorder_overdue ?? {}
  const fresh = list.filter((o) => before[o.id] !== (o.date ?? NO_DATE))
  const line = (o: Overdue) => `${o.title} — ${o.sizes.join(", ")} (${o.date ? `было ${day(o.date)}` : NO_DATE})`
  const text = "Предзаказ без действующей даты поступления: на сайте дата скрыта, в Google эти размеры не передаются. Уточните дату в карточке или снимите отметку «Предзаказ»"

  // Отметку храним, пока в карточке та же дата: размер раскупили и он вернулся — второй раз не сообщаем
  const dates = new Map(items.map((i) => [i.id, i.preorder_date ?? NO_DATE]))
  const keep = Object.entries(before).filter(([id, date]) => dates.get(id) === date)
  // Плашка в админке, отметка о рассылке и очередь страниц — одной записью: оборвётся задача — ничего не потеряется и не задвоится
  await writeState(container, (meta) => ({
    ...(fresh.length ? { admin_notices: withNotice(meta, { text, items: fresh.slice(0, 100).map((o) => ({ id: o.id, title: line(o) })) }) } : {}),
    preorder_overdue: Object.fromEntries([...keep, ...list.map((o) => [o.id, o.date ?? NO_DATE])]),
    preorder_refresh: [
      ...(meta.preorder_refresh ?? []).filter((p) => !fresh.some((o) => o.id === p.id)),
      ...fresh.flatMap((o) => (o.date ? [{ id: o.id, handle: o.handle, date: o.date, tries: 0 }] : [])),
    ],
    preorder_checked: omskDay(now),
  }))
  if (fresh.length) {
    await sendTelegram(`⏳ ${text}\n${fresh.slice(0, 15).map((o) => `• ${line(o)}`).join("\n")}${fresh.length > 15 ? `\n… и ещё ${fresh.length - 15}` : ""}`, logger)
    logger.info(`Предзаказы: без действующей даты ${fresh.length}`)
  }
  return fresh.length
}

/** Убрать прошедшую дату со страниц из очереди. Не вышло — остаются в очереди до следующего запуска */
async function refresh(container: MedusaContainer, daily: boolean, wait: Deps["wait"]): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const queue = (await readState(container)).preorder_refresh ?? []
  const now = queue.filter((p) => daily || p.tries < MAX_TRIES)
  if (!now.length) return queue.length
  const failed = await refreshPages(now, { checkFirst: now.every((p) => p.tries > 0), wait })
  const done = new Set(now.filter((p) => !failed.some((f) => f.page.id === p.id)).map((p) => p.id))
  let left = 0
  await writeState(container, (meta) => {
    const next = (meta.preorder_refresh ?? []).filter((p) => !done.has(p.id)).map((p) => (now.some((n) => n.id === p.id) ? { ...p, tries: p.tries + 1 } : p))
    left = next.length
    return { preorder_refresh: next }
  })
  if (failed.length) logger.warn(`Предзаказы: прошедшая дата не убрана с ${failed.length} стр., повторим. ${failed.slice(0, 10).map((f) => `${f.page.handle}: ${f.reason}`).join("; ")}`)
  if (done.size) logger.info(`Предзаказы: прошедшая дата убрана со страниц: ${done.size}`)
  return left
}
