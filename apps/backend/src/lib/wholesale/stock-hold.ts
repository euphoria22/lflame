import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, getVariantAvailability, Modules } from "@medusajs/framework/utils"

/**
 * Остаток для партнёров без перепродажи (ТЗ, п. 3.3).
 *
 * Остаток на сайте — свободный остаток МойСклад на момент последней сверки (раз в 10 минут).
 * Заказ партнёра ставит резерв в МС сразу (автоприём) или после одобрения, но сайт узнаёт об этом
 * только при следующей сверке. Чтобы в этот промежуток тот же товар не продали второй раз,
 * из остатка вычитаются заказы партнёров, которых МС ещё «не показал» сайту:
 *  - ещё не в МС (новые, не одобренные, или выгрузка не удалась);
 *  - выгружены (или изменены) в МС после начала последней удачной сверки остатков.
 * Отправленные и отменённые не держат ничего.
 */

/** Начало последней удачной сверки остатков: всё, что зарезервировано в МС раньше, уже в остатке сайта */
async function lastStockSnapshot(container: MedusaContainer): Promise<Date | null> {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const row = (await pg.raw(`select max(started_at) as at from moysklad_sync_run where status in ('success', 'partial') and deleted_at is null`)).rows[0]
  return row?.at ? new Date(row.at) : null
}

/** Сколько штук по размерам держат заказы партнёров, ещё не учтённые в остатке сайта */
export async function heldStock(container: MedusaContainer, variantIds?: string[]): Promise<Map<string, number>> {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const snap = await lastStockSnapshot(container)
  const params: (Date | string[])[] = [snap ?? new Date(0)]
  let only = ""
  if (variantIds) {
    if (!variantIds.length) return new Map()
    params.push(variantIds)
    only = "and i.variant_id = any(?)"
  }
  const rows = (await pg.raw(
    `select i.variant_id, sum(greatest(i.qty - coalesce(i.returned_qty, 0), 0))::int as q
       from wholesale_order_item i join wholesale_order o on o.id = i.order_id
      where o.deleted_at is null and i.deleted_at is null and i.variant_id is not null
        and o.status in ('new', 'approved', 'confirmed', 'paid') and coalesce(o.imported, false) = false
        and (o.ms_order_id is null or o.ms_reserved_at > ?)
        ${only}
      group by i.variant_id`,
    params,
  )).rows as { variant_id: string; q: number }[]
  return new Map(rows.filter((r) => r.q > 0).map((r) => [r.variant_id, r.q]))
}

/** Свободный остаток прямо сейчас (без кэша каталога), за вычетом заказов партнёров, ещё не учтённых сайтом */
export async function freeStockNow(container: MedusaContainer, variantIds: string[]): Promise<Map<string, number>> {
  if (!variantIds.length) return new Map()
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: store } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  const channel = store[0]?.default_sales_channel_id as string
  const [avail, held] = await Promise.all([
    getVariantAvailability(query, { variant_ids: variantIds, sales_channel_id: channel }),
    heldStock(container, variantIds),
  ])
  return new Map(variantIds.map((id) => [id, Math.max(0, (avail[id]?.availability ?? 0) - (held.get(id) ?? 0))]))
}

/**
 * Проверка остатка и создание заказа — по очереди: два заказа одновременно не увидят одну и ту же «последнюю» штуку.
 * Блокировка общая для всех процессов сервера (модуль блокировок Medusa); ждём до 30 секунд.
 */
export async function withStockLock<T>(container: MedusaContainer, fn: () => Promise<T>): Promise<T> {
  const locking = container.resolve(Modules.LOCKING)
  return locking.execute("wholesale-stock", fn, { timeout: 30 })
}
