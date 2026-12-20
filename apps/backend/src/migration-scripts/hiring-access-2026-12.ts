import { MedusaContainer } from "@medusajs/framework"
import { accessSvc } from "../lib/access/guard"
import type { Role } from "../lib/access/sections"

/**
 * Новый раздел «Вакансии» (ТЗ, п. 6.8, 9.3): в сохранённых ролях доступа к нему ещё нет.
 * Бэк-офису — смотреть и менять, остальным ролям — нет доступа. Владелец видит всё и так.
 * Выполняется один раз при `medusa db:migrate`; дальше права меняют в «Команде → Сотрудники и права».
 */
export default async function hiringAccess({ container }: { container: MedusaContainer }) {
  const svc = accessSvc(container)
  const doc = await svc.getDoc<{ roles?: Role[]; users?: Record<string, string> }>("roles")
  if (!doc?.roles?.length) return
  const roles = doc.roles.map((r) => {
    if (r.sections?.hiring) return r
    const backoffice = r.id === "backoffice" || /бэк|бек|back/i.test(r.name)
    return { ...r, sections: { ...r.sections, hiring: backoffice ? "edit" : "none" } }
  })
  await svc.putDoc("roles", { ...doc, roles })
}
