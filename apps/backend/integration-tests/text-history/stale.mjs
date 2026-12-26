/**
 * Устаревшие данные, исходные значения, старые вкладки и возврат одного поля — на КОПИИ базы (ТЗ, п. 9.12).
 *   DATABASE_URL=…  JWT_SECRET=…  START="команда запуска сервера" BATCH=batch.json REPORT=report.json node integration-tests/text-history/stale.mjs
 * LEGACY=1 — тот же прогон на прежнем коде: форма карточки отправляет запрос так, как отправляла тогда.
 */
import { readFileSync, writeFileSync } from "node:fs"
import {
  approve, BACK, call, changed, checks, drafts, fingerprint, diff, history, importBatch, kill, LEGACY, newBatch, ok, openBulk, openCard, OWNER, pool, prod, publish, review, rollback, saveBulk, saveCard,
  saveSpecs, short, sleep, sql, start, T, texts, versions,
} from "./lib.mjs"

const { BATCH, REPORT } = process.env
const file = JSON.parse(readFileSync(BATCH, "utf8"))
const t0 = Date.now()
/** Сценарий не дошёл до конца — это тоже результат, остальные продолжаются */
const step = async (group, name, run) => { try { const [pass, detail] = await run(); ok(group, name, pass, detail) } catch (e) { ok(group, name, false, `сценарий прервался: ${e.message.slice(0, 120)}`) } }
const cut = (s) => (s === null ? "null" : s === "" ? "пустая строка" : `«${String(s).slice(0, 48)}${String(s).length > 48 ? "…" : ""}»`)

