import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Button, Checkbox, Container, FocusModal, Heading, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import { api, Compare, FIELD, Rights, SOURCE, Texts, when } from "../lib/product-texts"

type Version = { id: string; before: Texts | null; after: Texts; fields: string[]; source: string; actor_name: string | null; batch_name: string | null; created_at: string }
type Draft = { id: string; field: string; text: string; actor_name: string | null; updated_at: string }
type Data = { current: Texts; versions: Version[]; drafts: Draft[]; rights: Rights }

/** История текстов товара: версии, «Вернуть» и отложенные варианты из устаревших вкладок (ТЗ, п. 9.12) */
const ProductTextsWidget = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const [d, setD] = useState<Data | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [back, setBack] = useState<{ v: Version; keys: string[]; head: string } | null>(null)
  const { pathname } = useLocation()
  const load = useCallback(() => api<Data>(`/products/${product.id}`).then(setD).catch(() => setD(null)), [product.id])
  // Карточку сохранили или закрыли её форму (там мог появиться отложенный вариант) — обновляем
  useEffect(() => { load() }, [load, product.updated_at, pathname])
  if (!d) return null
  const head = d.versions[0]?.id
  const diff = (v: Version) => Object.keys(FIELD).filter((k) => JSON.stringify(v.after[k] ?? null) !== JSON.stringify(d.current[k] ?? null))

  const run = async (path: string, body: unknown, done: string) => {
    setBusy(true)
    try { await api(`/products/${product.id}${path}`, body); toast.success(done); setBack(null) }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false); load() }
  }
  // По умолчанию — только описание: SEO и характеристики могли поправить позже, их выбирают отдельно
  const choose = (v: Version) => setBack({ v, keys: diff(v).filter((k) => k === "description"), head: head! })

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">История текстов</Heading></div>
      {d.drafts.map((x) => (
        <div key={x.id} className="flex flex-col gap-3 bg-ui-tag-orange-bg px-6 py-4">
          <div>
            <Text size="small" weight="plus">{FIELD[x.field]}: вариант не сохранён на сайт</Text>
            <Text size="xsmall" className="text-ui-fg-subtle">{when(x.updated_at)}{x.actor_name ? ` · ${x.actor_name}` : ""} · текст изменили, пока страница была открыта</Text>
          </div>
          <Compare was={d.current[x.field]} now={x.text} wasLabel="Сейчас на сайте" nowLabel="Отложенный вариант" />
          <div className="flex flex-wrap gap-2">
            {d.rights.edit && <Button size="small" variant="secondary" isLoading={busy} onClick={() => run(`/drafts/${x.id}`, { action: "apply", seen: d.current[x.field] ?? null }, "Вариант сохранён на сайт")}>Поставить этот вариант</Button>}
            <Button size="small" variant="transparent" isLoading={busy} onClick={() => run(`/drafts/${x.id}`, { action: "drop" }, "Вариант убран")}>Убрать</Button>
          </div>
        </div>
      ))}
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
                {keys.length > 0 && d.rights.edit && <Button size="small" variant="secondary" isLoading={busy} onClick={() => choose(v)}>Вернуть</Button>}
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
      <FocusModal open={Boolean(back)} onOpenChange={(o) => { if (!o) setBack(null) }}>
        <FocusModal.Content>
          <FocusModal.Header>
            <Button size="small" isLoading={busy} disabled={!back?.keys.length} onClick={() => back && run("/restore", { version_id: back.v.id, head: back.head, fields: back.keys }, "Возвращено — на сайте обновится в течение минуты")}>
              {back?.keys.length ? `Вернуть: ${back.keys.map((k) => FIELD[k].toLowerCase()).join(", ")}` : "Выберите, что вернуть"}
            </Button>
          </FocusModal.Header>
          <FocusModal.Body className="overflow-y-auto p-6">
            {back && (
              <div className="mx-auto flex max-w-3xl flex-col gap-6">
                <div>
                  <FocusModal.Title asChild><Heading>Что вернуть</Heading></FocusModal.Title>
                  <FocusModal.Description asChild><Text size="small" className="text-ui-fg-subtle">Версия от {when(back.v.created_at)}. Изменятся только отмеченные поля. Возврат запишется в историю, его можно отменить.</Text></FocusModal.Description>
                </div>
                {diff(back.v).map((k) => (
                  <div key={k} className="flex flex-col gap-3 border-t border-ui-border-base pt-4">
                    <label className="flex w-fit cursor-pointer items-center gap-2">
                      <Checkbox checked={back.keys.includes(k)} onCheckedChange={(on) => setBack({ ...back, keys: on === true ? [...back.keys, k] : back.keys.filter((x) => x !== k) })} />
                      <Text size="small" weight="plus">{FIELD[k]}</Text>
                    </label>
                    <Compare was={d.current[k]} now={back.v.after[k]} wasLabel="Сейчас на сайте" nowLabel={back.keys.includes(k) ? "Станет" : "В этой версии (не вернётся)"} />
                  </div>
                ))}
              </div>
            )}
          </FocusModal.Body>
        </FocusModal.Content>
      </FocusModal>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.after" })

export default ProductTextsWidget
