import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { layout, site } from "../../../../../lib/notify/templates"
import { sendMail } from "../../../../../lib/notify/mailer"
import { ws } from "../../../../../lib/wholesale/core"

type Body = { status?: "pending" | "approved" | "rejected" | "blocked"; manager_note?: string | null; company?: string; inn?: string | null; contact_name?: string; phone?: string; city?: string }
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