await start()
try {
  const before = await texts(), db0 = await fingerprint()
  const list = await sql("select id, handle, description, metadata from product where id like 'prod_copy%' and length(description) > 100 and not (handle = any($1)) order by id limit 120", [file.items.map((i) => i.handle)])
  let n = 0
  const take = () => list[n++]
  const set = (id, sqlSet, ...p) => sql(`update product set ${sqlSet} where id = $1`, [id, ...p])
  const color = (id, v) => set(id, "metadata = metadata || jsonb_build_object('color', $2::text)", v)
  const row = (b, id) => b.items.find((i) => i.product_id === id)
  const load = async (b) => (await call(OWNER, "GET", `${T}/batches/${b.id}`)).body.batch
  const queued = async (id) => (await call(OWNER, "GET", `${T}/queue`)).body.products.find((p) => p.id === id)

  // 1. Исходные данные изменились
  const G1 = "1. Изменились характеристики"
  const stone = await prod("shapka-stone-island-light-rws-beanie-logo-black"), text = file.items.find((i) => i.handle === stone.handle).next, near = take()
  await step(G1, "состав сменили после согласования партии: старый текст не публикуется, соседняя строка записана", async () => {
    const b = await newBatch("Состав", [{ id: stone.id, next: text }, { id: near.id, next: "Сосед по партии." }]); await approve(b)
    await saveSpecs(stone.id, "Состав: 100% хлопок")
    const r = (await publish(b)).body.report, live = (await prod(stone.id)).description
    globalThis.b1 = b
    return [live === stone.description && (await prod(near.id)).description === "Сосед по партии." && r.applied.length === 1 && r.skipped.length === 1, `на сайте ${cut(live)}; ${short(r)}${r.skipped[0] ? `; причина: ${r.skipped[0].reason}` : ""}`]
  })
  await step(G1, "отметка «проверено» у такого товара не ставится", async () => { const v = await review(stone.id); return [!v, v ? `стоит, с данными: ${v.facts.specs}` : "нет"] })
  await step(G1, "повторная проверка: владелец видит расхождение, согласует строку и публикует; отметка — с новым составом", async () => {
    const b = await load(globalThis.b1), i = row(b, stone.id)
    if (i.status !== "recheck" || !i.facts_changed.includes("specs")) return [false, `строка: ${i.status}`]
    const next = "Шапка Stone Island из хлопка связана в рубчик."
    const blind = await call(OWNER, "POST", `${T}/batches/${b.id}/items/${i.id}`, { next, seen: i.current, seen_facts: i.facts })
    const e = (await call(OWNER, "POST", `${T}/batches/${b.id}/items/${i.id}`, { next, seen: i.current, seen_facts: i.now_facts })).body.batch
    const early = await publish(e); await approve(e); const r = (await publish(e)).body.report, v = await review(stone.id)
    return [blind.status === 409 && early.status === 409 && r.applied.length === 1 && r.untouched.length === 1 && v.facts.specs === "Состав: 100% хлопок", `${short(r)}; без новых данных — отказ ${blind.status}, без согласования — отказ ${early.status}`]
  })
  const [brand2] = await sql("select id from brand where id like 'brand_copy%' order by id desc limit 1"), [cat2] = await sql("select id from product_category where id like 'pcat_copy%' order by id desc limit 1")
  await step(G1, "то же для названия, бренда, категории и цвета; цена, остаток, флажок и фото публикации не мешают", async () => {
    const p = Array.from({ length: 5 }, take); await color(p[3].id, "black")
    const b = await newBatch("Все поля", p.map((x, k) => ({ id: x.id, next: `Согласованный текст ${k}.` }))); await approve(b)
    await set(p[0].id, "title = title || ' New'")
    await sql("update product_product_brand_brand set brand_id = $2 where product_id = $1", [p[1].id, brand2.id])
    await sql("update product_category_product set product_category_id = $2 where product_id = $1", [p[2].id, cat2.id])
    await color(p[3].id, "green")
    await sql("update price set amount = amount + 1 where price_set_id in (select 'pset_' || substr(id, 9) from product_variant where product_id = $1)", [p[4].id])
    await sql("update inventory_level set stocked_quantity = stocked_quantity + 1 where inventory_item_id in (select 'iitem_' || substr(id, 9) from product_variant where product_id = $1)", [p[4].id])
    await set(p[4].id, "thumbnail = 'http://localhost/new.jpg', metadata = metadata || '{\"pinned\": true}'")
    const r = (await publish(b)).body.report, live = await Promise.all(p.map((x) => prod(x.id)))
    return [r.applied.length === 1 && r.applied[0].id === p[4].id && live.slice(0, 4).every((x, k) => x.description === p[k].description), `${short(r)}${r.skipped.length ? `; причины: ${r.skipped.map((x) => x.reason.replace("Изменились исходные данные: ", "").split(":")[0]).join(", ")}` : ""}`]
  })
  await step(G1, "данные сменили, пока владелец смотрел партию: эта строка не согласуется, остальные согласованы и публикуются", async () => {
    const [p, q] = [take(), take()], b = await newBatch("Пока смотрел", [{ id: p.id, next: "Текст по старым данным." }, { id: q.id, next: "Сосед." }])
    await set(p.id, "metadata = metadata || '{\"old_site_specs\": \"Состав: другой\"}'")
    const a = (await approve(b)).body.batch, r = (await publish(a)).body.report
    return [row(a, p.id).status === "recheck" && r.applied.length === 1 && r.applied[0].id === q.id && (await prod(p.id)).description === p.description, short(r)]
  })
  await step(G1, "данные меняют прямо во время публикации: строка ждёт и уходит на повторную проверку", async () => {
    const p = take(), b = await newBatch("Во время публикации", [{ id: p.id, next: "Текст по старым данным." }]); await approve(b)
    const cl = await pool.connect(); await cl.query("begin"); await cl.query("update product set metadata = metadata || '{\"old_site_specs\": \"Состав: сменили только что\"}' where id = $1", [p.id])
    const wait = publish(b); await sleep(700); await cl.query("commit"); cl.release()
    const r = (await wait).body.report
    return [r.applied.length === 0 && (await prod(p.id)).description === p.description, short(r)]
  })
  const cap = await prod("beysbolka-oakley-essential-metal-250-phantom"), black = "Чёрная кепка Oakley из шести панелей с изогнутым козырьком."
  await step(G1, "отдельный товар: цвет сменили после открытия формы — описание чёрной кепки для зелёной не сохраняется", async () => {
    await color(cap.id, "black"); const h = await history(cap.id)
    await color(cap.id, "green")
    const r = await call(BACK, "POST", `${T}/products/${cap.id}/publish`, { description: black, head: (await versions(cap.id))[0].id, facts: h.facts }), live = (await prod(cap.id)).description
    return [r.status === 409 && live === cap.description && !(await review(cap.id)), `ответ ${r.status}; на сайте ${cut(live)}${r.body.message ? `; ${r.body.message}` : ""}`]
  })
  await step(G1, "после проверки с новым цветом сохраняется; запрос без данных, которые видел сотрудник, не принимается", async () => {
    const h = await history(cap.id), head = h.versions[0].id, url = `${T}/products/${cap.id}/publish`
    const none = await call(BACK, "POST", url, { description: black, head }), r = await call(BACK, "POST", url, { description: "Зелёная кепка Oakley.", head, facts: h.facts })
    return [none.status === 409 && r.body.changed === true && (await review(cap.id)).facts.color === h.facts?.color, `без данных — ${none.status}, с новыми — ${r.status}`]
  })
  await step(G1, "данные сменили уже после публикации: товар возвращается в «Нужно описание» с причиной", async () => { await color(cap.id, "red"); const q = await queued(cap.id); return [q?.reasons[0]?.includes("цвет"), q?.reasons.join("; ") ?? "в списке нет"] })
  for (const h of [stone, cap]) await set(h.id, "description = $2, metadata = $3::jsonb", h.description, JSON.stringify(h.metadata))
  await sql("delete from product_text_review")

  // 2. Исходное значение поля при загрузке партии
  const G2 = "2. Пустое поле и текст витрины", EMPTY = ["puhovik-tommy-hilfiger-down-hood-puffer-jacket-navy", "bomber-alpha-industries-cwu-45-heritage-black"]
  await step(G2, "в базе у пуховика и бомбера описания нет — фразы витрины там быть не должно", async () => { const v = await Promise.all(EMPTY.map(prod)); return [v.every((p) => p.description === null), v.map((p) => cut(p.description)).join(", ")] })
  await step(G2, "первая партия на неизменённых данных: готовы, опубликованы и возвращены до знака 11 из 11", async () => {
    const a = await texts(), b = await newBatch(file.name, file.items), ready = b.items.filter((i) => i.status === "pending").length; await approve(b)
    const p = (await publish(b)).body.report, r = (await rollback(b)).body.report, left = changed(a, await texts()).length
    return [ready === 11 && p.applied.length === 11 && r.applied.length === 11 && left === 0, `готово ${ready} из ${b.items.length}; публикация: ${short(p)}; откат: ${short(r)}; отличий после отката: ${left}`]
  })
  for (const [name, old] of [["null", null], ["пустая строка", ""]]) await step(G2, `в файле old — ${name}, сотрудник успел написать текст: строка пропущена с причиной, остальные готовы`, async () => {
    const p = await prod(EMPTY[0]); await set(p.id, "description = 'Сотрудник написал до загрузки партии.'")
    const b = await newBatch("Правка до загрузки", file.items.map((i) => (i.handle === p.handle ? { ...i, old } : i))), i = row(b, p.id); await approve(b)
    const r = (await publish(b)).body.report, live = (await prod(p.id)).description
    await rollback(b); await set(p.id, "description = $2", p.description)
    return [i.status === "skipped" && r.applied.length === 10 && live === "Сотрудник написал до загрузки партии.", `строка: ${i.reason ?? i.status}; ${short(r)}; на сайте ${cut(live)}`]
  })
  await step(G2, "пустое поле в базе — null или пустая строка: конфликта нет, откат возвращает именно то, что было", async () => {
    const out = []
    for (const [was, old] of [[null, ""], ["", null], [null, null], ["", ""]]) {
      const p = take(); await set(p.id, "description = $2", was)
      const b = await newBatch("Пустые", [{ id: p.id, next: "Новый текст.", old }]); await approve(b); const r = (await publish(b)).body.report; await rollback(b)
      out.push(r.applied.length === 1 && (await prod(p.id)).description === was)
    }
    return [out.every(Boolean), `${out.filter(Boolean).length} из 4 сочетаний`]
  })
  await step(G2, "old в файле нет совсем: строка загружается с пометкой, что правки до загрузки не проверены", async () => {
    const p = take(), i = (await newBatch("Без old", [{ id: p.id, next: "Новый текст." }])).items[0]
    return [i.status === "pending" && /не проверены/.test(i.reason ?? ""), i.reason ?? "без пометки"]
  })
  await step(G2, "old неверного вида не принимается", async () => { const r = await importBatch("Неверный", [{ id: take().id, next: "Текст.", old: 5 }]); return [r.status === 400, r.status] })
  await step(G2, "выгрузка исходных данных: пустое поле остаётся пустым; партия из неё ловит смену характеристик до загрузки", async () => {
    const r = await call(OWNER, "GET", `${T}/source`), src = r.body.items
    if (!src) return [false, `ответ ${r.status}`]
    const p = take(), q = take(), item = (h) => { const x = src.find((y) => y.handle === h); return { ...x, next: "Текст партии." } }
    await saveSpecs(p.id, "Состав: сменили до загрузки")
    const b = await newBatch("Из выгрузки", [item(p.handle), item(q.handle)]), deny = await call(BACK, "GET", `${T}/source`)
    return [src.find((x) => x.handle === EMPTY[0]).old === null && row(b, p.id).status === "recheck" && row(b, q.id).status === "pending" && deny.status === 403, `${src.length} товаров; ${row(b, p.id).reason}; сотруднику — отказ ${deny.status}`]
  })

  // 3. Карточка и массовая правка, открытые раньше
  const G3 = "3. Старая вкладка"
  const batchOn = async (p, next = "Новый текст из партии.") => { const b = await newBatch("Партия", [{ id: p.id, next }]); await approve(b); await publish(b); return b }
  await step(G3, "карточку открыли до партии и сохранили другое поле: новое описание осталось, поле сохранено", async () => {
    const p = take(), save = await openCard(p.id); await batchOn(p)
    const r = await save({ subtitle: "Подзаголовок" }), [x] = await sql("select description, subtitle from product where id = $1", [p.id])
    return [r.status === 200 && x.description === "Новый текст из партии." && x.subtitle === "Подзаголовок", `ответ ${r.status}; на сайте ${cut(x.description)}`]
  })
  const own = take()
  await step(G3, "карточку открыли до партии и правили само описание: конфликт, на сайте текст партии, вариант сотрудника отложен", async () => {
    const save = await openCard(own.id); await batchOn(own)
    const r = await save({ description: "Вариант сотрудника.", subtitle: "Не сохранится" }), live = await prod(own.id), d = await drafts(own.id)
    return [r.status === 409 && live.description === "Новый текст из партии." && d[0]?.text === "Вариант сотрудника.", `ответ ${r.status}; на сайте ${cut(live.description)}; отложено: ${d.length}`]
  })
  await step(G3, "отложенный вариант сравнили и поставили: он на сайте, в истории новая версия, отложенного больше нет", async () => {
    const h = await history(own.id), d = h.drafts?.[0]
    if (!d) return [false, "отложенного варианта нет"]
    const url = `${T}/products/${own.id}/drafts/${d.id}`, old = await call(BACK, "POST", url, { action: "apply", seen: "другой текст" }), r = await call(BACK, "POST", url, { action: "apply", seen: h.current.description })
    return [old.status === 409 && r.body.changed && (await prod(own.id)).description === "Вариант сотрудника." && (await drafts(own.id)).length === 0 && (await versions(own.id))[0].actor_name, `сравнили не с тем текстом — ${old.status}, с текущим — ${r.status}`]
  })
  // Сотрудник повторно сохраняет свою правку после конфликта. Старая кнопка не должна применить или удалить заменивший её текст.
  for (const action of ["apply", "drop"]) {
    const button = action === "apply" ? "Поставить этот вариант" : "Убрать"
    await step(G3, `«${button}» со старого экрана оставляет новый черновик до повторной проверки`, async () => {
      const p = take(), save = await openCard(p.id)
      await batchOn(p)
      const first = await save({ description: "Вариант А" })
      const shown = await history(p.id), old = shown.drafts?.find((x) => x.field === "description")
      if (first.status !== 409 || old?.text !== "Вариант А") return [false, "Вариант А не отложен"]
      const second = await save({ description: "Вариант Б" })
      const act = (id) => call(BACK, "POST", `${T}/products/${p.id}/drafts/${id}`, { action, seen: shown.current.description })
      const stale = await act(old.id)
      const after = await history(p.id), fresh = after.drafts?.find((x) => x.field === "description")
      if (second.status !== 409 || stale.status !== 409 || after.current.description !== shown.current.description || fresh?.text !== "Вариант Б") {
        return [false, `Старая кнопка вернула ${stale.status}, на сайте ${cut(after.current.description)}, в черновике ${cut(fresh?.text)}`]
      }
      const accepted = await act(fresh.id), live = await prod(p.id)
      const expected = action === "apply" ? "Вариант Б" : shown.current.description
      return [accepted.status === 200 && live.description === expected && (await drafts(p.id)).length === 0,
        `Старая кнопка вернула ${stale.status}, после проверки варианта Б — ${accepted.status}`]
    })
  }
  for (const order of ["текст, потом другое поле", "другое поле, потом текст"]) await step(G3, `две вкладки карточки: ${order}`, async () => {
    const p = take(), a = await openCard(p.id), b = await openCard(p.id), acts = [() => a({ description: "Текст из вкладки А." }), () => b({ subtitle: "Из вкладки Б" })]
    if (order.startsWith("другое")) acts.reverse()
    const s = []; for (const f of acts) s.push((await f()).status)
    const [x] = await sql("select description, subtitle from product where id = $1", [p.id])
    return [x.description === "Текст из вкладки А." && x.subtitle === "Из вкладки Б", `ответы ${s.join(", ")}; на сайте ${cut(x.description)}, подзаголовок ${cut(x.subtitle)}`]
  })
  for (const order of ["А, потом Б", "Б, потом А"]) await step(G3, `две вкладки карточки правят описание: ${order} — остаётся первый, второй отложен`, async () => {
    const p = take(), tabs = { А: await openCard(p.id), Б: await openCard(p.id) }, [x, y] = order.split(", потом ")
    const s = [(await tabs[x]({ description: `Текст ${x}.` })).status, (await tabs[y]({ description: `Текст ${y}.` })).status], live = (await prod(p.id)).description, d = await drafts(p.id)
    return [live === `Текст ${x}.` && s.join() === "200,409" && d[0]?.text === `Текст ${y}.`, `ответы ${s.join(", ")}; на сайте ${cut(live)}; отложено: ${d.map((z) => cut(z.text)).join() || "нет"}`]
  })
  await step(G3, "две вкладки сохраняют описание в один момент, 20 раз: один записан, второй отложен, не потерян ни один", async () => {
    let good = 0
    for (const p of Array.from({ length: 20 }, take)) {
      const was = (await prod(p.id)).description, [a, b] = [await openCard(p.id), await openCard(p.id)]
      const s = await Promise.all([a({ description: "Одновременно А." }), b({ description: "Одновременно Б." }, OWNER)]), live = (await prod(p.id)).description, d = await drafts(p.id)
      if (s.map((x) => x.status).sort().join() === "200,409" && d.length === 1 && [live, d[0].text].sort().join() === "Одновременно А.,Одновременно Б.") good++
      await sql("delete from product_text_draft where product_id = $1", [p.id]); await set(p.id, "description = $2", was)
    }
    return [good === 20, `${good} из 20`]
  })
  await step(G3, "массовая правка открыта раньше карточки: своё поле сохранено, чужое описание цело", async () => {
    const p = take(), save = await openBulk([p.id]); await saveCard(p.id, { description: "Описание из карточки." })
    const r = await save([{ id: p.id, seo_title: "Заголовок из таблицы" }]), x = await prod(p.id)
    return [r.status === 200 && x.description === "Описание из карточки." && x.metadata.seo_title === "Заголовок из таблицы", `ответ ${r.status}`]
  })
  await step(G3, "массовая правка описания поверх более поздней: конфликт только у этого текста, другие поля и товары сохранены", async () => {
    const p = take(), q = take(), save = await openBulk([p.id, q.id]); await saveCard(p.id, { description: "Описание из карточки." })
    const r = await save([{ id: p.id, description: "Описание из таблицы.", seo_title: "Заголовок" }, { id: q.id, description: "Второй товар." }]), x = await prod(p.id), y = await prod(q.id), d = await drafts(p.id)
    return [x.description === "Описание из карточки." && x.metadata.seo_title === "Заголовок" && y.description === "Второй товар." && r.body.conflicts?.length === 1 && d[0]?.text === "Описание из таблицы.", `на сайте ${cut(x.description)}; конфликтов: ${r.body.conflicts?.length ?? "не показан"}`]
  })
  await step(G3, "обратный порядок: таблица сохранила раньше, старая карточка меняет другое поле", async () => {
    const p = take(), save = await openCard(p.id); await saveBulk([{ id: p.id, description: "Описание из таблицы." }])
    const r = await save({ subtitle: "Позже" }), x = await prod(p.id)
    return [r.status === 200 && x.description === "Описание из таблицы.", `на сайте ${cut(x.description)}`]
  })
  await step(G3, "характеристики: старый блок карточки и таблица — конфликт, более поздние остались", async () => {
    const p = take(), base = p.metadata.old_site_specs ?? ""; await saveBulk([{ id: p.id, specs: "Состав: из таблицы" }])
    const r = await saveSpecs(p.id, "Состав: из старой карточки", base), x = await prod(p.id)
    return [r.status === 409 && x.metadata.old_site_specs === "Состав: из таблицы", `ответ ${r.status}; на сайте ${cut(x.metadata.old_site_specs)}`]
  })
  await step(G3, "окно «Метаданные», открытое раньше: чужие SEO-поля и характеристики не затираются, остальное сохраняется", async () => {
    const p = take(); await saveBulk([{ id: p.id, seo_title: "Старый заголовок" }]); const m = (await prod(p.id)).metadata
    await saveBulk([{ id: p.id, seo_title: "Новый заголовок сотрудника", specs: "Состав: новый" }])
    const r = await call(BACK, "POST", `/products/${p.id}`, { metadata: { ...m, my_note: "из окна" } }), x = (await prod(p.id)).metadata
    return [r.status === 200 && x.seo_title === "Новый заголовок сотрудника" && x.old_site_specs === "Состав: новый" && x.my_note === "из окна", `заголовок ${cut(x.seo_title)}`]
  })
  await step(G3, "вкладка, открытая до обновления админки (base не прислан): старый текст не пишется, новый — отложен", async () => {
    const p = take(), was = p.description; await batchOn(p)
    const a = await call(BACK, "POST", `/products/${p.id}`, { description: was, subtitle: "x" }), one = (await prod(p.id)).description
    const b = await call(BACK, "POST", `/products/${p.id}`, { description: "Новый из старой вкладки." }), two = (await prod(p.id)).description
    return [a.status === 200 && b.status === 409 && one === "Новый текст из партии." && two === one && (await drafts(p.id)).length === 1, `ответы ${a.status}, ${b.status}; на сайте ${cut(two)}`]
  })
  await step(G3, "статус и скидки, изменённые в другом месте, старая карточка назад не возвращает", async () => {
    const p = take(), save = await openCard(p.id); await set(p.id, "status = 'draft', discountable = false")
    const r = await save({ material: "Хлопок" }), [x] = await sql("select status, discountable, material from product where id = $1", [p.id]), idle = await (await openCard(p.id))({})
    await set(p.id, "status = 'published', discountable = true")
    return [r.status === 200 && x.status === "draft" && x.discountable === false && x.material === "Хлопок" && idle.status === 200, `статус ${x.status}, скидки ${x.discountable ? "включены" : "выключены"}; сохранение без правок — ${idle.status}`]
  })
  await step(G3, "сохранение карточки без правки текста не меняет пустое поле и не создаёт версий", async () => {
    const out = []
    for (const v of [null, ""]) { const p = take(); await set(p.id, "description = $2", v); const c = (await versions(p.id)).length; await saveCard(p.id, { subtitle: "y" }); out.push((await prod(p.id)).description === v && (await versions(p.id)).length === c) }
    return [out.every(Boolean), out.map((x, k) => `${k ? "пустая строка" : "null"}: ${x ? "как было" : "изменилось"}`).join(", ")]
  })

  // Только с Redis: замок держит другой процесс, например упавший посреди записи
  if (process.env.REDIS_LOCAL) {
    const { default: Redis } = await import("ioredis"), redis = new Redis(process.env.REDIS_LOCAL)
    await step(G3, "товар занят дольше ожидания: строка партии не закрывается, карточка не сохраняется молча; освободился — повтор публикует", async () => {
      const p = take(), q = take(), b = await newBatch("Занят", [{ id: p.id, next: "Текст партии." }, { id: q.id, next: "Сосед." }]), save = await openCard(p.id); await approve(b)
      await redis.set(`medusa_lock:product-text:${p.id}`, "другой процесс", "EX", 60)
      const [r, s] = await Promise.all([publish(b), save({ description: "Правка сотрудника." })]), first = r.body.report, same = (await prod(p.id)).description === p.description
      await redis.del(`medusa_lock:product-text:${p.id}`)
      const again = (await publish(b)).body.report
      return [first.errors.length === 1 && first.applied.length === 1 && s.status === 409 && same && again.applied.length === 1 && again.untouched.length === 1 && (await prod(p.id)).description === "Текст партии.", `сначала: ${short(first)} (${first.errors[0]?.reason}); карточка — ${s.status}; повтор: ${short(again)}`]
    })
    redis.disconnect()
  }

  // 4. Возврат одного описания
  const G4 = "4. Возврат описания", restore = (id, version_id, head, fields) => call(BACK, "POST", `${T}/products/${id}/restore`, { version_id, head, fields })
  const prep = async () => {
    const p = take(); await saveCard(p.id, { description: "Неудачное описание." })
    await saveBulk([{ id: p.id, seo_title: "Ручной заголовок", seo_description: "Ручное SEO-описание", specs: "Состав: проверен по бирке" }])
    const v = await versions(p.id); return { p, first: v.at(-1).id, head: v[0].id, meta: (await prod(p.id)).metadata }
  }
  await step(G4, "без выбора возвращается только описание: SEO-заголовок, SEO-описание и характеристики сотрудника на месте", async () => {
    const { p, first, head, meta } = await prep(), r = await restore(p.id, first, head), x = await prod(p.id)
    return [r.status === 200 && x.description === p.description && JSON.stringify(x.metadata) === JSON.stringify(meta), `SEO-заголовок ${cut(x.metadata.seo_title ?? null)}, SEO-описание ${cut(x.metadata.seo_description ?? null)}, характеристики ${cut(x.metadata.old_site_specs ?? null)}`]
  })
  await step(G4, "выбрали описание и SEO-заголовок: вернулись они, SEO-описание и характеристики на месте", async () => {
    const { p, first, head, meta } = await prep(), r = await restore(p.id, first, head, ["description", "seo_title"]), x = await prod(p.id)
    return [r.status === 200 && x.description === p.description && x.metadata.seo_title === p.metadata.seo_title && x.metadata.seo_description === meta.seo_description && x.metadata.old_site_specs === meta.old_site_specs, `изменены: ${(await versions(p.id))[0].fields.join(", ")}`]
  })
  await step(G4, "ничего не выбрано — ничего не меняется", async () => { const { p, first, head } = await prep(), r = await restore(p.id, first, head, []); return [r.status === 409 && (await prod(p.id)).description === "Неудачное описание.", r.status] })
  await step(G4, "откат партии тоже трогает только описание", async () => {
    const p = take(), b = await batchOn(p); await saveBulk([{ id: p.id, seo_title: "Позже партии", specs: "Состав: позже партии" }])
    const r = (await rollback(b)).body.report, x = await prod(p.id)
    return [r.applied.length === 1 && x.description === p.description && x.metadata.seo_title === "Позже партии" && x.metadata.old_site_specs === "Состав: позже партии", short(r)]
  })

  const touched = new Set([...list.map((p) => p.id), stone.id, cap.id]), foreign = changed(before, await texts()).filter((id) => !touched.has(id))
  ok("Итог", "тексты товаров вне сценариев не изменились", foreign.length === 0, `чужих: ${foreign.length}, взято товаров: ${n}`)
  const db1 = diff(db0, await fingerprint()).filter((t) => !["product", "price", "inventory_level", "product_product_brand_brand", "product_category_product", "product_tag", "product_tags", "product_collection"].includes(t))
  ok("Итог", "таблицы, которых сценарии не касались, не изменились", db1.length === 0, db1.join(", "))
  const report = { legacy: LEGACY, seconds: Math.round((Date.now() - t0) / 1000), passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, checks }
  if (REPORT) writeFileSync(REPORT, JSON.stringify(report, null, 1))
  console.log(`\nПрошло ${report.passed}, не прошло ${report.failed}, ${report.seconds} с`)
  process.exitCode = report.failed && !LEGACY ? 1 : 0
} finally {
  await kill("SIGTERM")
  await pool.end()
}
