import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { layout, site } from "../../../../../lib/notify/templates"
import { sendMail } from "../../../../../lib/notify/mailer"
import { ws } from "../../../../../lib/wholesale/core"

type Body = {
  status?: "pending" | "approved" | "rejected" | "blocked"; manager_note?: string | null; company?: string; inn?: string | null; contact_name?: string; phone?: string; city?: string
  dropship?: boolean; drop_payment?: "prepay" | "deferred"; drop_days?: number; drop_limit?: number | null; drop_cdek?: boolean; drop_sender?: string | null; ms_channel?: string | null; drop_auto?: boolean; drop_site_deferred?: boolean; sale_enabled?: boolean; deposit_enabled?: boolean; custom_price_enabled?: boolean; custom_price_mode?: "commission" | "discount"; deposit_k?: number; site_no_commission?: boolean; sale_own_enabled?: boolean; deposit_k_high?: number | null; deposit_high_from?: number | null; sale_own_promo?: string | null; terms_template_id?: string | null
}
const STATUSES = ["pending", "approved", "rejected", "blocked"]

/** Изменить партнёра: одобрить, отклонить, закрыть доступ, поправить реквизиты и заметку */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const [cur] = await ws(req.scope).listWholesalePartners({ id })
  if (!cur) { res.status(404).json({ message: "Партнёр не найден" }); return }
  const b = req.body ?? {}
  const patch: Record<string, unknown> = {}
  for (const k of ["company", "contact_name", "phone", "city"] as const) if (typeof b[k] === "string" && b[k]!.trim()) patch[k] = b[k]!.trim().slice(0, 200)
  if (b.inn !== undefined) patch.inn = (b.inn ?? "").replace(/\D/g, "").slice(0, 12) || null
  if (b.manager_note !== undefined) patch.manager_note = b.manager_note?.trim().slice(0, 4000) || null
  // Дропшиппинг: условия для каждого партнёра свои
  if (typeof b.dropship === "boolean") patch.dropship = b.dropship
  if (b.drop_payment === "prepay" || b.drop_payment === "deferred") patch.drop_payment = b.drop_payment
  if (b.drop_days !== undefined) patch.drop_days = Math.max(0, Math.min(365, Math.floor(Number(b.drop_days)) || 0))
  if (b.drop_limit !== undefined) patch.drop_limit = b.drop_limit === null || !(Number(b.drop_limit) > 0) ? null : Math.round(Number(b.drop_limit))
  if (typeof b.drop_cdek === "boolean") patch.drop_cdek = b.drop_cdek
  if (typeof b.drop_auto === "boolean") patch.drop_auto = b.drop_auto
  if (typeof b.drop_site_deferred === "boolean") patch.drop_site_deferred = b.drop_site_deferred
  if (typeof b.sale_enabled === "boolean") patch.sale_enabled = b.sale_enabled
  if (typeof b.deposit_enabled === "boolean") patch.deposit_enabled = b.deposit_enabled
  if (typeof b.custom_price_enabled === "boolean") patch.custom_price_enabled = b.custom_price_enabled
  if (b.custom_price_mode === "commission" || b.custom_price_mode === "discount") patch.custom_price_mode = b.custom_price_mode
  if (typeof b.sale_own_enabled === "boolean") patch.sale_own_enabled = b.sale_own_enabled
  if (b.sale_own_promo !== undefined) patch.sale_own_promo = typeof b.sale_own_promo === "string" && b.sale_own_promo.trim() ? b.sale_own_promo.trim().slice(0, 60) : null
  // План распродажи за месяц: пусто или 0 — без плана
  if (b.deposit_k_high !== undefined) { const k = Number(b.deposit_k_high); patch.deposit_k_high = b.deposit_k_high !== null && Number.isFinite(k) && k > 0 && k <= 20 ? Math.round(k * 100) / 100 : null }
  if (b.deposit_high_from !== undefined) { const v = Number(b.deposit_high_from); patch.deposit_high_from = b.deposit_high_from !== null && Number.isFinite(v) && v > 0 ? Math.round(v) : null }
  if (typeof b.site_no_commission === "boolean") patch.site_no_commission = b.site_no_commission
  if (b.deposit_k !== undefined) { const k = Number(b.deposit_k); if (Number.isFinite(k) && k >= 0 && k <= 20) patch.deposit_k = Math.round(k * 100) / 100 }
  // Условия по брендам: пусто — шаблон по умолчанию, "none" — без условий
  if (b.terms_template_id !== undefined) patch.terms_template_id = b.terms_template_id ? String(b.terms_template_id).slice(0, 60) : null
  if (b.drop_sender !== undefined) patch.drop_sender = b.drop_sender?.trim().slice(0, 120) || null
  if (b.ms_channel !== undefined) patch.ms_channel = b.ms_channel?.trim().slice(0, 120) || null
  if (b.status && STATUSES.includes(b.status) && b.status !== cur.status) {
    patch.status = b.status
    if (b.status === "approved") patch.approved_at = new Date()
  }
  const p = await ws(req.scope).updateWholesalePartners({ id, ...patch })
  // Одобрили — письмо партнёру со ссылкой на оптовый раздел
  if (patch.status === "approved") {
    // Кабинет партнёров — b2b.<домен сайта>
    const url = process.env.B2B_URL || site().replace("://", "://b2b.")
    await sendMail({
      to: cur.email,
      subject: "Доступ к оптовому разделу Laflamme открыт",
      text: `Здравствуйте, ${cur.contact_name}!\n\nЗаявка ${cur.company} одобрена. Оптовые цены и остатки: ${url}\nВход — по коду на эту почту.`,
      html: layout({
        preheader: "Заявка одобрена — оптовые цены и остатки уже доступны",
        title: "Доступ к опту открыт",
        body: `Здравствуйте, ${cur.contact_name}!<br><br>Заявка ${cur.company} одобрена. В оптовом разделе — весь каталог с вашими ценами и остатками по размерам. Вход — по коду на эту почту.`,
        button: { label: "Открыть оптовый раздел", url },
      }),
    }).catch(() => null)
  }
  res.json({ partner: p })
}
