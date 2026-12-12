"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"

/** Накладная и чек: PDF, JPG или PNG до 5 МБ */
export const FILE_ACCEPT = "application/pdf,image/jpeg,image/png"
const MAX = 5 * 1024 * 1024

export function readFile(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error("Не получилось прочитать файл"))
    r.readAsDataURL(f)
  })
}

const okType = (f: File) => ["application/pdf", "image/jpeg", "image/png"].includes(f.type)

/**
 * Поле для файла: на компьютере — перетащить файл мышкой, на телефоне — нажать и выбрать.
 * compact — строкой (в списке заказов), иначе — большая область. onFiles — можно выбрать сразу несколько файлов.
 */
export function FileDrop({ title, hint, file, onFile, onFiles, compact = false, busy = false }: {
  title: string; hint?: string; file?: { name: string } | null; onFile?: (f: File) => void; onFiles?: (fs: File[]) => void; compact?: boolean; busy?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const take = (list: FileList | null | undefined) => {
    const all = Array.from(list ?? []).slice(0, onFiles ? 10 : 1)
    if (!all.length) return
    const bad = all.find((f) => !okType(f)) ?? all.find((f) => f.size > MAX)
    if (bad) { setError(`${all.length > 1 ? `${bad.name}: ` : ""}${okType(bad) ? "файл больше 5 МБ" : "нужен PDF, JPG или PNG"}`); return }
    setError(null)
    if (onFiles) onFiles(all)
    else onFile?.(all[0])
  }
  const many = Boolean(onFiles)
  return (
    <div>
      <input ref={input} type="file" accept={FILE_ACCEPT} multiple={many} className="hidden" onChange={(e) => { take(e.target.files); e.target.value = "" }} />
      <button
        type="button" disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
        className={`w-full rounded-xl border border-dashed text-left transition-colors disabled:opacity-50 ${over ? "border-foreground bg-black/[0.04]" : "border-line hover:border-foreground/50"} ${compact ? "px-3 py-2" : "px-4 py-5"}`}
      >
        <span className={`block ${compact ? "text-[12px]" : "text-[14px]"}`}>{file ? `${title}: ${file.name}` : title}</span>
        <span className="block text-[12px] text-muted">
          {busy ? "Загружаем…" : file ? "Перетащите другой файл или нажмите, чтобы заменить" : <><span className="hidden md:inline">{many ? "Перетащите файлы сюда или нажмите, чтобы выбрать — можно несколько" : "Перетащите файл сюда или нажмите, чтобы выбрать"}</span><span className="md:hidden">{many ? "Нажмите, чтобы выбрать — можно несколько" : "Нажмите, чтобы выбрать файл"}</span>{hint ? ` · ${hint}` : ""}</>}
        </span>
      </button>
      {error && <p className="mt-1 text-[12px] text-sale">{error}</p>}
    </div>
  )
}

/** Отправить файл (POST — новый, PUT — замена); ошибка — текстом */
async function sendFile(url: string, f: File, method = "POST"): Promise<string | null> {
  const data = await readFile(f).catch(() => null)
  if (!data) return "Не получилось прочитать файл"
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ data, name: f.name }) }).catch(() => null)
  const d = (await r?.json().catch(() => ({}))) as { error?: string }
  return r?.ok ? null : d.error ?? "Не получилось загрузить"
}

/** Загрузить чеки к уже созданному заказу по одному; вернёт ошибки */
export async function uploadReceipts(orderId: string, files: File[]) {
  const errors: string[] = []
  for (const f of files) { const e = await sendFile(`/api/b2b/orders/${orderId}/receipt`, f); if (e) errors.push(`${f.name}: ${e}`) }
  return errors
}

/**
 * Чеки к заказу: свои и от магазина — со ссылкой на скачивание. Свой чек можно заменить или удалить,
 * пока оплата не подтверждена (editable).
 */
export function ReceiptList({ orderId, files, editable = false }: { orderId: string; files: { id: string; by: "partner" | "shop"; name: string }[]; editable?: boolean }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  if (!files.length) return null
  const url = (fid: string) => `/api/b2b/orders/${orderId}/receipt/${fid}`
  const replace = async (f: File | undefined) => {
    const fid = target
    if (!f || !fid) return
    if (!okType(f)) { setMsg("Нужен PDF, JPG или PNG"); return }
    if (f.size > MAX) { setMsg("Файл больше 5 МБ"); return }
    setBusy(fid); setMsg(null)
    const e = await sendFile(url(fid), f, "PUT")
    setBusy(null)
    setMsg(e ?? "Чек заменён")
    if (!e) router.refresh()
  }
  const remove = async (fid: string, name: string) => {
    if (!window.confirm(`Удалить чек «${name}»?`)) return
    setBusy(fid); setMsg(null)
    const r = await fetch(url(fid), { method: "DELETE" }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { error?: string }
    setBusy(null)
    setMsg(r?.ok ? "Чек удалён" : d.error ?? "Не получилось удалить")
    if (r?.ok) router.refresh()
  }
  return (
    <div className="mb-2">
      <input ref={input} type="file" accept={FILE_ACCEPT} className="hidden" onChange={(e) => { replace(e.target.files?.[0]); e.target.value = "" }} />
      <ul className="space-y-1 text-[12px]">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <a href={`/api/b2b/orders/${orderId}/files/${f.id}`} target="_blank" rel="noreferrer" className="min-w-0 break-all underline underline-offset-4 hover:text-muted">
              {f.by === "shop" ? "Чек от Laflamme" : "Ваш чек"}: {f.name}
            </a>
            {editable && f.by === "partner" && (busy === f.id ? <span className="text-muted">…</span> : (
              <span className="flex gap-3 text-muted">
                <button type="button" disabled={Boolean(busy)} onClick={() => { setTarget(f.id); input.current?.click() }} className="hover:text-foreground">Заменить</button>
                <button type="button" disabled={Boolean(busy)} onClick={() => remove(f.id, f.name)} className="hover:text-sale">Удалить</button>
              </span>
            ))}
          </li>
        ))}
      </ul>
      {msg && <p className="mt-1 text-[12px] text-muted">{msg}</p>}
    </div>
  )
}

/** Загрузка сразу на сервер (к существующему заказу): чек или накладная. multiple — несколько файлов по очереди */
export function UploadDrop({ url, title, done, compact = true, multiple = false }: { url: string; title: string; done?: string | null; compact?: boolean; multiple?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const send = async (fs: File[]) => {
    setBusy(true); setMsg(null)
    const errors: string[] = []
    for (const f of fs) { const e = await sendFile(url, f); if (e) errors.push(fs.length > 1 ? `${f.name}: ${e}` : e) }
    setBusy(false)
    const ok = fs.length - errors.length
    setMsg(errors.length ? `${ok ? `Загружено ${ok} из ${fs.length}. ` : ""}${errors.join("; ")}` : fs.length > 1 ? `Загружено файлов: ${fs.length}` : "Загружено")
    if (ok) router.refresh()
  }
  return (
    <div>
      {multiple
        ? <FileDrop title={title} hint={done ?? undefined} onFiles={send} compact={compact} busy={busy} />
        : <FileDrop title={title} hint={done ?? undefined} onFile={(f) => send([f])} compact={compact} busy={busy} />}
      {msg && <p className="mt-1 text-[12px] text-muted">{msg}</p>}
    </div>
  )
}
