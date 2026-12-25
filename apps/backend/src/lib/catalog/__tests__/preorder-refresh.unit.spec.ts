import { createServer, Server } from "http"
import { AddressInfo } from "net"

import { sendTelegram } from "../../notify/telegram"
import { checkPreorderDates } from "../preorder-dates"
import { showsDate } from "../refresh-pages"

jest.mock("../../notify/telegram", () => ({ sendTelegram: jest.fn(async () => undefined) }))

/** Обновление карточек после полуночи: медленный сайт, 503, обрыв связи — и ни одного повторного уведомления (ТЗ, п. 2.3) */
const DATE = "2026-12-31"
const AFTER = Date.parse("2026-12-31T18:01:00Z") // 1 января 00:01 по Омску
const later = (min: number) => AFTER + min * 60_000
const item = (n: number, date: string | null = DATE) => ({ id: `p${n}`, handle: `kurtka-${n}`, title: `Куртка ${n}`, in_stock: true, preorder: false, preorder_sizes: ["XL"], preorder_date: date, sizes: [{ size: "M", in_stock: true }, { size: "XL", in_stock: true }] })
const page = (old: boolean) => `<p>Размер XL ещё едет к нам${old ? `, ожидаем <b data-arrival="${DATE}">31 декабря</b>` : ""}</p><script type="application/ld+json">{"availability":"PreOrder"${old ? `,"availabilityStarts":"${DATE}"` : ""}}</script>`

/** Сайт как у Next: после сброса кэша отдаёт прежнюю страницу, пока новая собирается в фоне */
class Site {
  server!: Server
  buildMs = 0
  resetFails: ("503" | "обрыв")[] = []
  pageFails: ("503" | "обрыв")[] = []
  resets = 0
  opens = 0
  private expired = false
  private pages = new Map<string, "old" | "building" | "new">()
  async start() {
    this.server = createServer((req, res) => {
      const fail = (f?: string) => { if (f === "обрыв") req.socket.destroy(); else if (f) { res.writeHead(503); res.end("нет") } return Boolean(f) }
      if (req.url === "/api/revalidate") {
        this.resets++
        if (fail(this.resetFails.shift())) return
        this.expired = true
        res.end("{}")
        return
      }
      this.opens++
      if (fail(this.pageFails.shift())) return
      const h = req.url!, state = this.pages.get(h) ?? "old"
      if (state === "old" && this.expired) { this.pages.set(h, "building"); setTimeout(() => this.pages.set(h, "new"), this.buildMs) }
      res.end(page(state !== "new"))
    })
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r))
    process.env.STOREFRONT_URL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
    process.env.STOREFRONT_REVALIDATE_SECRET = "s"
  }
  /** Что видит покупатель (вне счётчика попыток) */
  async sees(n: number) { return showsDate(await (await fetch(`${process.env.STOREFRONT_URL}/product/kurtka-${n}`)).text(), DATE) }
  stop() { return new Promise((r) => { this.server.closeAllConnections(); this.server.close(r) }) }
}

function shop() {
  const store = { id: "s", metadata: { other: 1 } as Record<string, any> }
  const warn = jest.fn()
  const container = { resolve: (k: string) => (k === "logger" ? { info: jest.fn(), warn } : { listStores: async () => [structuredClone(store)], updateStores: async (_: string, d: { metadata: Record<string, unknown> }) => { store.metadata = structuredClone(d.metadata) } }) } as never
  return { store, warn, container }
}

