/**
 * Проверка истории и отката описаний на КОПИИ базы (ТЗ, п. 9.12): настоящий сервер, запросы от разных сотрудников, искусственные сбои.
 *   DATABASE_URL=…  JWT_SECRET=…  START="команда запуска сервера" BATCH=batch.json REPORT=report.json node integration-tests/text-history/check.mjs
 * Имя базы должно оканчиваться на _texts или _copy: на рабочей базе скрипт не запускается.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import {
  approve, BACK, call, changed, checks, count, diff, fingerprint, history, kill, newBatch, ok, openCard, others, OWNER, pool, prod, publish, rollback, saveBulk, saveCard, saveSpecs, setApiKey,
  short, sleep, sql, start, T, texts, users, versions, WHO,
} from "./lib.mjs"

const { BATCH, REPORT } = process.env

const t0 = Date.now()
await start()
try {
  const file = JSON.parse(readFileSync(BATCH, "utf8"))
  setApiKey((await call(OWNER, "POST", "/api-keys", { title: "check", type: "secret" })).body.api_key?.token)

  // 1. Исходный снимок
  const [snap] = await sql(`select (select count(*)::int from product where deleted_at is null) p, (select count(*)::int from product_text_version where source = 'snapshot') s,
    (select count(*)::int from product p join product_text_version v on v.product_id = p.id and v.source = 'snapshot' where v.after = lf_product_texts(p.description, p.metadata)) same`)
  ok("Снимок", "нулевая версия есть у каждого товара и совпадает с ним до знака", snap.p === snap.s && snap.p === snap.same, `${snap.same} из ${snap.p}`)
  const texts0 = await texts(), db0 = await fingerprint(), others0 = await others()
  const [price1] = await sql("select id from price order by id limit 1")

  // 2. Правки из карточки и массовой правки
  const pool20 = (await sql("select id, description, metadata from product where id like 'prod_copy%' and length(description) > 100 order by id offset 300 limit 60"))
  const card = pool20[0], bulk = pool20[1], spec = pool20[2]
  await saveCard(card.id, { description: "Правка из карточки." })
  await saveBulk([{ id: bulk.id, description: "Правка из массового редактора.", seo_title: "Новый заголовок" }])
  await saveSpecs(spec.id, "Состав: 100% хлопок")
  await sleep(400)
  const [vc] = await versions(card.id), [vb] = await versions(bulk.id), [vs] = await versions(spec.id)
  ok("Правки", "карточка товара: было и стало, кто, откуда", vc.source === "card" && vc.actor_id === users.backoffice && vc.before.description === card.description && vc.after.description === "Правка из карточки.", `${vc.source}, ${vc.actor_name}`)
  ok("Правки", "массовая правка: два поля одной версией", vb.source === "bulk" && vb.actor_id === users.backoffice && vb.fields.join() === "description,seo_title", vb.fields.join(", "))
  ok("Правки", "характеристики из карточки", vs.source === "card" && vs.fields.join() === "old_site_specs", vs.fields.join(", "))
  const n0 = await count()
  await call(BACK, "POST", `/product-flags/${card.id}`, { pinned: true }); await call(BACK, "POST", `/product-flags/${card.id}`, { pinned: false })
  ok("Правки", "флажок без правки текста версий не создаёт", (await count()) === n0)

  // 3. Возврат одного товара до знака
  const ALL = ["description", "old_site_specs", "seo_title", "seo_description"]
  const restore = (id, v, head, who = BACK, fields = ALL) => call(who, "POST", `${T}/products/${id}/restore`, { version_id: v, head, fields })
  for (const [p, name] of [[card, "описание"], [bulk, "описание и SEO-заголовок (поля раньше не было)"], [spec, "характеристики"]]) {
    const v = await versions(p.id), r = await restore(p.id, v.at(-1).id, v[0].id)
    ok("Возврат товара", `${name} — как в исходном снимке`, r.status === 200 && (await texts()).get(p.id) === texts0.get(p.id))
  }
  const odd = [["пусто (null)", null], ["пустая строка", ""], ["пробелы, переносы, неразрывный пробел, эмодзи", "  Первая строка\n\n\tВторая\u00a0— 50\u202f%  👟 \n"]]
  for (const [i, [name, value]] of odd.entries()) {
    const id = pool20[5 + i].id
    await sql("update product set description = $1 where id = $2", [value, id])
    const before = await versions(id)
    const b = await newBatch(`Крайний случай ${i}`, [{ id, next: "Новый текст партии." }]); await approve(b)
    const p = await publish(b), r = await rollback(b)
    ok("Возврат до знака", `исходное описание: ${name}`, p.body.report?.applied.length === 1 && r.body.report?.applied.length === 1 && (await prod(id)).description === value && (await versions(id)).length === before.length + 2)
    await sql("update product set description = $1 where id = $2", [pool20[5 + i].description, id])
  }
  for (const [name, set] of [["ключа нет", "metadata - 'seo_description'"], ["null", `metadata || '{"seo_description": null}'`], ["пустая строка", `metadata || '{"seo_description": ""}'`]]) {
    const id = pool20[9].id
    await sql(`update product set metadata = ${set} where id = $1`, [id])
    const [was] = await sql("select metadata m, updated_at from product where id = $1", [id]), [v0] = await versions(id)
    await saveBulk([{ id, seo_description: "Временное" }])
    await restore(id, v0.id, (await versions(id))[0].id)
    ok("Возврат до знака", `SEO-описание: ${name}`, JSON.stringify((await prod(id)).metadata) === JSON.stringify(was.m))
  }
  await sql("update product p set metadata = s.m from (select $2::jsonb m) s where p.id = $1", [pool20[9].id, JSON.stringify(pool20[9].metadata)])
  ok("Возврат товара", "все товары снова как в исходном снимке", changed(texts0, await texts()).length === 0)

  // 4. Права
  const one = pool20[12], rb = await newBatch("Права", [{ id: one.id, next: "Проверка прав: этот текст виден только в партии." }])
  const head = async () => (await versions(one.id))[0].id
  const ROUTES = [
    ["партия: создать", "batch", () => ["POST", `${T}/batches`, { name: "", items: [] }]],
    ["партия: править строку", "batch", () => ["POST", `${T}/batches/${rb.id}/items/${rb.items[0].id}`, { next: "" }]],
    ["партия: согласовать", "batch", () => ["POST", `${T}/batches/${rb.id}/approve`, { revision: -1 }]],
    ["партия: опубликовать", "batch", () => ["POST", `${T}/batches/${rb.id}/publish`, { revision: -1 }]],
    ["партия: откатить", "batch", () => ["POST", `${T}/batches/${rb.id}/rollback`, {}]],
    ["товар: вернуть версию", "edit", () => ["POST", `${T}/products/${one.id}/restore`, { version_id: "нет", head: "нет" }]],
    ["товар: опубликовать проверенное", "edit", () => ["POST", `${T}/products/${one.id}/publish`, { description: "Не должно попасть на сайт", head: "нет" }]],
  ]
  const may = { владелец: ["batch", "edit"], "бэк-офис (менять)": ["edit"], "фотограф (менять)": ["edit"] }
  const matrix = []
  const n1 = await count()
  for (const who of [...Object.keys(WHO), "API-ключ", "без входа"]) {
    const row = { who }
    for (const [name, need, mk] of ROUTES) {
      const [m, p, b] = mk(), r = await call(who, m, p, b), allowed = (may[who] ?? []).includes(need)
      const denied = r.status === 403 || r.status === 401
      row[name] = denied ? "нет" : "да"
      if (denied === allowed) ok("Права", `${who} → ${name}`, false, r.status)
    }
    matrix.push(row)
  }
  ok("Права", "таблица прав совпала с правилами", !checks.some((c) => c.group === "Права" && !c.pass), `${matrix.length} видов доступа × ${ROUTES.length} действий`)
  ok("Права", "ни один запрос из таблицы не изменил тексты", (await count()) === n1)
  const cardNoRole = await call("без роли", "POST", `/products/${one.id}`, { subtitle: null })
  ok("Права", "общие права админки не изменились: учётная запись без роли по-прежнему открывает карточку", cardNoRole.status === 200, cardNoRole.status)
  const [settings] = await sql("select id, data from salary_doc where key = 'settings'"), [roles] = await sql("select id, data from access_doc where key = 'roles'")
  await sql("update salary_doc set data = $1 where id = $2", [{ ...settings.data, owners: [] }, settings.id])
  const noOwner = [await publish(rb, BACK), await publish(rb, OWNER), await call("без роли", "POST", `${T}/products/${one.id}/publish`, { description: "x", head: await head() })].map((r) => r.status)
  await sql("update salary_doc set data = $1 where id = $2", [settings.data, settings.id])
  ok("Права", "владелец не назначен — партию не публикует никто", noOwner.every((s) => s === 403), noOwner.join(", "))
  const { [users.backoffice]: _, ...rest } = roles.data.users
  await sql("update access_doc set data = $1 where id = $2", [{ ...roles.data, users: rest }, roles.id])
  const removed = await call(BACK, "POST", `${T}/products/${one.id}/publish`, { description: "x", head: await head() })
  await sql("update access_doc set data = $1 where id = $2", [roles.data, roles.id])
  ok("Права", "роль сняли — право пропало сразу, без ожидания", removed.status === 403, removed.status)
  await sql("alter table access_doc rename to access_doc_off")
  const broken = [await publish(rb), await call(BACK, "POST", `${T}/products/${one.id}/publish`, { description: "x", head: await head() })].map((r) => r.status)
  await sql("alter table access_doc_off rename to access_doc")
  ok("Права", "права не прочитались — отказ", broken.every((s) => s === 403), broken.join(", "))

  // 5. Согласование
  const edited = (await call(OWNER, "POST", `${T}/batches/${rb.id}/approve`, { revision: rb.revision })).body.batch
  const e2 = (await call(OWNER, "POST", `${T}/batches/${rb.id}/items/${rb.items[0].id}`, { next: "Текст поправили после согласования.", seen_facts: edited.items[0].now_facts })).body.batch
  ok("Согласование", "без согласования партия не публикуется", (await publish(await newBatch("Без согласования", [{ id: one.id, next: "Нельзя" }]))).status === 409)
  ok("Согласование", "правка после согласования: публикация закрыта, строка помечена", edited.items[0].needs_approval === false && e2.items[0].needs_approval === true && (await publish(e2)).status === 409)
  ok("Согласование", "согласовать старую редакцию нельзя", (await approve({ ...e2, revision: rb.revision })).status === 409)
  ok("Согласование", "после повторного согласования публикуется", (await approve(e2)).status === 200 && (await publish(e2)).body.report.applied.length === 1)
  await rollback(e2)

  // 6. Сбой записи истории
  const f1 = pool20[15], f2 = pool20[16]
  const fb = await newBatch("Сбой истории", [{ id: f1.id, next: "Сбой: не должно записаться." }, { id: f2.id, next: "Сосед: записывается." }]); await approve(fb)
  await sql(`alter table product_text_version add constraint check_fail check (product_id <> '${f1.id}') not valid`)
  const fr = (await publish(fb)).body, cardFail = await saveCard(f1.id, { description: "Карточка при сбое истории" })
  const flagOk = await call(BACK, "POST", `/product-flags/${f1.id}`, { warmth: f1.metadata.warmth ?? null })
  ok("Сбой истории", "партия: товар прежний, сосед записан, ошибка в отчёте", fr.report.errors.length === 1 && fr.report.applied.length === 1 && (await prod(f1.id)).description === f1.description, short(fr.report))
  ok("Сбой истории", "карточка: правка отклонена, текст прежний", cardFail.status >= 400 && (await prod(f1.id)).description === f1.description, cardFail.status)
  ok("Сбой истории", "флажки, цены и остатки от сбоя истории не зависят", flagOk.status === 200)
  await sql("alter table product_text_version drop constraint check_fail")
  const again = (await publish(fb)).body
  ok("Сбой истории", "повторный запуск: только незаконченный товар", again.report.applied.length === 1 && again.report.untouched.length === 1 && again.report.applied[0].id === f1.id, short(again.report))
  await rollback(fb)
  await sql("alter table product disable trigger lf_product_text_history")
  const off = await newBatch("Без триггера", [{ id: f1.id, next: "Без истории нельзя" }]); await approve(off)
  const offR = await publish(off), offOne = await call(BACK, "POST", `${T}/products/${f1.id}/publish`, { description: "Без истории нельзя", head: (await versions(f1.id))[0].id, facts: (await history(f1.id)).facts })
  ok("Сбой истории", "запись истории отключена — партия и отдельный товар не публикуются", offR.status === 400 && offOne.status === 400 && (await prod(f1.id)).description === f1.description, offR.body.message)
  await sql("alter table product enable trigger lf_product_text_history")

  // 7. Одновременная правка
  const c1 = pool20[20]
  const cb = await newBatch("Одновременно", [{ id: c1.id, next: "Текст партии." }]); await approve(cb)
  const cl = await pool.connect()
  await cl.query("begin"); await cl.query("update product set description = 'Сотрудник правит прямо сейчас.' where id = $1", [c1.id])
  const wait = publish(cb); await sleep(600); await cl.query("commit"); cl.release()
  const cr = (await wait).body
  ok("Одновременно", "сотрудник сохраняет во время публикации: его текст остался, товар пропущен", cr.report.skipped.length === 1 && (await prod(c1.id)).description === "Сотрудник правит прямо сейчас.", cr.report.skipped[0]?.reason)
  await sql("update product set description = $1 where id = $2", [c1.description, c1.id])
  const early = await newBatch("Правка до публикации", [{ id: c1.id, next: "Текст партии." }, { id: pool20[21].id, next: "Сосед." }]); await approve(early)
  await saveCard(c1.id, { description: "Сотрудник успел до публикации." })
  const er = (await publish(early)).body.report
  ok("Одновременно", "правка между согласованием и публикацией: товар пропущен, остальные записаны", er.skipped.length === 1 && er.applied.length === 1 && (await prod(c1.id)).description === "Сотрудник успел до публикации.", `${short(er)}; причина: ${er.skipped[0]?.reason}`)
  await rollback(early); await sql("update product set description = $1 where id = $2", [c1.description, c1.id])
  const race = pool20.slice(25, 45), rbs = []
  for (const p of race) { const b = await newBatch(`Гонка ${p.id}`, [{ id: p.id, next: `Партия ${p.id}` }]); await approve(b); rbs.push(b) }
  let lost = 0, first = 0
  for (const [i, p] of race.entries()) {
    const save = await openCard(p.id), mine = `Сотрудник ${p.id}`
    const [r, s] = await Promise.all([publish(rbs[i]), save({ description: mine })])
    const kept = (await sql("select 1 from product_text_draft where product_id = $1 and text = $2", [p.id, mine])).length > 0
    const live = (await prod(p.id)).description
    // Либо сотрудник успел — партия пропустила товар; либо успела партия — сотруднику показан конфликт, его текст отложен
    if (r.body.report.skipped.length) { first++; if (live !== mine || s.status !== 200) lost++ } else if (live !== `Партия ${p.id}` || s.status !== 409 || !kept) lost++
    const back = (await rollback(rbs[i])).body.report
    if (live === mine && ((await prod(p.id)).description !== mine || back.applied.length)) lost++
  }
  ok("Одновременно", "20 гонок «партия и карточка в один момент»: текст сотрудника на сайте или отложен с показом конфликта, не потерян ни разу", lost === 0, `сотрудник успел раньше ${first} раз, партия — ${race.length - first}`)
  for (const p of race) await sql("update product set description = $1 where id = $2", [p.description, p.id])
  const s1 = pool20[46], sv = await versions(s1.id)
  await saveCard(s1.id, { description: "Более поздняя правка." })
  const stale = await restore(s1.id, sv.at(-1).id, sv[0].id)
  ok("Одновременно", "возврат со старой страницы: более поздняя правка не затёрта", stale.status === 409 && (await prod(s1.id)).description === "Более поздняя правка.", stale.body.message)
  await sql("update product set description = $1 where id = $2", [s1.description, s1.id])

  // 8. Первая партия: повторное нажатие, частичный и полный откат
  const before = await texts(), dbBefore = await fingerprint(), nBefore = await count()
  const b1 = await newBatch(file.name, file.items)
  ok("Партия из 11", "черновик собран, на сайте ничего не изменилось", b1.items.length === 11 && b1.items.every((i) => i.status === "pending") && changed(before, await texts()).length === 0)
  await approve(b1)
  const triple = await Promise.all([publish(b1), publish(b1), publish(b1)])
  const total = triple.reduce((n, r) => n + r.body.report.applied.length, 0)
  ok("Партия из 11", "три нажатия «Опубликовать» одновременно: каждый товар записан один раз", total === 11 && (await count()) === nBefore + 11, triple.map((r) => short(r.body.report)).join("; "))
  const live = new Map((await sql("select handle, description from product where id = any($1)", [b1.items.map((i) => i.product_id)])).map((r) => [r.handle, r.description]))
  ok("Партия из 11", "описания на копии совпали с партией до знака", file.items.every((i) => live.get(i.handle) === i.next))
  ok("Партия из 11", "изменились только 11 описаний", changed(before, await texts()).length === 11)
  const mid = diff(dbBefore, await fingerprint())
  ok("Партия из 11", "фото, цены, остатки, флажки, даты предзаказа и другие поля — без изменений", mid.length === 0, mid.join(", ") || `${Object.keys(dbBefore).length} таблиц`)
  const rep = (await publish(b1)).body.report
  ok("Партия из 11", "повторная публикация ничего не меняет", rep.applied.length === 0 && rep.untouched.length === 11 && (await count()) === nBefore + 11, short(rep))
  const it = (h) => b1.items.find((i) => i.handle === h).id, [h1, h2, h3] = file.items.map((i) => i.handle)
  await saveCard(b1.items.find((i) => i.handle === h2).product_id, { description: "Сотрудник поправил после партии." })
  const part = (await rollback(b1, [it(h1), it(h2), it(h3)])).body
  ok("Партия из 11", "частичный откат трёх: два возвращены, поправленный сотрудником пропущен", part.report.applied.length === 2 && part.report.skipped.length === 1, `${short(part.report)}; причина: ${part.report.skipped[0]?.reason}`)
  const full = await Promise.all([rollback(b1), rollback(b1)])
  const fr2 = full.map((r) => r.body.report)
  ok("Партия из 11", "полный откат, два нажатия сразу: оставшиеся 8 возвращены один раз", fr2[0].applied.length + fr2[1].applied.length === 8 && fr2.every((r) => r.skipped.length === 1), fr2.map(short).join("; "))
  const left = changed(before, await texts())
  ok("Партия из 11", "10 товаров вернулись до знака, у одиннадцатого остался текст сотрудника", left.length === 1 && (await prod(h2)).description === "Сотрудник поправил после партии.")
  const after = diff(dbBefore, await fingerprint())
  ok("Партия из 11", "после отката фото, цены, остатки, флажки и другие поля — без изменений", after.length === 0, after.join(", ") || `${Object.keys(dbBefore).length} таблиц`)
  const hv = await versions(b1.items.find((i) => i.handle === h1).product_id)
  ok("Партия из 11", "откат создал новую версию", hv[0].source === "rollback" && hv[1].source === "batch" && hv[0].restored_from === hv[1].id && hv[0].actor_id === users.owner)
  const undo = await restore(hv[0].product_id, hv[1].id, hv[0].id, OWNER)
  ok("Партия из 11", "откат можно отменить", undo.status === 200 && (await prod(h1)).description === file.items[0].next)
  await restore(hv[0].product_id, hv.at(-1).id, (await versions(hv[0].product_id))[0].id, OWNER)
  await sql("update product set description = $1 where handle = $2", [file.items[1].old, h2])

  // 9. Сервер упал посреди публикации
  const b2 = await newBatch("Падение сервера", file.items); await approve(b2)
  const lock = await pool.connect(), sixth = b2.items[5].product_id
  await lock.query("begin"); await lock.query("select 1 from product where id = $1 for update", [sixth])
  const dead = publish(b2).catch(() => null); await sleep(1500)
  await kill("SIGKILL"); await dead; await lock.query("rollback"); lock.release(); await sleep(500)
  const [st] = await sql("select count(*) filter (where status = 'applied')::int a, count(*) filter (where status = 'pending')::int p from product_text_batch_item where batch_id = $1", [b2.id])
  const [cons] = await sql("select count(*)::int n from product_text_batch_item i join product p on p.id = i.product_id where i.batch_id = $1 and (i.status = 'applied') <> (p.description = i.next)", [b2.id])
  ok("Падение сервера", "остановлен на шестом товаре: записанные отмечены, остальные прежние", st.a === 5 && st.p === 6 && cons.n === 0, `записано ${st.a}, осталось ${st.p}`)
  await start()
  const res = (await publish(b2)).body.report
  ok("Падение сервера", "после запуска публикация продолжилась с шестого", res.applied.length === 6 && res.untouched.length === 5 && res.errors.length === 0, short(res))
  ok("Падение сервера", "у каждого товара ровно одна версия этой партии", (await sql("select product_id from product_text_version where batch_id = $1 group by 1 having count(*) = 1", [b2.id])).length === 11)

  // 10. «Нужно описание»
  const queue = async () => (await call(OWNER, "GET", `${T}/queue`)).body.products
  const inQ = async (h) => (await queue()).find((p) => p.handle === h)
  const shortest = [...file.items].sort((a, b) => a.next.length - b.next.length).slice(0, 2)
  const q0 = await Promise.all(file.items.map((i) => inQ(i.handle)))
  ok("Нужно описание", "согласованные 11 текстов в список не вернулись", q0.every((x) => !x), shortest.map((i) => `${i.next.length} знаков`).join(" и "))
  const sp = await prod(shortest[0].handle)
  await call(BACK, "POST", `/product-flags/${sp.id}`, { pinned: true }); await sql("update price set amount = amount + 1 where id = $1", [price1.id])
  ok("Нужно описание", "цена и флажок проверку не снимают", !(await inQ(sp.handle)))
  await call(BACK, "POST", `/product-flags/${sp.id}`, { pinned: sp.metadata.pinned === true })
  await saveSpecs(sp.id, `${sp.metadata.old_site_specs ?? ""}\nСостав: новый состав с бирки`.trim())
  ok("Нужно описание", "изменились характеристики — товар снова в списке с причиной", (await inQ(sp.handle))?.reasons[0]?.includes("характеристики"), (await inQ(sp.handle))?.reasons.join("; "))
  const fresh = pool20[50]
  await sql("update product set description = null where id = $1", [fresh.id])
  const fq = (await queue()).find((p) => p.id === fresh.id)
  ok("Нужно описание", "новый товар без описания сразу в списке", fq?.reasons[0] === "Описания нет")
  const one1 = await call(BACK, "POST", `${T}/products/${fresh.id}/publish`, { description: "Короткий проверенный текст.", head: fq.head, facts: fq.facts })
  ok("Нужно описание", "сотрудник с правом «менять» опубликовал проверенный короткий текст — товар ушёл из списка", one1.body.changed === true && !(await queue()).some((p) => p.id === fresh.id), "27 знаков")
  const twice = await call(BACK, "POST", `${T}/products/${fresh.id}/publish`, { description: "Второе нажатие со старой страницы", head: fq.head, facts: fq.facts })
  ok("Нужно описание", "повторное нажатие со старой страницы ничего не меняет", twice.status === 409 && (await prod(fresh.id)).description === "Короткий проверенный текст.")
  await restore(fresh.id, (await versions(fresh.id)).at(-1).id, (await versions(fresh.id))[0].id)
  await rollback(b2)
  await sql("update product set metadata = $1 where id = $2", [JSON.stringify(sp.metadata), sp.id]); await sql("update price set amount = amount - 1 where id = $1", [price1.id])

  // 11. Ночная сверка: база правлена в обход истории
  const night = pool20[55]
  await sql("alter table product disable trigger lf_product_text_history")
  await sql("update product set description = 'Правка в обход истории.' where id = $1", [night.id])
  await sql("alter table product enable trigger lf_product_text_history")
  const nNight = await count()
  execFileSync("node", ["../../node_modules/@medusajs/cli/cli.js", "exec", "./integration-tests/text-history/reconcile.ts"], { stdio: "ignore" })
  const [nv] = await versions(night.id)
  ok("Ночная сверка", "правка в обход истории найдена и дописана, товар не изменён", (await count()) === nNight + 1 && nv.source === "check" && nv.before.description === night.description && (await prod(night.id)).description === "Правка в обход истории.")
  execFileSync("node", ["../../node_modules/@medusajs/cli/cli.js", "exec", "./integration-tests/text-history/reconcile.ts"], { stdio: "ignore" })
  ok("Ночная сверка", "повторный запуск ничего не добавляет", (await count()) === nNight + 1)
  await restore(night.id, (await versions(night.id)).at(-1).id, nv.id)

  // Итог: база как в начале
  const texts1 = await texts(), db1 = await fingerprint()
  ok("Итог", "после всех проверок и откатов тексты всех товаров совпали с исходным снимком", changed(texts0, texts1).length === 0, `${texts1.size} товаров`)
  // Кнопка «Флажки на сайте» (существующая) сама дополняет флажки и теги товара. Её нажимали только у этих трёх-четырёх товаров
  const clicked = new Set([card.id, spec.id, f1.id, sp.id]), foreign = changed(others0, await others()).filter((id) => !clicked.has(id))
  ok("Итог", "флажки и другие поля изменились только у товаров, где проверка нажимала «Флажки»", foreign.length === 0, `чужих товаров: ${foreign.length}`)
  const rest1 = diff(db0, db1).filter((t) => !["api_key", "product", "product_collection", "product_tag", "product_tags"].includes(t))
  ok("Итог", "цены, остатки, фото, размеры и остальные таблицы не изменились", rest1.length === 0, rest1.join(", ") || `${Object.keys(db0).length - 5} таблиц`)

  const report = { at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, checks, matrix, sample: { publish: triple.find((r) => r.body.report.applied.length)?.body.report, partial: part.report, full: fr2 }, sha: createHash("md5").update(JSON.stringify(file)).digest("hex") }
  if (REPORT) writeFileSync(REPORT, JSON.stringify(report, null, 1))
  console.log(`\nПрошло ${report.passed}, не прошло ${report.failed}, ${report.seconds} с`)
  process.exitCode = report.failed ? 1 : 0
} finally {
  await kill("SIGTERM")
  await pool.end()
}
