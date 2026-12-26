import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { api, Compare, FIELD, Rights, SOURCE, Texts, when } from "../lib/product-texts"

type Version = { id: string; before: Texts | null; after: Texts; fields: string[]; source: string; actor_name: string | null; batch_name: string | null; created_at: string }
type Data = { current: Texts; versions: Version[]; rights: Rights }

/** История текстов товара: версии и «Вернуть» (ТЗ, п. 9.12) */
const ProductTextsWidget = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const [d, setD] = useState<Data | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const ask = usePrompt()
  const load = useCallback(() => api<Data>(`/products/${product.id}`).then(setD).catch(() => setD(null)), [product.id])
  // Карточку сохранили — история обновляется вместе с ней
  useEffect(() => { load() }, [load, product.updated_at])
  if (!d) return null
  const head = d.versions[0]?.id
  const diff = (v: Version) => Object.keys(FIELD).filter((k) => JSON.stringify(v.after[k] ?? null) !== JSON.stringify(d.current[k] ?? null))

  const restore = async (v: Version) => {
    const keys = diff(v)
    if (!await ask({ title: "Вернуть эту версию?", description: `Изменится: ${keys.map((k) => FIELD[k]).join(", ")}. Цены, фото, остатки и флажки не меняются. Откат запишется в историю — его можно отменить.`, confirmText: "Вернуть", cancelText: "Отмена" })) return
    setBusy(true)
    try { await api(`/products/${product.id}/restore`, { version_id: v.id, head }); toast.success("Возвращено — на сайте обновится в течение минуты") }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false); load() }
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">История текстов</Heading></div>
      {d.versions.slice(0, all ? undefined : 5).map((v) => {
        const keys = diff(v)
        return (
          <div key={v.id} className="flex flex-col gap-3 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="text-left" onClick={() => setOpen(open === v.id ? null : v.id)}>
                <Text size="small" weight="plus">{SOURCE[v.source] ?? v.source}{v.batch_name ? ` «${v.batch_name}»` : ""}</Text>
                <Text size="xsmall" className="text-ui-fg-subtle">{when(v.created_at)}{v.actor_name ? ` · ${v.actor_name}` : ""}{v.before ? ` · ${v.fields.map((k) => FIELD[k] ?? k).join(", ")}` : ""}</Text>
              </button>
              <span className="ml-auto flex items-center gap-2">
                {!keys.length && <Badge size="2xsmall" color="green">Сейчас на сайте</Badge>}
                {keys.length > 0 && d.rights.edit && <Button size="small" variant="secondary" isLoading={busy} onClick={() => restore(v)}>Вернуть</Button>}
              </span>
            </div>
            {open === v.id && (v.before ? v.fields : Object.keys(FIELD).filter((k) => v.after[k])).map((k) => (
              <div key={k} className="flex flex-col gap-1">
                <Text size="xsmall" weight="plus">{FIELD[k] ?? k}</Text>
                <Compare was={v.before ? v.before[k] : v.after[k]} now={v.before ? v.after[k] : d.current[k]} wasLabel={v.before ? "Было" : "В этой версии"} nowLabel={v.before ? "Стало" : "Сейчас"} />
              </div>
            ))}
          </div>
        )
      })}
      {!all && d.versions.length > 5 && <div className="px-6 py-3"><Button size="small" variant="transparent" onClick={() => setAll(true)}>Все версии: {d.versions.length}</Button></div>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.after" })

export default ProductTextsWidget
