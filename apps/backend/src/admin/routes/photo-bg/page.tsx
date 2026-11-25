import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Photo } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"

/** Фон первого фото товаров: что заменено (с возможностью вернуть оригинал) и что нужно проверить руками */
type Row = { id: string; handle: string; title: string; image: string | null; original: string | null; action: string; reason: string | null; at: string }
type Data = { enabled: boolean; service: string | null; errors: Row[]; errors_total: number; running: boolean; total: number; pending: number; ratio_fixed: number; counts: Record<string, number>; review: Row[]; changed: Row[] }

const ACTION: Record<string, string> = {
  skip: "уже как у фотографа", fit: "старое правило — будет переделано", align: "по сетке, фон фотографа", pad: "дополнено фоном до 3:4", cut: "фон заменён нейросетью", crop: "обрезано до 3:4",
  review: "проверить вручную", kept: "оставлено как есть", reverted: "возвращён оригинал", error: "ошибка",
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, { method: body ? "POST" : "GET", credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((d as { message?: string }).message ?? "Ошибка")
  return d as T
}

const Thumb = ({ src, label }: { src: string | null; label?: string }) => (
  <div className="flex flex-col items-center gap-1">
    <div className="h-32 w-24 overflow-hidden rounded-md border border-ui-border-base bg-ui-bg-subtle">{src && <img src={src} alt="" className="h-full w-full object-contain" />}</div>
    {label && <Text size="xsmall" className="text-ui-fg-subtle">{label}</Text>}
  </div>
)

type Photo = { index: number; url: string; original: string | null; manual: boolean }
type Found = { id: string; title: string; handle: string; photos: Photo[] }

/** Ручная замена фона: найти товар, выбрать фото — нейросеть заменит фон; или вернуть оригинал */
function ManualReplace() {
  const [q, setQ] = useState("")
  const [list, setList] = useState<Found[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const search = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!q.trim()) return
    try { setList((await api<{ products: Found[] }>(`/admin/photo-bg/search?q=${encodeURIComponent(q)}`)).products) } catch (err) { toast.error((err as Error).message) }
  }
  const act = async (p: Found, ph: Photo, action: "force_photo" | "revert_photo") => {
    const key = `${p.id}:${ph.index}`
    setBusy(key)
    try {
      const r = await api<{ photos: Photo[] }>(`/admin/photo-bg/${p.id}`, { action, index: ph.index })
      setList((l) => l?.map((x) => (x.id === p.id ? { ...x, photos: r.photos } : x)) ?? null)
      toast.success(action === "force_photo" ? "Фон заменён" : "Оригинал возвращён")
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(null) }
  }
  return (
    <Container className="p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Заменить фон вручную</Heading>
        <Text size="small" className="text-ui-fg-subtle">Найдите товар и нажмите «Заменить фон» под нужным фото — нейросеть вырежет вещь и поставит на фон #eaeaea. Такие фото проверка по кнопке больше не трогает. На одно фото уходит до минуты.</Text>
        <form onSubmit={search} className="mt-3 flex max-w-xl gap-2">
          <Input placeholder="Название товара, например «Stone Island худи»" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button size="small" type="submit" variant="secondary">Найти</Button>
        </form>
      </div>
      {list && !list.length && <div className="px-6 pb-5"><Text size="small" className="text-ui-fg-muted">Ничего не найдено</Text></div>}
      {list?.map((p) => (
        <div key={p.id} className="border-t border-ui-border-base px-6 py-4">
          <a className="text-sm text-ui-fg-interactive" href={`/app/products/${p.id}`}>{p.title}</a>
          <div className="mt-3 flex flex-wrap gap-4">
            {p.photos.map((ph) => (
              <div key={ph.url} className="flex w-28 flex-col items-center gap-1.5">
                <Thumb src={ph.url} label={ph.original ? "изменено" : `фото ${ph.index + 1}`} />
                <Button size="small" variant="secondary" className="w-full" isLoading={busy === `${p.id}:${ph.index}`} disabled={!!busy} onClick={() => act(p, ph, "force_photo")}>Заменить фон</Button>
                {ph.original && <Button size="small" variant="transparent" className="w-full" disabled={!!busy} onClick={() => act(p, ph, "revert_photo")}>Вернуть</Button>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </Container>
  )
}

const PhotoBgPage = () => {
  const [d, setD] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => { api<Data>("/admin/photo-bg").then(setD).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  // Пока идёт обработка — обновляем каждые 10 секунд
  useEffect(() => {
    if (!d?.running) return
    const t = setInterval(load, 10_000)
    return () => clearInterval(t)
  }, [d?.running, load])

  const act = async (id: string, action: "process" | "force" | "keep" | "revert", ok: string) => {
    setBusy(id)
    try { await api(`/admin/photo-bg/${id}`, { action }); toast.success(ok); load() } catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  const runAll = async () => {
    try { await api("/admin/photo-bg", {}); toast.success("Проверка запущена — страница обновится сама"); setTimeout(load, 1500) } catch (e) { toast.error((e as Error).message) }
  }
  if (!d) return <Container className="p-6"><Text>Загрузка…</Text></Container>
  const changed = (d.counts.cut ?? 0) + (d.counts.fit ?? 0) + (d.counts.align ?? 0) + (d.counts.pad ?? 0) + (d.counts.crop ?? 0)

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div>
            <Heading level="h1">Фон фото</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Все фото товаров, кроме обуви, — как у фотографа: фон #eaeaea, пропорция 3:4. Фото фотографа приводим к общей сетке целиком, фон не вырезаем,
              однотонный фон другого цвета заменяет нейросеть, фото на модели только обрезаются до 3:4. Работает только по кнопке «Проверить сейчас» — сам сервис сайт не нагружает.
            </Text>
          </div>
          <Button size="small" disabled={!!d.service || d.running || !(d.pending + d.errors_total)} onClick={runAll}>{d.running ? "Идёт проверка…" : `Проверить сейчас${d.pending + d.errors_total ? ` (${d.pending + d.errors_total})` : ""}`}</Button>
        </div>
        {d.service && <div className="px-6 py-3"><Text size="small" className="text-ui-fg-error">Сервис обработки фото {d.service}. Пока он не отвечает, товары не трогаем — проверка продолжится сама, когда сервис заработает.</Text></div>}
        <div className="flex flex-wrap gap-6 px-6 py-4 text-sm">
          <span>Товаров: <b>{d.total}</b></span>
          <span>Ждут проверки: <b>{d.pending}</b></span>
          <span>Уже как у фотографа: <b>{d.counts.skip ?? 0}</b></span>
          <span>Первое фото изменено: <b>{changed}</b></span>
          <span>Остальные фото исправлены: <b>{d.ratio_fixed}</b></span>
          <span>Проверить вручную: <b>{d.review.length}</b></span>
        </div>
      </Container>

      <ManualReplace />

      <Container className="p-0">
        <div className="px-6 py-4"><Heading level="h2">Проверить вручную · {d.review.length}</Heading><Text size="small" className="text-ui-fg-subtle">Товар сливается с фоном (например, белое на белом) — автоматически не меняли.</Text></div>
        {!d.review.length && <div className="px-6 pb-5"><Text size="small" className="text-ui-fg-muted">Пусто</Text></div>}
        {d.review.map((r) => (
          <div key={r.id} className="flex items-center gap-4 border-t border-ui-border-base px-6 py-3">
            <Thumb src={r.image} />
            <div className="min-w-0 flex-1">
              <a className="text-sm text-ui-fg-interactive" href={`/app/products/${r.id}`}>{r.title}</a>
              <Text size="small" className="text-ui-fg-subtle">{r.reason ?? ACTION[r.action]}</Text>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="small" variant="secondary" isLoading={busy === r.id} onClick={() => act(r.id, "force", "Фон заменён")}>Заменить фон всё равно</Button>
              <Button size="small" variant="secondary" disabled={busy === r.id} onClick={() => act(r.id, "keep", "Оставлено как есть")}>Оставить как есть</Button>
            </div>
          </div>
        ))}
      </Container>

      {d.errors_total > 0 && (
        <Container className="p-0">
          <div className="px-6 py-4"><Heading level="h2">Не обработались · {d.errors_total}</Heading><Text size="small" className="text-ui-fg-subtle">Сбой связи или хранилища фото — повторим автоматически при следующей проверке. Фото не менялись.</Text></div>
          {d.errors.slice(0, 10).map((r) => (
            <div key={r.id} className="flex items-center gap-4 border-t border-ui-border-base px-6 py-2">
              <a className="min-w-0 flex-1 truncate text-sm text-ui-fg-interactive" href={`/app/products/${r.id}`}>{r.title}</a>
              <Text size="small" className="text-ui-fg-subtle">{r.reason}</Text>
            </div>
          ))}
        </Container>
      )}

      <Container className="p-0">
        <div className="px-6 py-4"><Heading level="h2">Изменённые фото · {d.changed.length}</Heading><Text size="small" className="text-ui-fg-subtle">Слева было, справа стало. Не понравилось — «Вернуть оригинал»: вернутся все фото товара, больше его трогать не будем.</Text></div>
        {d.changed.map((r) => (
          <div key={r.id} className="flex items-center gap-4 border-t border-ui-border-base px-6 py-3">
            <Thumb src={r.original} label="было" />
            <Thumb src={r.image} label="стало" />
            <div className="min-w-0 flex-1">
              <a className="text-sm text-ui-fg-interactive" href={`/app/products/${r.id}`}>{r.title}</a>
              <div><Badge size="2xsmall">{ACTION[r.action]}</Badge></div>
            </div>
            <Button size="small" variant="secondary" isLoading={busy === r.id} onClick={() => act(r.id, "revert", "Оригинал возвращён")}>Вернуть оригинал</Button>
          </div>
        ))}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Фон фото", icon: Photo })

export default PhotoBgPage
