import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MOYSKLAD_MODULE } from "../../../modules/moysklad"
import MoyskladModuleService from "../../../modules/moysklad/service"
import { ROLE_LABEL, SALE_TYPE_LABEL, Settings } from "../../../lib/salary/calc"
import { actorOf, fail, ownerOnly } from "../../../lib/salary/http"
import { loadChannels } from "../../../lib/salary/ms-sales"
import { currentMonth, linkOptions, loadSettings, saveSettings, whoAmI } from "../../../lib/salary/salary"

/** Кто открыл раздел; владельцу — ещё настройки, пользователи админки, люди из «Смен» и каналы МС */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const who = await whoAmI(req.scope, actorOf(req))
  const base = {
    me: who.user_id, owner: who.owner, can_claim: who.can_claim, employee: who.employee ? { id: who.employee.id, name: who.employee.name, role: who.employee.role } : null,
    month: currentMonth(), staff_from: (await loadSettings(req.scope)).staff_from, roles: ROLE_LABEL, sale_types: SALE_TYPE_LABEL,
  }
  if (!who.owner) { res.json(base); return }
  let ms_channels: string[] = []
  let ms_error: string | null = null
  try {
    const ms: MoyskladModuleService = req.scope.resolve(MOYSKLAD_MODULE)
    if (ms.api.isConfigured()) ms_channels = [...(await loadChannels(ms)).values()].sort((a, b) => a.localeCompare(b, "ru"))
  } catch (e) {
    ms_error = (e as Error).message
  }
  res.json({ ...base, settings: await loadSettings(req.scope), ...(await linkOptions(req.scope)), ms_channels, ms_error })
}

export async function POST(req: MedusaRequest<Partial<Settings>>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json({ settings: await saveSettings(req.scope, req.body ?? {}) })
  } catch (e) {
    fail(res, e)
  }
}
