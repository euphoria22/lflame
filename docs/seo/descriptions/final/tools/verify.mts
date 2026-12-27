import { readFileSync, readdirSync } from "fs"
import { productText, specRows, specLines } from "./code/product-specs.ts"
import { changedFacts, readFacts, factsOf, needsText } from "./code/review.ts"
import { cleanDescription } from "./code/fields.ts"
const J = (f: string) => JSON.parse(readFileSync(f, "utf8"))
const src = new Map(J("../src/src.json").items.map((x: any) => [x.handle, x])) as Map<string, any>, plan = J("plan.json"), raw = J("lines.json"), now = new Map(J(process.argv[2]).map((o: any) => [o.h, o])) as Map<string, any>
const norm = (s: any) => (s ?? "").replace(/\s+/g, " ").trim(), bad: any[] = [], seen = new Set(); let n = 0
// 1. восстановленное поле даёт ровно ту страницу, что сейчас на сайте
let same = 0
for (const [h, s] of src) {
  const t = productText(s.old, raw[h].specs).map(norm), page = now.get(h).desc.split("\n").map(norm).filter(Boolean)
  const rows = specRows(raw[h].specs).map((r) => [norm(r.key), norm(r.value)]), pr = now.get(h).rows, own = pr.slice(pr.length - rows.length)
  if (norm(raw[h].specs) === s.facts.specs && JSON.stringify(rows) === JSON.stringify(rows.length ? own : []) && (JSON.stringify(t) === JSON.stringify(page) || (!t.length && page.length === 1))) same++; else bad.push(["страница", h])
}
console.log("страниц воспроизведено точно:", same, "из", src.size)
// 2. партии
const count: any = {}
for (const f of readdirSync("partii").sort()) {
  const b = J("partii/" + f); let pend = 0, re = 0
  for (const i of b.items) {
    n++; if (seen.has(i.handle)) bad.push(["дважды", i.handle]); seen.add(i.handle)
    const s = src.get(i.handle), p = plan[i.handle], facts = readFacts(i.facts)
    if (!s || !facts || s.old !== i.old || cleanDescription(i.next) !== i.next || i.next !== p.text) bad.push(["строка", i.handle])
    changedFacts(facts!, factsOf(s.facts)).length ? re++ : pend++
    const after = { ...s.facts, title: p.title, color: p.color, specs: p.new }
    if (changedFacts(facts!, factsOf(after)).length) bad.push(["факты после правок", i.handle])
    if (JSON.stringify(productText(i.next, p.new)) !== JSON.stringify([i.next])) bad.push(["лишний абзац", i.handle])
    if (p.group === "A" && (JSON.stringify(specLines(p.raw)) !== JSON.stringify(specLines(p.new)) || productText(i.next, p.raw).length !== 1)) bad.push(["готовый не чист", i.handle])
    if (norm(i.next) === norm(i.old)) bad.push(["без изменений", i.handle])
  }
  console.log(f, b.items.length, "| сейчас примет:", pend, "| остановит до правок:", re)
}
console.log("в партиях", n, "| ждут ответа", Object.values(plan).filter((p: any) => p.group === "C").length, "| ошибки", bad.length, bad.slice(0, 10))
