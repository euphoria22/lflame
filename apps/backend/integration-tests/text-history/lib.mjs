/** Общее для проверок истории описаний на КОПИИ базы (ТЗ, п. 9.12): сервер, запросы от разных сотрудников, отпечатки базы */
import { spawn } from "node:child_process"
import jwt from "jsonwebtoken"
import pg from "pg"

const { DATABASE_URL, JWT_SECRET, START } = process.env
if (!/_(texts|copy)$/.test(new URL(DATABASE_URL).pathname)) throw new Error("Только на копии базы: имя должно оканчиваться на _texts или _copy")
export const URL_ = process.env.BACKEND ?? "http://localhost:9009"
export const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 8 })
export const sql = async (q, p) => (await pool.query(q, p)).rows
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export let server
export async function start() {
  server = spawn("bash", ["-c", START], { stdio: "ignore", detached: true })
  for (let i = 0; i < 80; i++) { if (await fetch(`${URL_}/health`).then((r) => r.ok, () => false)) return; await sleep(500) }
  throw new Error("Сервер не запустился")
}
export const kill = async (sig) => { try { process.kill(-server.pid, sig) } catch { /* уже остановлен */ } await sleep(700) }

export const checks = []
export const ok = (group, name, pass, detail = "") => { checks.push({ group, name, pass: Boolean(pass), detail: String(detail) }); console.log(`${pass ? "✓" : "✗ НЕ ПРОШЛО"} ${group}: ${name}${detail ? ` — ${detail}` : ""}`) }

export const users = Object.fromEntries((await sql(`select id, email from "user"`)).map((u) => [u.email.split("@")[0], u.id]))
export const token = (id) => jwt.sign({ actor_id: id, actor_type: "user", auth_identity_id: "check", app_metadata: { user_id: id }, user_metadata: {} }, JWT_SECRET, { expiresIn: "1h" })
export const WHO = { владелец: users.owner, "бэк-офис (менять)": users.backoffice, "фотограф (менять)": users.photo, "продавец (смотреть)": users.seller, "без роли": users["hiring-test"] }
let apiKey = null
export const setApiKey = (k) => { apiKey = k }
export async function call(who, method, path, body) {
  const h = { "Content-Type": "application/json" }
  if (who === "API-ключ") h.Authorization = `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`
  else if (who !== "без входа") h.Authorization = `Bearer ${token(WHO[who] ?? who)}`
  const r = await fetch(`${URL_}/admin${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}
export const T = "/product-texts", OWNER = "владелец", BACK = "бэк-офис (менять)"
export const prod = async (key) => (await sql("select id, handle, title, description, metadata from product where handle = $1 or id = $1", [key]))[0]
export const versions = (id) => sql("select * from product_text_version where product_id = $1 order by created_at desc, id desc", [id])
export const count = async () => (await sql("select count(*)::int n from product_text_version"))[0].n
export const newBatch = async (name, items) => (await call(OWNER, "POST", `${T}/batches`, { name, items })).body.batch
/** Партия создалась не так, как ждали, — сценарий идёт дальше и показывает это в отчёте */
export const importBatch = (name, items) => call(OWNER, "POST", `${T}/batches`, { name, items })
export const approve = (b) => call(OWNER, "POST", `${T}/batches/${b.id}/approve`, { revision: b.revision })
export const publish = (b, who = OWNER) => call(who, "POST", `${T}/batches/${b.id}/publish`, { revision: b.revision })
export const rollback = (b, item_ids) => call(OWNER, "POST", `${T}/batches/${b.id}/rollback`, { item_ids })
export const short = (r) => `записано ${r.applied.length}, пропущено ${r.skipped.length}, ошибок ${r.errors.length}, уже готово ${r.untouched.length}`

/** Отпечаток всей базы, кроме истории: таблицы целиком, у товаров — всё, кроме описания и времени правки */
export async function fingerprint() {
  const out = {}
  const tables = (await sql("select tablename from pg_tables where schemaname = 'public'")).map((t) => t.tablename)
    .filter((t) => !/^product_text_|^audit_entry$|^search_|^workflow_execution$/.test(t)).sort()
  for (const t of tables) {
    const row = t === "product" ? "to_jsonb(x) - 'description' - 'updated_at'" : "to_jsonb(x)"
    out[t] = (await sql(`select md5(coalesce(string_agg(h, '' order by h), '')) m from (select md5((${row})::text) h from "${t}" x) y`))[0].m
  }
  return out
}
/** Товары, у которых изменилось что-то кроме описания и времени правки */
export const others = async () => new Map((await sql("select id, md5((to_jsonb(p) - 'description' - 'updated_at')::text) h from product p")).map((r) => [r.id, r.h]))
export const diff = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k])
export const texts = async () => new Map((await sql("select id, md5(coalesce(description, '<null>') || '|' || lf_product_texts(description, metadata)::text) h from product")).map((r) => [r.id, r.h]))
export const changed = (a, b) => [...a].filter(([k, v]) => b.get(k) !== v).map(([k]) => k)


/** На прежнем коде (LEGACY=1) форма ещё не присылала base — для сравнения «до и после» */
export const LEGACY = process.env.LEGACY === "1"
/** Открытая карточка: ровно то, что отправит форма Medusa при сохранении, что бы в ней ни поменяли */
export async function openCard(id) {
  const [p] = await sql("select title, handle, status, discountable, subtitle, material, description from product where id = $1", [id])
  const form = { title: p.title, handle: p.handle, status: p.status, discountable: p.discountable, subtitle: p.subtitle || null, material: p.material || null, description: p.description || "" }
  const opened_with = { ...form, description: p.description ?? "" }
  return (patch, who = BACK) => {
    const f = { ...form, ...patch }
    return call(who, "POST", `/products/${id}`, { ...f, description: f.description.trim() ? f.description : null, ...(LEGACY ? {} : { additional_data: { opened_with } }) })
  }
}
export const saveCard = async (id, patch, who) => (await openCard(id))(patch, who)
const FIELD_OF = { description: (p) => p.description, specs: (p) => p.metadata?.old_site_specs, seo_title: (p) => p.metadata?.seo_title, seo_description: (p) => p.metadata?.seo_description }
/** Открытая таблица массовой правки: base — тексты, которые были в строках */
export async function openBulk(ids) {
  const rows = new Map(await Promise.all(ids.map(async (id) => [id, await prod(id)])))
  return (changes, who = BACK) => call(who, "POST", "/bulk", {
    changes: changes.map((c) => (LEGACY ? c : { ...c, base: Object.fromEntries(Object.keys(c).filter((k) => FIELD_OF[k]).map((k) => [k, FIELD_OF[k](rows.get(c.id)) ?? ""])) })),
  })
}
export const saveBulk = async (changes, who) => (await openBulk(changes.map((c) => c.id)))(changes, who)
export const saveSpecs = async (id, specs, base) => call(BACK, "POST", `/product-flags/${id}`, { specs, ...(LEGACY ? {} : { specs_base: base ?? (await prod(id)).metadata?.old_site_specs ?? "" }) })
export const history = async (id) => (await call(OWNER, "GET", `${T}/products/${id}`)).body
export const drafts = (id) => sql("select * from product_text_draft where product_id = $1 order by updated_at desc", [id])
export const review = async (id) => (await sql("select * from product_text_review where product_id = $1", [id]))[0]
