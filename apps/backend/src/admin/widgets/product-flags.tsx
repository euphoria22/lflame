import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Label, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

type Flags = { preorder: boolean; preorder_sizes?: string[]; no_loyalty: boolean; no_discounts: boolean; preorder_date: string | null; outlet: boolean; outlet_note: string | null; is_new: boolean; new_until?: string | null; pinned: boolean; warmth: string | null }
type Patch = Partial<Omit<Flags, "preorder_sizes">> & { preorder_sizes?: string[] | null }

/** Флажки товара для сайта: предзаказ (с ожидаемой датой поступления), Outlet (с описанием дефекта) и исключение из программы лояльности. */
const ProductFlagsWidget = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const m = product.metadata ?? {}
  const [preorder, setPreorder] = useState(Boolean(m.preorder))
  // Предзаказ по размерам: пусто — все размеры
  const [preSizes, setPreSizes] = useState<string[]>(Array.isArray(m.preorder_sizes) ? (m.preorder_sizes as string[]) : [])
  // Размеры товара: в данных страницы их может не быть — подгружаем отдельно
  const [variants, setVariants] = useState<{ id: string; title: string }[]>(() => (product.variants ?? []).map((v) => ({ id: v.id, title: v.title ?? "" })))
  useEffect(() => {
    if (variants.length) return
    fetch(`/admin/products/${product.id}?fields=variants.id,variants.title,variants.variant_rank`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { product?: { variants?: { id: string; title: string | null; variant_rank?: number | null }[] } }) =>
        setVariants([...(d.product?.variants ?? [])].sort((x, y) => (x.variant_rank ?? 0) - (y.variant_rank ?? 0)).map((v) => ({ id: v.id, title: v.title ?? "" }))))
      .catch(() => null)
  }, [product.id, variants.length])
  const [noLoyalty, setNoLoyalty] = useState(Boolean(m.no_loyalty))
  const [noDiscounts, setNoDiscounts] = useState(product.discountable === false)
  const [date, setDate] = useState(typeof m.preorder_date === "string" ? m.preorder_date : "")
  const [savedDate, setSavedDate] = useState(date)
  const [isNew, setIsNew] = useState(m.is_new === true)
  // До какого дня «Новинка»: 45 дней с отметки, потом снимается сама
  const [newUntil, setNewUntil] = useState<string | null>(m.is_new === true && typeof m.new_since === "string" ? new Date(Date.parse(m.new_since) + 45 * 86_400_000).toISOString().slice(0, 10) : null)
  const [pinned, setPinned] = useState(m.pinned === true)
  const [outlet, setOutlet] = useState(Boolean(m.outlet))
  const [note, setNote] = useState(typeof m.outlet_note === "string" ? m.outlet_note : "")
  const [savedNote, setSavedNote] = useState(note)
  const [warmth, setWarmth] = useState(typeof m.warmth === "string" ? m.warmth : "")
  const [busy, setBusy] = useState(false)

  const save = async (patch: Patch) => {
    setBusy(true)
    try {
      const r = await fetch(`/admin/product-flags/${product.id}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      })
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "Не сохранилось")
      const d = (await r.json()) as Flags
      setPreorder(d.preorder)
      setPreSizes(d.preorder_sizes ?? [])
      setNoLoyalty(d.no_loyalty)
      setNoDiscounts(d.no_discounts)
      setDate(d.preorder_date ?? "")
      setSavedDate(d.preorder_date ?? "")
      setIsNew(d.is_new)
      setNewUntil(d.new_until ?? null)
      setPinned(d.pinned)
      setOutlet(d.outlet)
      setNote(d.outlet_note ?? "")
      setSavedNote(d.outlet_note ?? "")
      setWarmth(d.warmth ?? "")
      toast.success("Сохранено — на сайте обновится в течение минуты")
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">Флажки на сайте</Heading></div>
      <div className="flex flex-col gap-y-5 px-6 py-4">
        <div className="flex items-start gap-3">
          <Switch id="lf-preorder" className="mt-0.5 shrink-0" checked={preorder} disabled={busy} onCheckedChange={(v) => save({ preorder: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-preorder" weight="plus">Предзаказ</Label>
            <Text size="small" className="text-ui-fg-subtle">Товар в пути: продаётся по остатку из МойСклад, как обычно. На сайте — пометка «Предзаказ» и кнопка «Оформить предзаказ».</Text>
            {preorder && variants.length > 1 && (
              <div className="mt-3">
                <Label size="small">Какие размеры под предзаказ</Label>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => save({ preorder_sizes: null })}
                    className={`rounded-full border px-2.5 py-1 text-xs ${!preSizes.length ? "border-ui-fg-base bg-ui-fg-base text-ui-bg-base" : "border-ui-border-base"}`}>Все</button>
                  {variants.map((v) => {
                    const on = preSizes.includes(v.id)
                    // Снять последний отмеченный размер — значит снова «все»
                    const next = on ? preSizes.filter((x) => x !== v.id) : [...preSizes, v.id]
                    return (
                      <button key={v.id} type="button" disabled={busy} onClick={() => save({ preorder_sizes: next.length ? next : null })}
                        className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-ui-fg-base bg-ui-fg-base text-ui-bg-base" : "border-ui-border-base"}`}>{v.title}</button>
                    )
                  })}
                </div>
                <Text size="xsmall" className="mt-1 text-ui-fg-muted">
                  {preSizes.length
                    ? `Под предзаказ: ${variants.filter((v) => preSizes.includes(v.id)).map((v) => v.title).join(", ")}. Остальные размеры продаются как обычно, без пометки.`
                    : "Под предзаказ все размеры. Пришли раньше часть размеров — отметьте только те, что ещё едут."}
                </Text>
              </div>
            )}
            {preorder && (
              <div className="mt-3">
                <Label htmlFor="lf-preorder-date" size="small">Ожидаемая дата поступления</Label>
                <div className="mt-1 flex items-center gap-2">
                  <Input id="lf-preorder-date" type="date" size="small" value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} className="w-40" />
                  {date !== savedDate && <Button size="small" variant="secondary" isLoading={busy} onClick={() => save({ preorder_date: date || null })}>Сохранить</Button>}
                  {date && date === savedDate && <Button size="small" variant="transparent" disabled={busy} onClick={() => save({ preorder_date: null })}>Убрать</Button>}
                </div>
                <Text size="xsmall" className="mt-1 text-ui-fg-muted">На сайте: «Предзаказ · 15 декабря». Пусто — без даты.</Text>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch id="lf-pinned" className="mt-0.5 shrink-0" checked={pinned} disabled={busy} onCheckedChange={(v) => save({ pinned: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-pinned" weight="plus">Закрепить наверху</Label>
            <Text size="small" className="text-ui-fg-subtle">Балл товара в сортировке каталога умножается на 1.5 — он поднимается в своих разделах. Точную позицию задают правила в разделе «Сортировка».</Text>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch id="lf-new" className="mt-0.5 shrink-0" checked={isNew} disabled={busy} onCheckedChange={(v) => save({ is_new: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-new" weight="plus">Новинка</Label>
            <Text size="small" className="text-ui-fg-subtle">
              Товар в разделе «Новинки» и с пометкой New — 45 дней с момента отметки, потом флажок снимается сам, а над списком товаров появится оповещение. Новые поступления из МойСклад попадают в новинки сами на 45 дней.
              {isNew && newUntil && <b className="font-medium text-ui-fg-base"> Новинка до {newUntil.split("-").reverse().join(".")}.</b>}
            </Text>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch id="lf-outlet" className="mt-0.5 shrink-0" checked={outlet} disabled={busy} onCheckedChange={(v) => save({ outlet: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-outlet" weight="plus">Outlet</Label>
            <Text size="small" className="text-ui-fg-subtle">Вещь с небольшим дефектом: попадает в раздел Outlet, на сайте — пометка и описание дефекта. Цену со скидкой задайте в МойСклад, как обычно.</Text>
            {outlet && (
              <div className="mt-3">
                <Label htmlFor="lf-outlet-note" size="small">Что за дефект</Label>
                <Textarea id="lf-outlet-note" className="mt-1" rows={2} maxLength={300} value={note} disabled={busy}
                  placeholder="Например: затяжка на рукаве, не влияет на носку" onChange={(e) => setNote(e.target.value)} />
                {note !== savedNote && <Button size="small" variant="secondary" className="mt-2" isLoading={busy} onClick={() => save({ outlet_note: note.trim() || null })}>Сохранить</Button>}
              </div>
            )}
            <OutletCopy productId={product.id} title={product.title} />
          </div>
        </div>
        <div>
          <Label weight="plus">Утеплённость</Label>
          <Text size="small" className="mb-2 text-ui-fg-subtle">Для сортировки каталога по сезону — верхняя одежда и обувь. Обычно берётся из поля «Утеплённость» товара в МойСклад; здесь — запасной вариант, если в МС поле пустое. Утеплённая куртка зимой выше демисезонной, даже если обе в разделе «Куртки».</Text>
          <Select value={warmth || "none"} disabled={busy} onValueChange={(v) => save({ warmth: v === "none" ? null : v })}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="none">Не указана — по разделу</Select.Item>
              <Select.Item value="warm">Утеплённая</Select.Item>
              <Select.Item value="demi">Демисезон</Select.Item>
              <Select.Item value="light">Лёгкая</Select.Item>
            </Select.Content>
          </Select>
        </div>
        <div className="flex items-start gap-3">
          <Switch id="lf-noloyalty" className="mt-0.5 shrink-0" checked={noLoyalty} disabled={busy} onCheckedChange={(v) => save({ no_loyalty: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-noloyalty" weight="plus">Не действуют скидки Laflamme Club</Label>
            <Text size="small" className="text-ui-fg-subtle">Скидка уровня программы лояльности на этот товар не применяется.</Text>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch id="lf-nodiscounts" className="mt-0.5 shrink-0" checked={noDiscounts} disabled={busy} onCheckedChange={(v) => save({ no_discounts: v })} />
          <div className="min-w-0 flex-1">
            <Label htmlFor="lf-nodiscounts" weight="plus">Без скидок вообще</Label>
            <Text size="small" className="text-ui-fg-subtle">Не действуют акции, промокоды и Laflamme Club — товар продаётся строго по цене на сайте. То же, что «Скидки» в «Редактировать товар».</Text>
          </div>
        </div>
      </div>
    </Container>
  )
}

type Found = { id: string; title: string; handle: string; thumbnail: string | null }

/**
 * Outlet-карточка из обычной: бракованная вещь заведена в МойСклад отдельным товаром — здесь берём с обычной карточки
 * фото, описание и характеристики и ставим отметку Outlet. Фото дефекта догрузите после — они встанут в конец.
 */
function OutletCopy({ productId, title }: { productId: string; title: string }) {
  const [open, setOpen] = useState(false)
  // Поиск по названию без «Outlet», «брак» — обычно находит ту же модель
  const [q, setQ] = useState(() => title.replace(/[\s—–-]*(outlet|аутлет|брак|дефект).*$/i, "").trim())
  const [found, setFound] = useState<Found[]>([])
  const [busy, setBusy] = useState(false)
  const search = async () => {
    if (q.trim().length < 2) return
    const r = await fetch(`/admin/products?q=${encodeURIComponent(q.trim())}&fields=id,title,handle,thumbnail&limit=12`, { credentials: "include" })
    const d = (await r.json().catch(() => ({}))) as { products?: Found[] }
    setFound((d.products ?? []).filter((p) => p.id !== productId))
  }
  const copy = async (p: Found) => {
    if (!window.confirm(`Скопировать фото, описание и характеристики с «${p.title}»? Описание этой карточки заменится, её свои фото останутся в конце.`)) return
    setBusy(true)
    try {
      const r = await fetch(`/admin/product-flags/${productId}/copy`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source_id: p.id }) })
      const d = (await r.json().catch(() => ({}))) as { message?: string; images?: number }
      if (!r.ok) throw new Error(d.message ?? "Не получилось")
      toast.success(`Скопировано: ${d.images ?? 0} фото, описание, характеристики. Отметка Outlet поставлена`)
      setTimeout(() => window.location.reload(), 800)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!open) return <Button size="small" variant="secondary" className="mt-3" onClick={() => { setOpen(true); void search() }}>Скопировать с обычной карточки</Button>
  return (
    <div className="mt-3 rounded-lg border border-ui-border-base p-3">
      <Text size="small" className="text-ui-fg-subtle">Брак заведён в МойСклад отдельным товаром? Возьмём с обычной карточки фото, описание и характеристики. Название, цена и остаток — из МойСклад.</Text>
      <div className="mt-2 flex gap-2">
        <Input size="small" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search() }} placeholder="Название обычной карточки" />
        <Button size="small" variant="secondary" onClick={() => void search()}>Найти</Button>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {found.map((p) => (
          <button key={p.id} type="button" disabled={busy} onClick={() => void copy(p)} className="flex items-center gap-2 rounded-md p-1.5 text-left hover:bg-ui-bg-base-hover disabled:opacity-50">
            {p.thumbnail ? <img src={p.thumbnail} alt="" className="h-10 w-8 shrink-0 rounded object-cover" /> : <span className="h-10 w-8 shrink-0 rounded bg-ui-bg-subtle" />}
            <Text size="small">{p.title}</Text>
          </button>
        ))}
        {!found.length && <Text size="xsmall" className="text-ui-fg-muted">Ничего не нашлось — уточните название</Text>}
      </div>
    </div>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.side.before" })

export default ProductFlagsWidget
