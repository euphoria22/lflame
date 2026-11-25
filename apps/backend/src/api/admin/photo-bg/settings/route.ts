import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { loadSettings, saveSettings, type PhotoBgSettings } from "../../../../lib/photo-bg/settings"

/** Настройки обработки фото + списки категорий и брендов для исключений */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const [settings, cats, brands] = await Promise.all([
    loadSettings(req.scope),
    query.graph({ entity: "product_category", fields: ["handle", "name", "is_active", "is_internal"] }),
    query.graph({ entity: "brand", fields: ["handle", "name"] }).catch(() => ({ data: [] })),
  ])
  res.json({
    settings,
    categories: (cats.data as { handle: string; name: string; is_active: boolean; is_internal: boolean }[])
      .filter((c) => c.is_active && !c.is_internal).map((c) => ({ handle: c.handle, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, "ru")),
    brands: (brands.data as { handle: string; name: string }[]).map((b) => ({ handle: b.handle, name: b.name })).sort((a, b) => a.name.localeCompare(b.name)),
  })
}

/** Сохранить настройки; redo: true — переделать все фото по новым настройкам (по кнопке «Проверить сейчас») */
export async function POST(req: MedusaRequest<Partial<PhotoBgSettings> & { redo?: boolean }>, res: MedusaResponse) {
  const { redo, ...patch } = req.body ?? {}
  delete (patch as { rev?: number }).rev
  res.json({ settings: await saveSettings(req.scope, patch, Boolean(redo)) })
}
