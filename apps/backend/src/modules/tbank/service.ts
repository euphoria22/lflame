import { container } from "@medusajs/framework"
import { AbstractPaymentProvider, BigNumber, ContainerRegistrationKeys, MedusaError, PaymentActions } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  PaymentSessionStatus,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { esc, sendTelegram } from "../../lib/notify/telegram"
import { PaymentState, tbankPaymentState } from "../../lib/payments/cart-payment"
import { buildReceipt, buildRefundReceipt, CABINET_KEY, kopecks, ReceiptLine, RefundSource, refundLines, TbankConfig, tbankCall, TbankError, tbankVerify } from "../../lib/payments/tbank-client"

type Options = { terminalKey?: string; password?: string; apiUrl?: string; taxation?: string; notificationUrl?: string }

/** Данные, которые витрина передаёт при создании платёжной сессии. */
type SessionInput = {
  session_id?: string
  success_url?: string
  fail_url?: string
  description?: string
  email?: string
  phone?: string
  receipt?: ReceiptLine[]
  /** Оплачено подарочной картой, ₽ — в чеке зачёт аванса */
  advance?: number
}

const FINAL_OK = new Set(["CONFIRMED"])
const HELD = new Set(["AUTHORIZED"])
const FAILED = new Set(["REJECTED", "AUTH_FAIL", "DEADLINE_EXPIRED", "ATTEMPTS_EXPIRED"])
const CANCELED = new Set(["CANCELED", "REVERSED", "REFUNDED"])

function toSessionStatus(status?: string): PaymentSessionStatus {
  if (!status) return "pending"
  if (FINAL_OK.has(status)) return "captured"
  if (HELD.has(status)) return "authorized"
  if (FAILED.has(status)) return "error"
  if (CANCELED.has(status)) return "canceled"
  return "pending"
}

/**
 * Онлайн-оплата через Т-Кассу (ТЗ, п. 5.4): карта, СБП, T-Pay.
 * Покупатель уходит на платёжную форму Т-Банка (PaymentURL) и возвращается на витрину;
 * статус проверяется запросом GetState и приходит уведомлением на /hooks/payment/tbank_tbank.
 * OrderId в Т-Кассе = id платёжной сессии Medusa — по нему уведомление находит заказ.
 */
class TbankPaymentProviderService extends AbstractPaymentProvider<Options> {
  static identifier = "tbank"

  protected logger: Logger
  protected cfg: TbankConfig & { notificationUrl?: string }

  constructor(container: { logger: Logger }, options: Options) {
    super(container, options)
    this.logger = container.logger
    this.cfg = {
      apiUrl: options.apiUrl || "https://securepay.tinkoff.ru/v2",
      terminalKey: options.terminalKey ?? "",
      password: options.password ?? "",
      taxation: options.taxation || undefined,
      notificationUrl: options.notificationUrl,
    }
  }