describe("Прошедшая дата предзаказа: обновление страниц", () => {
  const env = { ...process.env }
  let site: Site
  // Паузы в тестах короче в 20 раз
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / 20))
  const run = (s: ReturnType<typeof shop>, now: number, items = [item(1), item(2)]) => checkPreorderDates(s.container, { now, wait, load: async () => items })
  beforeEach(async () => { jest.mocked(sendTelegram).mockClear(); site = new Site(); await site.start() })
  afterEach(async () => { await site.stop(); process.env = { ...env } })

  it("медленный ответ: задача ждёт свежую страницу, первый покупатель видит уже её", async () => {
    site.buildMs = 200
    const s = shop()
    expect(await run(s, AFTER)).toEqual({ told: 2, pending: 0 })
    expect([await site.sees(1), await site.sees(2)]).toEqual([false, false])
    expect(site.resets).toBe(1)
    expect(s.warn).not.toHaveBeenCalled()
    expect(s.store.metadata).toMatchObject({ other: 1, preorder_refresh: [], preorder_overdue: { p1: DATE, p2: DATE } })
  })

  it.each(["503", "обрыв"] as const)("однократный сбой сброса (%s) — повтор в том же запуске", async (kind) => {
    site.resetFails = [kind]
    expect(await run(shop(), AFTER)).toEqual({ told: 2, pending: 0 })
    expect(site.resets).toBe(2)
    expect(await site.sees(1)).toBe(false)
  })

  it.each(["503", "обрыв"] as const)("однократный сбой страницы (%s) — повтор только этой страницы", async (kind) => {
    site.pageFails = [kind]
    expect((await run(shop(), AFTER)).pending).toBe(0)
    expect([await site.sees(1), await site.sees(2)]).toEqual([false, false])
  })

  it("сброс недоступен весь запуск: причина в журнале, страницы в очереди, следующий запуск доделывает, уведомление одно", async () => {
    site.resetFails = ["503", "503", "обрыв"]
    const s = shop()
    expect(await run(s, AFTER)).toEqual({ told: 2, pending: 2 })
    expect(site.resets).toBe(3)
    expect(s.warn.mock.calls[0][0]).toMatch(/не убрана с 2 стр.*кэш не сброшен/)
    expect(await site.sees(1)).toBe(true)

    expect(await run(s, later(10))).toEqual({ told: 0, pending: 0 })
    expect([await site.sees(1), await site.sees(2)]).toEqual([false, false])
    // И на следующие сутки — тишина: ни уведомлений, ни запросов к сайту
    const before = [site.resets, site.opens]
    expect(await run(s, later(24 * 60))).toEqual({ told: 0, pending: 0 })
    expect([site.resets, site.opens]).toEqual(before)
    expect(sendTelegram).toHaveBeenCalledTimes(1)
    expect(s.store.metadata.admin_notices).toHaveLength(1)
  })

  it("упорный сбой: число попыток ограничено, дальше — раз в сутки", async () => {
    site.resetFails = Array(200).fill("503")
    const s = shop()
    await run(s, AFTER)
    for (let i = 1; i < 12; i++) await run(s, later(i * 10))
    const n = site.resets
    expect(n).toBe(36)
    await run(s, later(130))
    expect(site.resets).toBe(n)
    await run(s, later(24 * 60))
    expect(site.resets).toBe(n + 3)
    site.resetFails = []
    expect((await run(s, later(48 * 60))).pending).toBe(0)
    expect(sendTelegram).toHaveBeenCalledTimes(1)
  }, 30_000)

  it("размер раскупили и вернули с той же датой — не повторяем; дату сменили и она прошла — сообщаем снова", async () => {
    const s = shop(), sold = { ...item(1), in_stock: false }
    await run(s, AFTER, [item(1)])
    await run(s, later(24 * 60), [sold])
    expect((await run(s, later(48 * 60), [item(1)])).told).toBe(0)
    await run(s, later(72 * 60), [item(1, "2027-01-20")])
    expect((await run(s, Date.parse("2027-01-20T18:01:00Z"), [item(1, "2027-01-20")])).told).toBe(1)
    expect(sendTelegram).toHaveBeenCalledTimes(2)
  })

  it("каталог ночью не ответил — проверка повторяется в следующий запуск", async () => {
    const s = shop()
    await expect(checkPreorderDates(s.container, { now: AFTER, wait, load: async () => { throw new Error("база недоступна") } })).rejects.toThrow("база недоступна")
    expect((await run(s, later(10))).told).toBe(2)
  })

  it("дата в отзыве или описании — не обещание", () => {
    expect(showsDate("<p>Куплено 31 декабря, 2026-12-31</p>", DATE)).toBe(false)
    expect(showsDate(`\\"availabilityStarts\\":\\"${DATE}\\"`, DATE)).toBe(true)
  })
})
