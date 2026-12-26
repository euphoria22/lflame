import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { randomUUID } from "crypto"
import { nameOf } from "../access/guard"
import { LABELS, plain, samePlain, TEXT_KEYS, TextKey, textsOf } from "./fields"
import { Actor, db, locked, Row, Skip } from "./write"

/**
 * Устаревшая вкладка (ТЗ, п. 9.12). Карточка Medusa при любом сохранении отправляет и описание — даже если его не трогали.
 * Форма присылает ещё и base — текст, с которым её открыли. По нему видно, правил ли сотрудник сам текст:
 *   не правил — поле из запроса убирается, на сайте остаётся то, что там сейчас;
 *   правил, а на сайте уже другой текст — ничего не записываем, вариант сотрудника откладывается, показываем конфликт.
 * Остальные поля формы, которые сотрудник не трогал (название, статус, скидки…), тоже не отправляются дальше: их могли изменить позже.
 */
export type Decision = "same" | "keep" | "write" | "conflict"

/** older — прежние тексты поля: нужны, только когда base нет (вкладку открыли до обновления админки, правят «Метаданные») */
export function decide(a: { sent: unknown; current: unknown; base?: unknown; older?: unknown[] }): Decision {
  if (samePlain(a.sent, a.current)) return "same"
  if (a.base !== undefined) return samePlain(a.sent, a.base) ? "keep" : samePlain(a.base, a.current) ? "write" : "conflict"
  return plain(a.sent) && (a.older ?? []).some((x) => samePlain(x, a.sent)) ? "keep" : "conflict"
}

export type Sent = { id: string; key: TextKey; text: unknown; base?: unknown; drop: () => void }
export type Conflict = { id: string; field: TextKey; label: string; current: string; draft: string }
export const conflictText = (list: Conflict[]) =>
  `${[...new Set(list.map((x) => x.label))].join(", ")}: текст изменили, пока у вас была открыта страница. Ваш вариант не потерян: закройте форму и сравните его с текущим в блоке «История текстов»`

/** Вызывать под locked: между сверкой и записью текст не должен измениться. Возвращает конфликты; их варианты уже отложены */
export async function sortStale(c: MedusaContainer, sent: Sent[], actor: () => Promise<Actor>): Promise<Conflict[]> {
  const ids = [...new Set(sent.map((s) => s.id))]
  if (!ids.length) return []
  const { rows } = await db(c).raw("select id, description, metadata from product where id = any(?::text[]) and deleted_at is null", [ids])
  const now = new Map(rows.map((r) => [r.id as string, textsOf(r as { description: string | null; metadata: Record<string, unknown> | null })]))
  const blind = [...new Set(sent.filter((s) => s.base === undefined).map((s) => s.id))]
  const old = new Map<string, Row[]>()
  if (blind.length) for (const r of (await db(c).raw("select product_id, after from product_text_version where product_id = any(?::text[])", [blind])).rows) old.set(r.product_id as string, [...(old.get(r.product_id as string) ?? []), r.after as Row])
  const out: (Conflict & { base: string | null })[] = []
  for (const s of sent) {
    const t = now.get(s.id)
    if (!t) continue
    const d = decide({ sent: s.text, current: t[s.key], base: s.base, older: (old.get(s.id) ?? []).map((v) => v[s.key]) })
    if (d !== "write") s.drop()
    if (d === "conflict") out.push({ id: s.id, field: s.key, label: LABELS[s.key], current: plain(t[s.key]), draft: plain(s.text), base: s.base === undefined ? null : plain(s.base) })
  }
  if (out.length) {
    const who = await actor()
    // ТЗ, п. 9.12. Новый вариант получает свой id. Кнопки старой вкладки по прежнему id вернут 409.
    for (const x of out) await db(c).raw(
      `insert into product_text_draft (id, product_id, field, text, base, actor_id, actor_name) values (?, ?, ?, ?, ?, ?, ?)
       on conflict (product_id, field, actor_id) where deleted_at is null do update
         set id = excluded.id, text = excluded.text, base = excluded.base, actor_name = excluded.actor_name, updated_at = now()`,
      [`ptd_${randomUUID().replace(/-/g, "")}`, x.id, x.field, x.draft, x.base, who.id, who.name])
  }
  return out.map(({ base: _, ...x }) => x)
}

