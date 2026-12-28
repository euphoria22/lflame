import assert from "node:assert/strict"
import path from "node:path"
import { beforeEach, test } from "node:test"

import { createJiti } from "jiti"

/** Формы сайта: Medusa получает IP самого покупателя и секрет витрины — лимит у каждого свой (ТЗ, п. 8.3). Medusa — подставная. */
const src = path.resolve(import.meta.dirname, "../..")
const stubs = path.join(import.meta.dirname, "stubs")
const jiti = createJiti(import.meta.url, { alias: { "@": src, "server-only": path.join(stubs, "empty.ts"), "next/headers": path.join(stubs, "headers.ts") } })
process.env.REVALIDATE_SECRET = "secret"

const jar = ((globalThis as { testCookies?: Map<string, string> }).testCookies = new Map<string, string>([["lf_auth", "token"]]))
let sent: { path: string; ip: string | null; secret: string | null }[] = []
globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  const h = new Headers(init.headers)
  sent.push({ path: new URL(url).pathname, ip: h.get("x-client-ip"), secret: h.get("x-form-secret") })
  return new Response("{}", { status: 200 })
}) as typeof fetch
beforeEach(() => { sent = [] })

const forms: [string, string, number, Record<string, unknown>][] = [
  ["account/code", "/store/account/code", 5, { email: "a@example.com" }],
  ["newsletter", "/store/newsletter", 5, { email: "a@example.com" }],
  ["restock", "/store/restock", 10, { email: "a@example.com", variant_id: "variant_1" }],
  ["reviews", "/store/product-reviews", 10, { product_id: "prod_1", rating: 5, text: "Хорошая вещь" }],
  ["vacancy", "/store/job-applications", 10, { vacancy: "prodavec-konsultant", answers: {} }],
]
async function post(form: string, body: Record<string, unknown>, headers: Record<string, string>) {
  const { POST } = await jiti.import<{ POST: (r: unknown) => Promise<Response> }>(path.join(src, `app/api/${form}/route.ts`))
  const { NextRequest } = await jiti.import<typeof import("next/server")>("next/server")
  return (await POST(new NextRequest(`http://shop.test/api/${form}`, { method: "POST", headers, body: JSON.stringify({ ...body, hp: "", ts: Date.now() - 5000 }) }))).status
}

for (const [form, store, limit, body] of forms) {
  test(`${form}: в Medusa уходит IP покупателя вместе с секретом`, async () => {
    assert.ok(jar.has("lf_auth"))
    assert.equal(await post(form, body, { "x-forwarded-for": "91.1.2.3", "x-client-ip": "9.9.9.9" }), 200)
    assert.deepEqual(sent, [{ path: store, ip: "91.1.2.3", secret: "secret" }])
  })

  test(`${form}: один адрес — не больше ${limit}, подмена заголовков не помогает, другой покупатель не затронут`, async () => {
    const tries = []
    for (let i = 0; i < limit + 2; i++) tries.push(await post(form, body, { "x-forwarded-for": `9.9.9.${i}, 91.1.2.4`, "x-real-ip": `9.9.9.${i}`, "x-client-ip": `9.9.9.${i}` }))
    assert.deepEqual(tries, [...Array(limit).fill(200), 429, 429])
    assert.equal(await post(form, body, { "x-forwarded-for": "91.1.2.5" }), 200)
    assert.ok(sent.every((s) => ["91.1.2.4", "91.1.2.5"].includes(s.ip!)))
  })
}
