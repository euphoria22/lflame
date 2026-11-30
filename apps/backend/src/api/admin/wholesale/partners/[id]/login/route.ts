import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ws } from "../../../../../../lib/wholesale/core"
import { ACCOUNT_MODULE } from "../../../../../../modules/account"
import AccountModuleService from "../../../../../../modules/account/service"

/** Адрес кабинета b2b: b2b.<адрес магазина> */
function b2bUrl(): string {
  const u = new URL(process.env.STOREFRONT_URL || "http://localhost:8000")
  u.hostname = `b2b.${u.hostname.replace(/^www\./, "")}`
  return u.origin
}

/** Войти в кабинет партнёра: одноразовая ссылка на 5 минут, открывает кабинет от имени владельца */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const [p] = await ws(req.scope).listWholesalePartners({ id })
  if (!p) { res.status(404).json({ message: "Партнёр не найден" }); return }
  const email = String(p.email).toLowerCase()
  const code = await req.scope.resolve<AccountModuleService>(ACCOUNT_MODULE).issueAdminCode(email)
  const who = (req as unknown as { auth_context?: { actor_id?: string } }).auth_context?.actor_id ?? "—"
  req.scope.resolve(ContainerRegistrationKeys.LOGGER).info(`Опт: менеджер ${who} входит в кабинет партнёра ${p.company} (${email})`)
  res.json({ url: `${b2bUrl()}/api/b2b/as?e=${encodeURIComponent(email)}&c=${code}` })
}
