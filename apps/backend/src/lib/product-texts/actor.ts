import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { nameOf } from "../access/guard"
import { TEXT_KEYS, TextKey } from "./fields"
import { db } from "./write"

/**
 * Кто поправил текст в карточке или массовой правке (ТЗ, п. 9.12). Саму версию триггер уже записал вместе с правкой;
 * имя дописываем после ответа: по товару, времени запроса и самому тексту. Не нашли точного совпадения — имя остаётся пустым, не гадаем.
 */
type Sent = { id: string; texts: Partial<Record<TextKey, string>> }
const norm = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})

export function sentTexts(path: string, body: unknown): { source: "card" | "bulk"; items: Sent[] } {
  const b = obj(body)
  const pick = (r: Record<string, unknown>): Sent["texts"] => {
    const m = obj(r.metadata), t: Sent["texts"] = {}
    for (const k of TEXT_KEYS) { const v = k === "description" ? r.description : m[k] ?? r[k]; if (v !== undefined) t[k] = norm(v) }
    if (r.specs !== undefined) t.old_site_specs = norm(r.specs)
    return t
  }
  const list = (v: unknown) => (Array.isArray(v) ? v : []).map(obj).filter((r) => typeof r.id === "string").map((r) => ({ id: r.id as string, texts: pick(r) }))
  if (/^\/admin\/bulk\/?$/.test(path)) return { source: "bulk", items: list(b.changes) }
  if (/^\/admin\/products\/batch\/?$/.test(path)) return { source: "bulk", items: list(b.update) }
  const m = path.match(/^\/admin\/(?:products|product-flags)\/(prod_[^/]+)\/?$/)
  return { source: "card", items: m ? [{ id: m[1], texts: pick(b) }] : [] }
}

export async function textActor(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const auth = (req as MedusaRequest & { auth_context?: { actor_id?: string; actor_type?: string } }).auth_context
  const uid = auth?.actor_type === "user" ? auth.actor_id : undefined
  if (!uid || req.method !== "POST") return next()
  const path = (req.originalUrl || req.url).split("?")[0]
  const from = new Date()
  res.on("finish", () => {
    if (res.statusCode >= 400) return
    const { source, items } = sentTexts(path, req.body)
    const sent = new Map(items.filter((i) => Object.keys(i.texts).length).map((i) => [i.id, i.texts]))
    if (!sent.size) return
    void (async () => {
      const { rows } = await db(req.scope).raw(
        "select id, product_id, after, fields from product_text_version where product_id = any(?::text[]) and source = 'other' and actor_id is null and created_at between ? and ?",
        [[...sent.keys()], from, new Date()])
      const mine = rows.filter((r) => (r.fields as TextKey[]).every((k) => { const t = sent.get(r.product_id as string)!; return k in t && t[k] === norm(obj(r.after)[k]) })).map((r) => r.id)
      if (mine.length) await db(req.scope).raw("update product_text_version set source = ?, actor_id = ?, actor_name = ? where id = any(?::text[])", [source, uid, await nameOf(req.scope, uid), mine])
    })().catch((e: Error) => req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`История текстов: имя не записано — ${e.message}`))
  })
  next()
}
