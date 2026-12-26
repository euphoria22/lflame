import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { sendTelegram } from "../notify/telegram"
import { revalidateCatalog } from "../brands/admin"
import { withoutTexts } from "../product-texts/fields"

/**
 * Галочка «Новинка» действует 45 дней с момента, как её поставили (metadata.new_since),
 * потом снимается сама (задача jobs/new-expire.ts) — и в админку приходит оповещение (плашка над списком товаров).
 */
export const NEW_DAYS = 45
const DAY = 86_400_000

/** Поставили галочку — запоминаем дату; сняли — забываем */
export function applyNewFlag(meta: Record<string, unknown>, isNew: boolean): void {
  if (isNew && meta.is_new !== true) meta.new_since = new Date().toISOString()
  if (!isNew) meta.new_since = null
  meta.is_new = isNew
}

/** До какого дня товар — новинка (ГГГГ-ММ-ДД) */
export function newUntil(meta: Record<string, unknown>): string | null {
  if (meta.is_new !== true || typeof meta.new_since !== "string") return null
  return new Date(Date.parse(meta.new_since) + NEW_DAYS * DAY).toISOString().slice(0, 10)
}

export type AdminNotice = { id: string; at: string; text: string; items: { id: string; title: string }[] }

export async function storeRow(container: MedusaContainer) {
  const [s] = (await container.resolve(Modules.STORE).listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  return s
}

export async function listNotices(container: MedusaContainer): Promise<AdminNotice[]> {
  return ((await storeRow(container))?.metadata?.admin_notices ?? []) as AdminNotice[]
}

export async function dismissNotice(container: MedusaContainer, id: string): Promise<void> {
  const s = await storeRow(container)
  const list = ((s.metadata?.admin_notices ?? []) as AdminNotice[]).filter((n) => n.id !== id)
  await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...(s.metadata ?? {}), admin_notices: list } })
}

/** Список оповещений с новым сверху (не больше 20) — для тех, кто пишет его вместе с другими отметками */
export const withNotice = (meta: Record<string, unknown> | null | undefined, n: Omit<AdminNotice, "id" | "at">): AdminNotice[] =>
  [{ id: `n${Date.now()}`, at: new Date().toISOString(), ...n }, ...((meta?.admin_notices ?? []) as AdminNotice[])].slice(0, 20)

async function addNotice(container: MedusaContainer, n: Omit<AdminNotice, "id" | "at">): Promise<void> {
  const s = await storeRow(container)
  await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...(s.metadata ?? {}), admin_notices: withNotice(s.metadata, n) } })
}

/** Снять «Новинку», которой больше 45 дней. Новинкам без даты (поставлены до этого правила) — отсчёт с сегодня */
export async function expireNew(container: MedusaContainer): Promise<number> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const rows: { id: string; title: string; metadata: Record<string, unknown> | null }[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({ entity: "product", fields: ["id", "title", "metadata"], pagination: { take: 500, skip } })
    rows.push(...(data as typeof rows))
    if (data.length < 500) break
  }
  const now = Date.now()
  const updates: { id: string; metadata: Record<string, unknown> }[] = []
  const expired: { id: string; title: string }[] = []
  for (const p of rows) {
    const m = p.metadata ?? {}
    if (m.is_new !== true) continue
    if (typeof m.new_since !== "string") { updates.push({ id: p.id, metadata: { ...withoutTexts(m), new_since: new Date(now).toISOString() } }); continue }
    if (now - Date.parse(m.new_since) >= NEW_DAYS * DAY) {
      updates.push({ id: p.id, metadata: { ...withoutTexts(m), is_new: false, new_since: null } })
      expired.push({ id: p.id, title: p.title })
    }
  }
  for (let i = 0; i < updates.length; i += 100) await updateProductsWorkflow(container).run({ input: { products: updates.slice(i, i + 100) } })
  if (expired.length) {
    const text = `«Новинка» снята у ${expired.length} ${expired.length === 1 ? "товара" : "товаров"}: прошло ${NEW_DAYS} дней с отметки`
    await addNotice(container, { text, items: expired.slice(0, 100) })
    await sendTelegram(`🏷 ${text}\n${expired.slice(0, 15).map((e) => `• ${e.title}`).join("\n")}${expired.length > 15 ? `\n… и ещё ${expired.length - 15}` : ""}`, logger)
    await revalidateCatalog().catch(() => null)
    logger.info(`Новинки: снято ${expired.length}`)
  }
  return expired.length
}
