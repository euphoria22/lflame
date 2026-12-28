const { chromium } = require("playwright"), jwt = require("/home/user/lflame/node_modules/jsonwebtoken"), fs = require("fs"), { Client } = require("/home/user/lflame/node_modules/pg")
const U = "http://localhost:9012", UP = "/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/", J = (f) => JSON.parse(fs.readFileSync(f))
;(async () => {
  const db = new Client({ connectionString: "postgres://lf:lf@localhost:5432/ui_texts" }); await db.connect(); const q = async (s, p) => (await db.query(s, p)).rows
  const b = await chromium.launch(), c = await b.newContext({ acceptDownloads: true }), [{ id }] = await q(`select id from "user" where email='owner@test.local'`)
  await c.request.post(U + "/auth/session", { headers: { Authorization: "Bearer " + jwt.sign({ actor_id: id, actor_type: "user", auth_identity_id: "x", app_metadata: { user_id: id } }, "local") } })
  const api = async (m, p, d) => { const r = await c.request.fetch(U + "/admin" + p, { method: m, data: d, timeout: 90000 }); const j = await r.json(); if (!r.ok()) throw new Error(p + " " + JSON.stringify(j).slice(0, 300)); return j }
  const cnt = (it) => it.reduce((a, i) => (a[i.status] = (a[i.status] || 0) + 1, a), {})
  const pub = async (f, go = true) => { let { batch } = await api("POST", "/product-texts/batches", J(f)); console.log(J(f).name, "черновик", cnt(batch.items), batch.items.filter((i) => i.status !== "pending").slice(0, 4).map((i) => i.handle + ": " + i.reason)); if (!go) return; batch = (await api("POST", `/product-texts/batches/${batch.id}/approve`, { revision: batch.revision })).batch; const r = await api("POST", `/product-texts/batches/${batch.id}/publish`, { revision: batch.revision }); console.log("  опубликовано", r.report.applied.length, "пропущено", r.report.skipped.length, "ошибок", r.report.errors.length) }
  // бренд и категория в тестовой базе другие: сверяем их с файлом не будем — подставляем данные тестовой базы
  const src = new Map((await api("GET", "/product-texts/source")).items.map((i) => [i.handle, i.facts])), fix = (f, o) => { const d = J(f); for (const i of d.items || d.confirm) { const s = src.get(i.handle); i.facts.brand = s.brand; i.facts.category = s.category; if (!d.items) continue } fs.writeFileSync(o, JSON.stringify(d)); return o }
  const mode = process.argv[2]
  if (mode === "1") { await pub(fix("../otdat/1-gotovo-probnaya-20.json", "t1.json")); return done() }
  if (mode === "2") {
    // одну карточку сотрудник поправил после подготовки: её пакет обязан не тронуть
    const plan = J("Laflamme-pravki.json"), h = plan.specs[5].handle
    if (!process.argv[3]) await q("update product set metadata = metadata || '{\"old_site_specs\":\"Правка сотрудника: да\"}' where handle=$1", [h])
    const before = await q("select id, to_jsonb(p) j from product p order by id"), pr = await q("select count(*) n, sum(amount) s from price")
    const p = await c.newPage(); let msgs = []; p.on("dialog", async (d) => { msgs.push(d.type() + ": " + d.message()); await d.accept() }); await p.goto(U + "/app/product-texts", { waitUntil: "domcontentloaded" }).catch(() => {}); await p.getByText("Партии").first().waitFor({ timeout: 40000 }).catch(() => console.log("админка не открылась")); await p.waitForTimeout(2500)
    const dl = p.waitForEvent("download", { timeout: 45000 }); dl.catch(() => {}); p.evaluate(fs.readFileSync("Laflamme-kod.js", "utf8")).catch((e) => console.log("код:", e.message))
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.getByText("Выбрать файл Laflamme-pravki.json").click()]); await fc.setFiles(fix("Laflamme-pravki.json", "tp.json"))
    await (await dl).saveAs("tr.json"); await p.waitForTimeout(500); console.log(msgs.join("\n---\n")); const r = J("tr.json")
    console.log("ошибки", r.errors, "история", r.history, "подтверждено", r.confirm, "не тронуто", r.specs.filter((x) => !x.done).map((x) => x.handle + " " + x.state))
    console.log("в отчёте партии", r.batches.map((b) => b.name + " " + b.items.filter((i) => i.status === "applied" && i.version && i.current).length), "исходных", r.source.items.length)
    const after = new Map((await q("select id, to_jsonb(p) j from product p")).map((x) => [x.id, x.j])), ch = {}
    for (const x of before) { const a = x.j, z = after.get(x.id); for (const k in a) { if (k === "metadata") { for (const m of new Set([...Object.keys(a[k] || {}), ...Object.keys(z[k] || {})])) if (JSON.stringify(a[k]?.[m]) !== JSON.stringify(z[k]?.[m])) ch["metadata." + m] = (ch["metadata." + m] || 0) + 1 } else if (JSON.stringify(a[k]) !== JSON.stringify(z[k])) ch[k] = (ch[k] || 0) + 1 } }
    console.log("изменились поля товаров", ch, "цены те же", JSON.stringify(pr) === JSON.stringify(await q("select count(*) n, sum(amount) s from price")))
    console.log("история правок", await q("select source, actor_name, fields, count(*) from product_text_version where created_at > now() - interval '3 minutes' group by 1,2,3"))
    return done()
  }
  // МойСклад: название и цвет приходят синхронизацией; одну правку «забыли»
  const C = J("Laflamme-C-150.json").items; let n = 0
  for (const i of C) { const s = src.get(i.handle); if (s.title !== i.facts.title || s.color !== i.facts.color) { if (n++ === 0) { console.log("забыли в МойСклад:", i.handle); continue } await q("update product set title=$2, metadata = metadata || jsonb_build_object('color',$3::text) where handle=$1", [i.handle, i.facts.title, i.facts.color]) } }
  await pub(fix("Laflamme-C-150.json", "tc.json"))
  const Q = new Set((await api("GET", "/product-texts/queue")).products.map((p) => p.handle)), mine = [...C, ...J("../otdat/1-gotovo-probnaya-20.json").items].map((i) => i.handle)
  console.log("в «Нужно описание» из 170:", mine.filter((h) => Q.has(h)))
  return done()
  async function done() { await b.close(); await db.end() }
})().catch((e) => { console.log("СБОЙ", e.message); process.exit(1) })
