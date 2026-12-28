// только локальный стенд: публикует партии теми же функциями, что кнопки в админке
const fs = require("fs"), path = require("path"), lib = (f) => require(path.join(process.cwd(), "src/lib/product-texts", f + ".js"))
const S = "/tmp/claude-0/s/742780471095/scratchpad/", UP = "/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/", J = (f) => JSON.parse(fs.readFileSync(f))
exports.default = async ({ container: c, args }) => {
  const { createBatch, approveBatch, publishBatch } = lib("batch"), { loadFacts } = lib("product"), { db } = lib("write"), A = { id: "u", name: "Владелец" }, log = [], q = async (s, b) => (await db(c).raw(s, b)).rows
  const ids = new Map((await q("select id, handle from product where deleted_at is null")).map((p) => [p.handle, p.id]))
  const fix = async (d) => { const f = await loadFacts(db(c), d.items.map((i) => ids.get(i.handle)).filter(Boolean)); for (const i of d.items) { const s = f.get(ids.get(i.handle)); if (s) { i.facts.brand = s.brand; i.facts.category = s.category } } return d }
  const pub = async (f) => { const d = await fix(J(f)); let b = await createBatch(c, { name: d.name, items: d.items, actor: A }); const id = b.id ?? b; const { getBatch } = lib("batch"); b = await getBatch(c, id); await approveBatch(c, { batchId: id, revision: b.revision, actor: A }); b = await getBatch(c, id); const r = await publishBatch(c, { batchId: id, revision: b.revision, actor: A }); const rep = r.report ?? r; log.push(`${d.name}: ${rep.applied.length}/${rep.skipped.length}/${rep.errors.length} ` + rep.skipped.slice(0, 3).map((x) => x.title + " — " + x.reason).join("; ")); }
  if (args[0] === "nachalo") {
    const P = J(S + "final150/plan-final.json"); for (const [h, p] of Object.entries(P)) await q("update product set metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('old_site_specs', ?::text) where handle = ?", [p.raw, h])
    for (const i of J(S + 'src/src.json').items) await q("update product set title = ?, metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('color', ?::text) where handle = ?", [i.facts.title, i.facts.color, i.handle])
    for (const f of [S + "otdat/1-gotovo-probnaya-20.json", UP + "76f9ed43-Laflamme-A-356.json", UP + "3f21b378-Laflamme-B-477.json", S + "final150/Laflamme-C-150.json"]) for (const i of J(f).items) await q("update product set description = ? where handle = ? and description is distinct from ?", [i.old, i.handle, i.old])
    for (const f of [S + "otdat/1-gotovo-probnaya-20.json", UP + "76f9ed43-Laflamme-A-356.json", UP + "3f21b378-Laflamme-B-477.json"]) await pub(f)
    // пакет сверяет бренд и категорию рабочего сайта, на стенде они другие
    const plan = J(S + "final150/paket/pravki.json"), f = await loadFacts(db(c), plan.confirm.map((x) => ids.get(x.handle))); for (const x of plan.confirm) { const s = f.get(ids.get(x.handle)); x.facts.brand = s.brand; x.facts.category = s.category }
    fs.writeFileSync(S + "final150/stand/infra/backups/seo/pravki.json", JSON.stringify(plan))
  } else {
    const d = J(S + "final150/Laflamme-C-150.json"), f = await loadFacts(db(c), d.items.map((i) => ids.get(i.handle))); let n = 0
    for (const i of d.items) { const s = f.get(ids.get(i.handle)); if (s.title !== i.facts.title || s.color !== i.facts.color) { if (args[1] === "zabyli" && n++ === 0) { log.push("в МойСклад забыли: " + i.handle); continue } await q("update product set title = ?, metadata = metadata || jsonb_build_object('color', ?::text) where handle = ?", [i.facts.title, i.facts.color, i.handle]) } }
    await pub(S + "final150/Laflamme-C-150.json")
  }
  fs.writeFileSync(S + "final150/stand/shag.txt", log.join("\n") + "\n")
}
