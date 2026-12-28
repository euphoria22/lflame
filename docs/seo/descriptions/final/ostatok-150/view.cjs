const { chromium, devices } = require("playwright"), fs = require("fs"), S = "/tmp/claude-0/s/742780471095/scratchpad/", U = "/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/"
const B = [S + "otdat/1-gotovo-probnaya-20.json", U + "76f9ed43-Laflamme-A-356.json", U + "3f21b378-Laflamme-B-477.json"].flatMap((f) => JSON.parse(fs.readFileSync(f)).items), n = (s) => (s || "").replace(/\s+/g, " ").trim(), k = process.argv[2]
;(async () => {
  const b = await chromium.launch(), c = await b.newContext({ ...(k === "tel" ? { ...devices["iPhone 13"], deviceScaleFactor: 1 } : { viewport: { width: 1440, height: 1000 } }), javaScriptEnabled: false }), q = B.filter((_, j) => j % 3 === +process.argv[3]), bad = [], css = new Map(); let ok = 0
  await c.route("**/*", async (r) => { const t = r.request().resourceType(), u = r.request().url()
    if (t === "document") return r.fulfill({ contentType: "text/html; charset=utf-8", body: fs.readFileSync(S + "final150/after/html/" + u.split("/").pop() + ".html") })
    if (t !== "stylesheet" && t !== "font") return r.abort()
    if (!css.has(u)) css.set(u, r.fetch().then(async (x) => ({ status: x.status(), headers: x.headers(), body: await x.body() })))
    return css.get(u).then((x) => r.fulfill(x)).catch(() => r.abort()) })
  await Promise.all([1, 2].map(async () => { const p = await c.newPage(); let i; while ((i = q.shift())) try {
    await p.goto("https://laflamme.ru/product/" + i.handle, { waitUntil: "load", timeout: 20000 })
    const r = await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => x.querySelector("summary").textContent.trim().startsWith("Описание")), e = d.querySelector("div").children, a = e[0].getBoundingClientRect(), s = getComputedStyle(e[0]); return { open: d.open, t: d.querySelector("div").innerText, n: e.length, l: a.left, r: a.right, h: a.height, vw: document.documentElement.clientWidth, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, clip: e[0].scrollHeight - e[0].clientHeight, wide: e[0].scrollWidth - e[0].clientWidth, fs: parseFloat(s.fontSize), vis: s.visibility } })
    if (r.open && r.n === 1 && n(r.t) === n(i.next) && r.l >= 0 && r.r <= r.vw + 1 && r.h > 15 && r.over <= 0 && r.clip <= 1 && r.wide <= 1 && r.fs >= 12 && r.vis === "visible") ok++; else bad.push([i.handle, { ...r, t: r.t.slice(0, 60) }])
  } catch (e) { bad.push([i.handle, e.message.slice(0, 150)]) } }))
  const why = {}; for (const [, r] of bad) { const w = typeof r === "string" ? r.slice(0, 60) : ["open", "n", "clip", "wide", "over", "l", "r", "h", "vis"].map((x) => x + "=" + (typeof r[x] === "number" ? Math.round(r[x]) : r[x])).join(" "); why[w] = (why[w] || 0) + 1 }; console.log(Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8)); console.log(k, "без замечаний", ok, "из части", B.filter((_, j) => j % 3 === +process.argv[3]).length, "замечания", bad.length, JSON.stringify(bad.slice(0, 1)), "стилей", css.size); await b.close()
})()
