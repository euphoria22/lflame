import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sendMail } from "../../../../../lib/notify/mailer"
import { layout, site } from "../../../../../lib/notify/templates"
import { af, getSettings, PartnerRow, partnerByCode } from "../../../../../lib/affiliate/core"

type Body = { status?: PartnerRow["status"]; rate?: number | null; outlet_rate?: number | null; promo_code?: string | null; code?: string; manager_note?: string | null; name?: string }
const STATUSES = ["pending", "approved", "rejected", "blocked"]
const pct = (v: unknown) => (v === null || v === "" ? null : Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 50 ? Math.round(Number(v) * 100) / 100 : undefined)

/** Изменить партнёра: одобрить (промокод создаётся сам), ставки, промокод, код ссылки, заметка */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const [cur] = (await af(req.scope).listAffiliatePartners({ id })) as unknown as PartnerRow[]
  if (!cur) { res.status(404).json({ message: "Партнёр не найден" }); return }
  const b = req.body ?? {}
  const patch: Record<string, unknown> = {}
  if (b.rate !== undefined) { const v = pct(b.rate); if (v === undefined) { res.status(400).json({ message: "Ставка — от 0 до 50%" }); return } patch.rate = v }
  if (b.outlet_rate !== undefined) { const v = pct(b.outlet_rate); if (v === undefined) { res.status(400).json({ message: "Ставка аутлета — от 0 до 50%" }); return } patch.outlet_rate = v }
  if (b.manager_note !== undefined) patch.manager_note = b.manager_note?.trim().slice(0, 4000) || null
  if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 120)
  if (typeof b.code === "string") {
    const code = b.code.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30)
    if (!code) { res.status(400).json({ message: "Код ссылки — латиница и цифры" }); return }
    const other = await partnerByCode(req.scope, code)
    if (other && other.id !== id) { res.status(400).json({ message: "Такой код ссылки уже занят" }); return }
    patch.code = code
  }
  if (b.promo_code !== undefined) {
    const promo = (b.promo_code ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) || null
    if (promo) {
      const [other] = await af(req.scope).listAffiliatePartners({ promo_code: promo })
      if (other && other.id !== id) { res.status(400).json({ message: "Такой промокод уже занят" }); return }
    }
    patch.promo_code = promo
  }
  if (b.status && STATUSES.includes(b.status) && b.status !== cur.status) {
    patch.status = b.status
    if (b.status === "approved") {
      patch.approved_at = new Date()
      // Промокод по умолчанию: код ссылки + скидка, например IVAN5
      if (!cur.promo_code && patch.promo_code === undefined) {
        const s = await getSettings(req.scope)
        const base = cur.code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 14) || "PARTNER"
        let promo = `${base}${Math.round(s.promo_pct)}`
        for (let i = 2; (await af(req.scope).listAffiliatePartners({ promo_code: promo })).length; i++) promo = `${base}${i}${Math.round(s.promo_pct)}`
        patch.promo_code = promo
      }
    }
  }
  const p = await af(req.scope).updateAffiliatePartners({ id, ...patch })
  if (patch.status === "approved") {
    const url = `${site()}/partner`
    await sendMail({
      to: cur.email,
      subject: "Вы в партнёрской программе Laflamme",
      text: `Здравствуйте, ${cur.name}!\n\nЗаявка одобрена. Ваша ссылка и промокод — в кабинете: ${url}\nВход — по коду на эту почту.`,
      html: layout({
        preheader: "Ссылка, промокод и статистика — в кабинете",
        title: "Заявка одобрена",
        body: `Здравствуйте, ${cur.name}!<br><br>Вы в партнёрской программе Laflamme. Ваша ссылка, промокод и статистика продаж — в кабинете партнёра. Вход — по коду на эту почту.`,
        button: { label: "Открыть кабинет", url },
      }),
    }).catch(() => null)
  }
  res.json({ partner: p })
}