/** Вариант уже на сайте — откладывать больше нечего */
export const clearDrafts = (c: MedusaContainer, ids: string[]) => db(c).raw(
  `delete from product_text_draft d using product p where p.id = d.product_id and p.id = any(?::text[])
   and btrim(d.text, E' \\n\\t') = btrim(replace(coalesce(lf_product_texts(p.description, p.metadata) ->> d.field, ''), E'\\r', ''), E' \\n\\t')`, [ids])

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const openedWith = (b: Record<string, unknown>) => obj(obj(b.additional_data)?.opened_with)
const FORM = ["title", "handle", "status", "discountable", "subtitle", "material"]
const blank = (v: unknown) => (v === undefined || v === "" ? null : v)
/** Нетронутые поля формы: старое значение не должно лечь поверх нового */
export function dropUntouched(body: unknown, validated?: unknown) {
  const b = obj(body), v = obj(validated), base = b && openedWith(b)
  if (b && base) for (const k of FORM) if (k in b && k in base && blank(b[k]) === blank(base[k])) { delete b[k]; if (v) delete v[k] }
}

/** Тексты в запросе карточки: сама форма, «Метаданные», блок «Характеристики», пакетная правка Medusa */
export function sentByCard(path: string, body: unknown, validated?: unknown): Sent[] {
  const b = obj(body), v = obj(validated)
  if (!b) return []
  const of = (id: string, r: Record<string, unknown>, w: Record<string, unknown> | null, base: Record<string, unknown> | null): Sent[] => {
    const out: Sent[] = [], add = (key: TextKey, from: Record<string, unknown>, field: string, copy: Record<string, unknown> | null, baseValue: unknown) => {
      if (from[field] !== undefined) out.push({ id, key, text: from[field], base: baseValue, drop: () => { delete from[field]; if (copy) delete copy[field] } })
    }
    add("description", r, "description", w, base ? base.description ?? "" : undefined)
    const m = obj(r.metadata)
    if (m) for (const k of TEXT_KEYS) if (k !== "description") add(k, m, k, obj(w?.metadata), undefined)
    return out
  }
  if (/^\/admin\/products\/batch\/?$/.test(path)) {
    const copy = Array.isArray(v?.update) ? (v!.update as unknown[]) : []
    return (Array.isArray(b.update) ? b.update : []).flatMap((r, n) => { const x = obj(r); return x && typeof x.id === "string" ? of(x.id, x, obj(copy[n]), null) : [] })
  }
  const card = path.match(/^\/admin\/products\/(prod_[^/]+)\/?$/)
  if (card) return of(card[1], b, v, openedWith(b))
  const flags = path.match(/^\/admin\/product-flags\/(prod_[^/]+)\/?$/)
  if (flags && b.specs !== undefined) return [{ id: flags[1], key: "old_site_specs", text: b.specs, base: b.specs_base ?? undefined, drop: () => { delete b.specs } }]
  return []
}

/** Замок держится, пока правка не записана и ответ не ушёл. На ключи API и запросы без текстов не действует */
export async function staleGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const auth = (req as MedusaRequest & { auth_context?: { actor_id?: string; actor_type?: string } }).auth_context
  const uid = auth?.actor_type === "user" ? auth.actor_id : undefined
  const sent = uid && req.method === "POST" ? sentByCard((req.originalUrl || req.url).split("?")[0], req.body, (req as { validatedBody?: unknown }).validatedBody) : []
  if (!sent.length) return next()
  const ids = [...new Set(sent.map((s) => s.id))]
  try {
    await locked(req.scope, ids, async () => {
      const conflicts = await sortStale(req.scope, sent, async () => ({ id: uid!, name: await nameOf(req.scope, uid!) }))
      if (conflicts.length) { res.status(409).json({ type: "conflict", message: conflictText(conflicts), conflicts }); return }
      dropUntouched(req.body, (req as { validatedBody?: unknown }).validatedBody)
      const done = new Promise<void>((r) => { res.once("finish", () => r()); res.once("close", () => r()) })
      next()
      await done
      if (res.statusCode < 400) await clearDrafts(req.scope, ids)
    })
  } catch (e) {
    if (res.headersSent) req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Тексты товаров: ${(e as Error).message}`)
    else if (e instanceof Skip) res.status(409).json({ type: "conflict", message: e.message })
    else next(e)
  }
}