  static validateOptions(options: Options) {
    // Без ключей провайдер не ломает запуск: онлайн-оплата просто не предлагается на витрине
    if (options.terminalKey && !options.password) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Т-Касса: задан TBANK_TERMINAL_KEY, но нет TBANK_PASSWORD")
    }
  }

  private ensureConfigured() {
    if (!this.cfg.terminalKey || !this.cfg.password) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Онлайн-оплата не настроена (TBANK_TERMINAL_KEY / TBANK_PASSWORD)")
    }
  }

  private async init(amount: number, input: SessionInput) {
    this.ensureConfigured()
    if (!input.session_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Т-Касса: нет id платёжной сессии")
    const lines = input.receipt ?? []
    const r = await tbankCall(this.cfg, "Init", {
      Amount: kopecks(amount),
      OrderId: input.session_id,
      Description: (input.description ?? "Заказ Laflamme").slice(0, 140),
      SuccessURL: input.success_url,
      FailURL: input.fail_url,
      NotificationURL: this.cfg.notificationUrl,
      Language: "ru",
      DATA: { Email: input.email, Phone: input.phone },
      ...(this.cfg.taxation && lines.length ? { Receipt: buildReceipt(lines, input, this.cfg.taxation, Number(input.advance ?? 0)) } : {}),
    })
    return {
      id: String(r.PaymentId),
      data: { ...input, receipt: undefined, PaymentId: String(r.PaymentId), PaymentURL: r.PaymentURL, Amount: r.Amount, Status: r.Status },
    }
  }

  private async state(data?: Record<string, unknown>) {
    this.ensureConfigured()
    const paymentId = data?.PaymentId
    if (!paymentId) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Т-Касса: нет PaymentId")
    return tbankCall(this.cfg, "GetState", { PaymentId: String(paymentId) })
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const amount = new BigNumber(input.amount).numeric
    const r = await this.init(amount, (input.data ?? {}) as SessionInput)
    return { ...r, status: "pending" }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    // Сумму созданного платежа в Т-Кассе изменить нельзя — создаём новый
    const amount = new BigNumber(input.amount).numeric
    const prev = (input.data ?? {}) as SessionInput & { Amount?: number }
    if (prev.Amount === kopecks(amount) && (input.data as Record<string, unknown>)?.PaymentURL) return { data: input.data, status: "pending" }
    const r = await this.init(amount, prev)
    return { data: r.data, status: "pending" }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const s = await this.state(input.data)
    return { status: toSessionStatus(s.Status), data: { ...input.data, Status: s.Status } }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const s = await this.state(input.data)
    // Двухстадийный терминал: подтверждаем списание. Одностадийный — уже CONFIRMED.
    if (s.Status === "AUTHORIZED") {
      const c = await tbankCall(this.cfg, "Confirm", { PaymentId: String(input.data?.PaymentId) })
      return { data: { ...input.data, Status: c.Status } }
    }
    return { data: { ...input.data, Status: s.Status } }
  }

  /**
   * Возврат. Medusa вызывает его и сама, если после оплаты не удалось создать заказ (откат оформления:
   * «Refunded due to cart completion failure»). Такой автоматический возврат блокируем: деньги остаются у магазина,
   * в Telegram — тревога, корзина остаётся оплаченной, и повторное оформление (уведомление Т-Кассы или возврат покупателя
   * на сайт) создаст заказ. Возвраты по существующим заказам (из админки) проходят как обычно.
   */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    this.ensureConfigured()
    const amount = new BigNumber(input.amount).numeric
    const d = (input.data ?? {}) as SessionInput & { PaymentId?: string; Amount?: number }
    if (await this.paidWithoutOrder(d.session_id)) {
      this.logger.error(`Т-Касса: автоматический возврат платежа ${d.PaymentId} без заказа заблокирован — оплата прошла, заказ не создался`)
      await sendTelegram(
        `🚨 <b>Оплата прошла, а заказ не создался</b>\n` +
        `Сумма: ${amount} ₽ · платёж Т-Кассы ${esc(d.PaymentId ?? "—")}\n` +
        `Покупатель: ${esc(d.email ?? "—")}${d.phone ? `, ${esc(d.phone)}` : ""}\n` +
        `Деньги НЕ возвращены автоматически. Проверьте заказы в админке через пару минут: сайт попробует оформить заказ ещё раз. ` +
        `Если заказа нет — свяжитесь с покупателем: оформите заказ вручную или верните деньги в личном кабинете Т-Кассы.`,
        this.logger
      ).catch(() => null)
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Автоматический возврат оплаты без заказа отключён: магазин свяжется с покупателем")
    }
    const prev = Number((d as { refunded?: number }).refunded ?? 0)
    // Деньги уже вернули в кабинете Т-Кассы — только отметка в заказе (lib/payments/cabinet-refund.ts)
    if (input.context?.idempotency_key?.startsWith(CABINET_KEY)) {
      return { data: { ...input.data, refunded: Math.round((prev + amount) * 100) / 100 } }
    }
    // Полный возврат Т-Касса оформляет по чеку оплаты сама; частичный — только с чеком возврата (ТЗ, п. 4.1)
    const partial = !d.Amount || kopecks(amount) + kopecks(prev) < Number(d.Amount) || prev > 0
    const receipt = this.cfg.taxation && partial ? await this.refundReceipt(d, amount) : undefined
    try {
      const r = await tbankCall(this.cfg, "Cancel", { PaymentId: String(d.PaymentId), Amount: kopecks(amount), ...(receipt ? { Receipt: receipt } : {}) })
      return { data: { ...input.data, Status: r.Status, refunded: Math.round((prev + amount) * 100) / 100 } }
    } catch (e) {
      // Иначе админка показывает «An unknown error occurred» без причины
      this.logger.error(`Т-Касса: возврат ${amount} ₽ по платежу ${d.PaymentId} не прошёл: ${(e as Error).message}`)
      if (e instanceof TbankError) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Возврат не прошёл. ${e.message}`)
      throw e
    }
  }

  /** Чек частичного возврата: позиции заказа на сумму возврата (оформленный возврат товара или подходящие товары). */
  private async refundReceipt(d: SessionInput, amount: number) {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: sessions } = await query.graph({ entity: "payment_session", fields: ["payment_collection_id"], filters: { id: d.session_id } })
    const pc = (sessions[0] as { payment_collection_id?: string } | undefined)?.payment_collection_id
    const { data: links } = pc ? await query.graph({ entity: "order_payment_collection", fields: ["order_id"], filters: { payment_collection_id: pc } }) : { data: [] }
    const orderId = (links[0] as { order_id?: string } | undefined)?.order_id
    if (!orderId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Частичный возврат: не найден заказ этой оплаты. Верните деньги в личном кабинете Т-Кассы.")
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["items.id", "items.title", "items.product_title", "items.variant_title", "items.quantity", "items.total",
        "shipping_methods.total", "returns.status", "returns.created_at", "returns.items.item_id", "returns.items.quantity", "returns.items.received_quantity"],
      filters: { id: orderId },
    })
    type Item = { id: string; title?: string; product_title?: string; variant_title?: string; quantity: unknown; total: unknown }
    type Ret = { status?: string; created_at?: string; items?: { item_id: string; quantity: unknown; received_quantity?: unknown }[] }
    const o = orders[0] as { items?: Item[]; shipping_methods?: { total: unknown }[]; returns?: Ret[] } | undefined
    const price = (i: Item) => Math.round((Number(i.total) / Number(i.quantity)) * 100) / 100
    const name = (i: Item) => [i.product_title ?? i.title, i.variant_title].filter(Boolean).join(", ")
    const items = (o?.items ?? []).filter((i) => Number(i.quantity) > 0)
    const ship = (o?.shipping_methods ?? []).reduce((s, m) => s + Number(m.total ?? 0), 0)
    const lines: RefundSource[] = [
      ...items.map((i) => ({ name: name(i), price: price(i), quantity: Number(i.quantity) })),
      ...(ship > 0 ? [{ name: "Доставка", price: Math.round(ship * 100) / 100, quantity: 1, kind: "service" as const }] : []),
    ]
    const returned = (o?.returns ?? [])
      .filter((r) => r.status !== "canceled")
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map((r) => (r.items ?? []).flatMap((ri) => {
        const i = items.find((x) => x.id === ri.item_id)
        const q = Number(ri.received_quantity) || Number(ri.quantity)
        return i && q > 0 ? [{ name: name(i), price: price(i), quantity: q }] : []
      }))
    const picked = refundLines(amount, lines, returned)
    if (!picked) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED,
        `Для частичного возврата Т-Кассе нужен чек: сумма ${amount} ₽ не совпадает ни с товарами возврата, ни с ценами товаров заказа. ` +
        `Укажите сумму возвращённых товаров (с доставкой или без) или верните деньги в личном кабинете Т-Кассы.`)
    }
    return buildRefundReceipt(picked, d, this.cfg.taxation!)
  }

  /**
   * Оплата не привязана ни к одному заказу — значит, возврат запустил откат оформления, а не сотрудник.
   * Не удалось проверить — считаем, что заказ есть (возвраты из админки не должны ломаться).
   */
  private async paidWithoutOrder(sessionId?: string): Promise<boolean> {
    if (!sessionId) return false
    try {
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: sessions } = await query.graph({ entity: "payment_session", fields: ["payment_collection_id"], filters: { id: sessionId } })
      const pc = (sessions[0] as { payment_collection_id?: string } | undefined)?.payment_collection_id
      if (!pc) return false
      const { data: links } = await query.graph({ entity: "order_payment_collection", fields: ["order_id"], filters: { payment_collection_id: pc } })
      return !links.length
    } catch (e) {
      this.logger.warn(`Т-Касса: не удалось проверить заказ по оплате ${sessionId}: ${(e as Error).message}`)
      return false
    }
  }

  /**
   * Отмена платежа. Medusa вызывает её и при откате оформления заказа: если после оплаты заказ не создался,
   * платёж «отменяется». Списанные деньги (CONFIRMED) так возвращать нельзя — покупатель заплатил, а заказа нет.
   * Поэтому отменяем только незавершённый или удержанный платёж; по списанному — сообщение в Telegram,
   * решение (создать заказ вручную или вернуть деньги) принимает магазин. Возврат по заказу — refundPayment.
   */
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    if (!input.data?.PaymentId || !this.cfg.terminalKey) return { data: input.data }
    const d = input.data as SessionInput & { PaymentId: string; Amount?: number }
    try {
      const s = await this.state(input.data)
      if (s.Status === "CONFIRMED") {
        this.logger.error(`Т-Касса: платёж ${d.PaymentId} оплачен, но заказ не создан — деньги НЕ возвращаем автоматически`)
        await sendTelegram(
          `🚨 <b>Оплата прошла, а заказ не создался</b>\n` +
          `Сумма: ${Number(d.Amount ?? s.Amount ?? 0) / 100} ₽ · платёж Т-Кассы ${esc(d.PaymentId)}\n` +
          `Покупатель: ${esc(d.email ?? "—")}${d.phone ? `, ${esc(d.phone)}` : ""}\n` +
          `Деньги списаны и автоматически не возвращены. Свяжитесь с покупателем: оформите заказ вручную или верните деньги в личном кабинете Т-Кассы.`,
          this.logger
        ).catch(() => null)
        return { data: { ...input.data, Status: s.Status } }
      }
      if (["CANCELED", "REVERSED", "REFUNDED", "REJECTED", "DEADLINE_EXPIRED"].includes(String(s.Status))) return { data: { ...input.data, Status: s.Status } }
      const r = await tbankCall(this.cfg, "Cancel", { PaymentId: String(d.PaymentId) })
      return { data: { ...input.data, Status: r.Status } }
    } catch (e) {
      this.logger.warn(`Т-Касса: отмена платежа ${d.PaymentId} не удалась: ${(e as Error).message}`)
      return { data: input.data }
    }
  }

  /**
   * Medusa удаляет платёжную сессию, когда меняется сумма корзины или создаётся новый платёж. Прежняя форма оплаты
   * при этом оставалась рабочей: по ней можно было заплатить второй раз (ТЗ, п. 4.3) — отменяем неоплаченный платёж.
   * Оплаченный не трогаем: ошибка оставляет сессию в базе, и уведомление Т-Кассы найдёт корзину.
   */
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    const id = input.data?.PaymentId
    if (!id || !this.cfg.terminalKey) return { data: input.data }
    let state: PaymentState
    try {
      state = tbankPaymentState((await this.state(input.data)).Status)
      if (state === "open") await tbankCall(this.cfg, "Cancel", { PaymentId: String(id) })
    } catch (e) {
      this.logger.warn(`Т-Касса: прежний платёж ${id} не отменён: ${(e as Error).message}`)
      return { data: input.data }
    }
    if (state === "paid" || state === "busy") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Т-Касса: платёж ${id} уже оплачен или обрабатывается`)
    return { data: input.data }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const s = await this.state(input.data)
    return { status: toSessionStatus(s.Status), data: { ...input.data, Status: s.Status } }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const s = await this.state(input.data)
    return { data: { ...input.data, Status: s.Status } }
  }

  async getWebhookActionAndData(payload: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> {
    const n = (payload.data ?? {}) as Record<string, unknown>
    if (!this.cfg.password || !tbankVerify(n, this.cfg.password)) {
      this.logger.warn("Т-Касса: уведомление с неверной подписью отклонено")
      return { action: PaymentActions.NOT_SUPPORTED }
    }
    const data = { session_id: String(n.OrderId), amount: new BigNumber(Number(n.Amount ?? 0) / 100) }
    switch (n.Status) {
      case "CONFIRMED":
        return { action: PaymentActions.SUCCESSFUL, data }
      case "AUTHORIZED":
        return { action: PaymentActions.AUTHORIZED, data }
      case "REJECTED":
      case "AUTH_FAIL":
        return { action: PaymentActions.FAILED, data }
      case "CANCELED":
      case "DEADLINE_EXPIRED":
        return { action: PaymentActions.CANCELED, data }
      default:
        return { action: PaymentActions.NOT_SUPPORTED }
    }
  }
}

export default TbankPaymentProviderService
