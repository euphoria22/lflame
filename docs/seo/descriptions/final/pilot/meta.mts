import { readFileSync, writeFileSync } from "fs"
import { productDescription, productTitle } from "./code/product-meta.ts"
const J = (f: string) => JSON.parse(readFileSync(f, "utf8"))
const N = J("../fin/cat.json"), L = J("../fin/lines.json"), P = J("../fin/plan.json"), S = new Map(J("../src/src.json").items.map((x: any) => [x.handle, x])) as Map<string, any>
const num = (s?: string) => (s ? Number(s.replace(/\D/g, "")) : 0), nb = (s: string) => s.replace(/\s+/g, " ").trim()
let ok = 0; const bad: any[] = [], out: any = {}
for (const o of N) {
  const m = nb(o.meta ?? ""), pr = /, ([\d\s]+) ₽(?: вместо ([\d\s]+) ₽)?\. Доставка/.exec(m), r = new Map(o.rows.slice(0, 5).reverse()) as Map<string, string>, s = S.get(o.h)
  const g = r.get("Для кого")
  const p: any = { title: s.facts.title, brand: s.facts.brand ? { name: s.facts.brand } : null, gender: g === "Женское" ? "women" : g === "Унисекс" ? "unisex" : "men", color_name: r.get("Цвет") ?? null,
    price: num(pr?.[1]), compare_at: num(pr?.[2]) || null, in_stock: !/Нет в наличии/.test(m), preorder: /Предзаказ, оригинал/.test(m), outlet: /Outlet, оригинал/.test(m), description: s.old, specs: L[o.h].specs }
  const was = nb(productDescription(p)); if (was === m) ok++; else bad.push([o.h, m, was])
  const q = P[o.h]; if (!q) continue
  const next = { ...p, description: q.text, title: q.title, color_name: q.color || p.color_name, specs: q.new }
  out[o.h] = { id: q.id, group: q.group, was: m, now: nb(productDescription(next)), own: was !== m, title_was: productTitle(p), title_now: productTitle(next) }
}
console.log("SEO description воспроизведён:", ok, "из", N.length); bad.slice(0, 12).forEach((b) => console.log(b.join("\n  ")))
writeFileSync("meta.json", JSON.stringify(out, null, 1))
const v: any[] = Object.values(out), c = v.filter((x) => x.was !== x.now); console.log("всего", v.length, "изменятся", c.length, "в готовых", c.filter((x) => x.group === "A").length, "title изменится", v.filter((x) => x.title_was !== x.title_now).map((x) => x.id))
