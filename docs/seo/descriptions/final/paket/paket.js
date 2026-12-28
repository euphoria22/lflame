"use strict"
/**
 * Разовый пакет правок характеристик и сверка 1003 описаний (этап 4 SEO). Запускает paket.sh внутри контейнера Medusa.
 * Своей записи в базу нет: пишут те же функции, что у админки (lib/product-texts), — замок товара, блокировка строки,
 * сверка с копией, история в той же операции. Не записалась история — товар не меняется.
 */
const fs = require("fs"), path = require("path"), crypto = require("crypto")
const DIR = __dirname, lib = (f) => require(path.join(process.cwd(), "src/lib/product-texts", f + ".js"))
const NAME = "Пакет правок SEO", ACTOR = { id: "", name: NAME }, KEY = "old_site_specs"
const J = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"))
const plain = (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : ""), norm = (v) => plain(v).replace(/\s+/g, " ")
const sha = (v) => crypto.createHash("sha256").update(plain(v)).digest("hex").slice(0, 20)

exports.default = async ({ container: c, args }) => {
  const { db, locked, writeTexts, announce, Skip } = lib("write"), { textsOf } = lib("fields"), { historyState } = lib("check"), { publishDescription, loadFacts, textQueue } = lib("product"), { changedFacts } = lib("review")
  const out = [], say = (s = "") => out.push(s), q = async (s, b = []) => (await db(c).raw(s, b)).rows
  const save = (code) => { fs.writeFileSync(path.join(DIR, "otchet.txt"), out.join("\n") + "\n"); if (code) throw new Error("Пакет остановлен, причина в отчёте") }
  const list = (title, a) => { if (a.length) { say(`${title}: ${a.length}`); a.slice(0, 40).forEach((x) => say(`  - ${x}`)) } }
  const mode = args[0], plan = J("pravki.json"), specsOf = (p) => (p.metadata ?? {})[KEY]
  const read = async (handles) => new Map((await q("select id, handle, title, description, metadata from product where handle = any(?::text[]) and deleted_at is null", [handles])).map((p) => [p.handle, p]))

  const h = await historyState(c)
  say(`История: ${h.trigger ? "пишется" : "НЕ ПИШЕТСЯ"}, товаров без истории: ${h.without}`)
  if (!h.trigger || h.without) { say("СТОП: сначала нужно восстановить историю. Ничего не изменено."); save(1) }

  if (mode === "proverka") {
    const now = await read(plan.specs.map((s) => s.handle)), copy = [], done = [], other = []
    for (const s of plan.specs) {
      const p = now.get(s.handle)
      if (!p) other.push(`${s.handle}: товара нет`)
      else if (plain(specsOf(p)) === s.now) done.push(s.handle)
      else if (norm(specsOf(p)) !== s.was) other.push(`${p.title}: характеристики изменили после подготовки`)
      else copy.push(p)
    }
    fs.writeFileSync(path.join(DIR, "do-pravok.json"), JSON.stringify({ created_at: new Date().toISOString(), products: copy }))
    say(`К записи: ${copy.length} из ${plan.specs.length}, уже внесено: ${done.length}`)
    list("Не трогаем", other)
    return save()
  }

  if (mode === "vnesti") {
    const copy = J("do-pravok.json").products, want = new Map(plan.specs.map((s) => [s.handle, s.now])), wrote = new Map(), skip = [], bad = []
    let fail = null
    for (const p of copy) {
      try {
        // Пишем, только если характеристики слово в слово те же, что в копии: правка сотрудника после неё остаётся
        const id = await locked(c, [p.id], () => db(c).transaction((t) => writeTexts(t, { productId: p.id, target: { [KEY]: want.get(p.handle) }, keys: [KEY], expect: textsOf(p), conflict: "Изменили после копии", source: "bulk", actor: ACTOR })))
        if (id) wrote.set(p.id, id)
      } catch (e) {
        if (e instanceof Skip) skip.push(`${p.title}: ${e.message}`)
        else { fail = `${p.title}: ${e.message}`; break }
      }
    }
    if (wrote.size) await announce(c, [...wrote.keys()])
    // Описания, опубликованные раньше: характеристики поправили — подтверждаем тот же согласованный текст, иначе товар вернётся в «Нужно описание»
    const conf = []
    if (!fail) for (const x of plan.confirm) {
      const p = (await read([x.handle])).get(x.handle), facts = p && (await loadFacts(db(c), [p.id])).get(p.id)
      if (!p || plain(p.description) !== plain(x.text) || changedFacts(facts, x.facts).length) { skip.push(`${p?.title ?? x.handle}: описание не подтверждено, данные другие`); continue }
      const head = (await q("select id from product_text_version where product_id = ? order by created_at desc, id desc limit 1", [p.id]))[0].id
      await publishDescription(c, { productId: p.id, description: x.text, head, facts, actor: ACTOR }); conf.push(x.handle)
    }
    // Сверка с базой: сам товар, запись истории и всё, что меняться не должно
    const after = await read(copy.map((p) => p.handle)), vers = new Map((await q("select * from product_text_version where id = any(?::text[])", [[...wrote.values()]])).map((v) => [v.product_id, v]))
    let good = 0
    for (const p of copy.filter((x) => wrote.has(x.id))) {
      const a = after.get(p.handle), v = vers.get(p.id), rest = (x) => JSON.stringify([x.title, x.description, Object.entries(x.metadata ?? {}).filter(([k]) => k !== KEY).sort()])
      const err = [specsOf(a) !== want.get(p.handle) && "характеристики не те", !v && "нет записи истории", v && v.before?.[KEY] !== specsOf(p) && "в истории не тот прежний текст", v && v.after?.[KEY] !== want.get(p.handle) && "в истории не тот новый текст",
        v && (v.fields.length !== 1 || v.actor_name !== NAME) && "в истории лишние поля или нет имени", rest(a) !== rest(p) && "изменилось что-то ещё"].filter(Boolean)
      err.length ? bad.push(`${p.title}: ${err.join(", ")}`) : good++
    }
    say(`Внесено карточек: ${wrote.size}. Товар и запись истории сверены в базе: ${good}`)
    say(`Описания шорт подтверждены: ${conf.length} из ${plan.confirm.length}`)
    list("Не тронуты", skip); list("ЗАМЕЧАНИЯ", bad)
    if (fail) { say(`СТОП на ошибке: ${fail}`); say("Внесённое сохранено, остальное не изменено. Команду можно повторить."); save(1) }
    return save(bad.length)
  }

  if (mode === "itog") {
    const now = await read(plan.expect.map((x) => x[0])), ids = [...now.values()].map((p) => p.id)
    const items = new Map((await q("select i.product_id, i.version_id, i.revert_version_id from product_text_batch_item i where i.status = 'applied' and i.deleted_at is null and i.product_id = any(?::text[])", [ids])).map((i) => [i.product_id, i]))
    const vers = new Map((await q("select v.* from product_text_version v where v.id = any(?::text[])", [[...items.values()].map((i) => i.version_id).filter(Boolean)])).map((v) => [v.id, v]))
    const queue = new Set((await textQueue(c)).map((p) => p.handle)), text = [], hist = [], wait = []
    for (const [handle, next, old] of plan.expect) {
      const p = now.get(handle), i = p && items.get(p.id), v = i && vers.get(i.version_id)
      if (!p || sha(p.description) !== next) { text.push(p?.title ?? handle); continue }
      if (!v || v.product_id !== p.id || sha(v.after?.description) !== next || !v.before || sha(v.before.description) !== old || !v.actor_name || i.revert_version_id) hist.push(p.title)
      if (queue.has(handle)) wait.push(p.title)
    }
    const spec = plan.specs.filter((s) => plain(specsOf(now.get(s.handle) ?? {})) !== s.now).map((s) => now.get(s.handle)?.title ?? s.handle)
    const sv = await q("select distinct on (product_id) product_id, before, after from product_text_version where actor_name = ? and source = 'bulk' order by product_id, created_at desc", [NAME])
    const drift = await q(`select p.title from product p cross join lateral (select v.after from product_text_version v where v.product_id = p.id order by v.created_at desc, v.id desc limit 1) l where p.deleted_at is null and lf_product_texts(p.description, p.metadata) is distinct from l.after`)
    const n = plan.expect.length
    for (const b of await q("select b.name, count(*) filter (where i.status = 'applied')::int a, count(*) filter (where i.status = 'recheck')::int r, count(*) filter (where i.status = 'skipped')::int s, count(*) filter (where i.status = 'error')::int e from product_text_batch b join product_text_batch_item i on i.batch_id = b.id where b.deleted_at is null and i.deleted_at is null group by b.id, b.name, b.created_at order by b.created_at"))
      say(`Партия «${b.name}»: записано ${b.a}, проверить заново ${b.r}, пропущено ${b.s}, ошибок ${b.e}`)
    say(`Описания на месте: ${n - text.length} из ${n}`)
    say(`История описаний верна, прежний текст сохранён для отката: ${n - text.length - hist.length} из ${n}`)
    say(`Характеристики исправлены: ${plan.specs.length - spec.length} из ${plan.specs.length}, записей истории: ${sv.filter((v) => v.before && v.after).length}`)
    list("Описание не то", text); list("История не сошлась", hist); list("В очереди «Нужно описание»", wait); list("Характеристики другие", spec); list("Текст товара разошёлся с историей", drift.map((x) => x.title))
    say(text.length || hist.length || wait.length || spec.length || drift.length ? "ИТОГ: есть замечания, пришлите этот отчёт" : "ИТОГ: всё сошлось, замечаний нет")
    return save()
  }

  if (mode === "vernut") {
    const rows = await q("select distinct on (v.product_id) v.*, p.title from product_text_version v join product p on p.id = v.product_id and p.deleted_at is null where v.actor_name = ? and v.source = 'bulk' order by v.product_id, v.created_at desc", [NAME]), skip = [], back = []
    for (const v of rows) {
      try {
        const id = await locked(c, [v.product_id], () => db(c).transaction((t) => writeTexts(t, { productId: v.product_id, target: v.before, keys: [KEY], expect: v.after, conflict: "Поправили после пакета", source: "rollback", actor: ACTOR, restoredFrom: v.id })))
        if (id) back.push(v.product_id)
      } catch (e) { if (e instanceof Skip) skip.push(`${v.title}: ${e.message}`); else throw e }
    }
    if (back.length) await announce(c, back)
    say(`Возвращены прежние характеристики: ${back.length} из ${rows.length}`); list("Не тронуты", skip)
    return save()
  }
  throw new Error("Неизвестная команда")
}
