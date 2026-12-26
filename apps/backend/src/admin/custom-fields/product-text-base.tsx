import type { AdminProduct } from "@medusajs/framework/types"
import { Text } from "@medusajs/ui"
import { forwardRef, useEffect, useState } from "react"
import { useParams } from "react-router-dom"
import { z } from "zod"
import { api, Compare } from "../lib/product-texts"

/**
 * Форма карточки Medusa всегда отправляет описание целиком. Вместе с ним уходят значения, с которыми форму открыли:
 * сервер видит, что сотрудник правил на самом деле, и не пишет старое поверх нового (ТЗ, п. 9.12, lib/product-texts/stale.ts).
 * Имя функции обязательно: по нему сборка админки находит поля. Поля не стало — сервер считает вкладку устаревшей и текст не теряет.
 */
const unstable_defineCustomFieldsConfig = <T,>(config: T): T => config

type Draft = { field: string; text: string }

/** Отказ «текст изменили» — сравнение прямо в форме: всплывающее сообщение живёт несколько секунд */
const Hint = forwardRef<HTMLDivElement>((_props, ref) => {
  const { id } = useParams()
  const [conflict, setConflict] = useState<{ now: unknown; mine: string } | null>(null)
  useEffect(() => {
    // Форма Medusa не перехватывает отказ сервера: он доходит сюда вместе с кодом ответа
    const onFail = (e: PromiseRejectionEvent) => {
      if ((e.reason as { status?: number } | undefined)?.status !== 409 || !id) return
      api<{ current: Record<string, unknown>; drafts: Draft[] }>(`/products/${id}`).then((d) => {
        const x = d.drafts.find((y) => y.field === "description")
        if (x) setConflict({ now: d.current.description, mine: x.text })
      }).catch(() => null)
    }
    window.addEventListener("unhandledrejection", onFail)
    return () => window.removeEventListener("unhandledrejection", onFail)
  }, [id])
  if (!conflict) return <div ref={ref}><Text size="small" className="text-ui-fg-subtle">Если описание изменят, пока форма открыта, чужая правка останется на сайте, а ваш вариант сохранится в «Истории текстов».</Text></div>
  return (
    <div ref={ref} className="flex flex-col gap-3 rounded-md border border-ui-tag-orange-border bg-ui-tag-orange-bg p-3">
      <Text size="small" weight="plus">Описание изменили, пока форма была открыта. Форма не сохранена</Text>
      <Compare was={conflict.now} now={conflict.mine} wasLabel="Сейчас на сайте" nowLabel="Ваш вариант (отложен)" />
      <Text size="small">Закройте форму: в блоке «История текстов» можно поставить свой вариант или убрать его.</Text>
    </div>
  )
})
Hint.displayName = "ProductTextBaseHint"

export default unstable_defineCustomFieldsConfig({
  model: "product",
  link: "brand",
  forms: [{
    zone: "edit",
    fields: {
      opened_with: {
        label: "Защита от старых вкладок", component: Hint, validation: z.record(z.string(), z.any()).optional(),
        defaultValue: (p?: AdminProduct) => (p ? { description: p.description ?? "", title: p.title, handle: p.handle, status: p.status, discountable: p.discountable, subtitle: p.subtitle, material: p.material } : undefined),
      },
    },
  }],
})
