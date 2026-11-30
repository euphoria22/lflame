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
 * compact — строкой (в списке заказов), иначе — большая область.
 */
export function FileDrop({ title, hint, file, onFile, compact = false, busy = false }: {
  title: string; hint?: string; file?: { name: string } | null; onFile: (f: File) => void; compact?: boolean; busy?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const take = (f: File | undefined) => {
    if (!f) return
    if (!okType(f)) { setError("Нужен PDF, JPG или PNG"); return }
    if (f.size > MAX) { setError("Файл больше 5 МБ"); return }
    setError(null)
    onFile(f)
  }
  return (
    <div>
      <input ref={input} type="file" accept={FILE_ACCEPT} className="hidden" onChange={(e) => { take(e.target.files?.[0]); e.target.value = "" }} />
      <button
        type="button" disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]) }}
        className={`w-full rounded-xl border border-dashed text-left transition-colors disabled:opacity-50 ${over ? "border-foreground bg-black/[0.04]" : "border-line hover:border-foreground/50"} ${compact ? "px-3 py-2" : "px-4 py-5"}`}
      >
        <span className={`block ${compact ? "text-[12px]" : "text-[14px]"}`}>{file ? `${title}: ${file.name}` : title}</span>
        <span className="block text-[12px] text-muted">
          {busy ? "Загружаем…" : file ? "Перетащите другой файл или нажмите, чтобы заменить" : <><span className="hidden md:inline">Перетащите файл сюда или нажмите, чтобы выбрать</span><span className="md:hidden">Нажмите, чтобы выбрать файл</span>{hint ? ` · ${hint}` : ""}</>}
        </span>
      </button>
      {error && <p className="mt-1 text-[12px] text-sale">{error}</p>}
    </div>
  )
}

/** Чеки к заказу: свои и от магазина — со ссылкой на скачивание */
export function ReceiptList({ orderId, files }: { orderId: string; files: { id: string; by: "partner" | "shop"; name: string }[] }) {
  if (!files.length) return null
  return (
    <ul className="mb-2 space-y-1 text-[12px]">
      {files.map((f) => (
        <li key={f.id}>
          <a href={`/api/b2b/orders/${orderId}/files/${f.id}`} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-muted">
            {f.by === "shop" ? "Чек от Laflamme" : "Ваш чек"}: {f.name}
          </a>
        </li>
      ))}
    </ul>
  )
}

/** Загрузка сразу на сервер (к существующему заказу): чек или накладная */
export function UploadDrop({ url, title, done, compact = true }: { url: string; title: string; done?: string | null; compact?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const send = async (f: File) => {
    setBusy(true); setMsg(null)
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: await readFile(f), name: f.name }) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { error?: string }
    setBusy(false)
    if (!r?.ok) { setMsg(d.error ?? "Не получилось загрузить"); return }
    setMsg("Загружено")
    router.refresh()
  }
  return (
    <div>
      <FileDrop title={title} hint={done ?? undefined} onFile={send} compact={compact} busy={busy} />
      {msg && <p className="mt-1 text-[12px] text-muted">{msg}</p>}
    </div>
  )
}
