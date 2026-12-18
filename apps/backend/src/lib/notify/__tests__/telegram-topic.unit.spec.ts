jest.mock("@medusajs/framework", () => ({
  container: { resolve: () => ({ listStores: async () => [{ id: "s", metadata: { telegram_notify: { chat_id: "-100", thread_id: 42, title: "Чат → Оповещения сайт", set_at: "" } } }] }) },
}))
import { sendTelegram } from "../telegram"

describe("оповещения в тему форума", () => {
  const calls: Record<string, unknown>[] = []
  beforeEach(() => {
    calls.length = 0
    process.env.TELEGRAM_BOT_TOKEN = "t"
    process.env.TELEGRAM_CHAT_ID = "-1"
  })
  it("шлёт в выбранную тему", async () => {
    global.fetch = jest.fn(async (_u, init) => { calls.push(JSON.parse(String((init as RequestInit).body))); return new Response("{}", { status: 200 }) }) as typeof fetch
    await sendTelegram("Новый заказ", { info: () => {}, warn: () => {} })
    expect(calls[0]).toMatchObject({ chat_id: "-100", message_thread_id: 42 })
  })
  it("тему удалили — в общий чат", async () => {
    global.fetch = jest.fn(async (_u, init) => {
      const b = JSON.parse(String((init as RequestInit).body)); calls.push(b)
      return b.message_thread_id ? new Response('{"ok":false,"description":"Bad Request: message thread not found"}', { status: 400 }) : new Response("{}", { status: 200 })
    }) as typeof fetch
    await sendTelegram("Новый заказ", { info: () => {}, warn: () => {} })
    expect(calls).toHaveLength(2)
    expect(calls[1].message_thread_id).toBeUndefined()
    expect(calls[1].chat_id).toBe("-100")
  })
})
