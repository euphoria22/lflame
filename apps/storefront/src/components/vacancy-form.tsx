"use client"

import { useRef, useState } from "react"

import { useHoneypot } from "./honeypot"
import { STEPS, type Question } from "@/lib/vacancy"

/**
 * Анкета на вакансию (ТЗ, п. 6.8): три шага. Можно приложить резюме — тогда обязательны только контакты,
 * остальные вопросы можно пропустить. Резюме: перетащить мышкой (компьютер) или выбрать файл (телефон).
 */

type Value = string | string[]
const RESUME_MAX = 10 * 1024 * 1024
const ACCEPT = ".pdf,.doc,.docx,.rtf,.odt,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/rtf,application/vnd.oasis.opendocument.text,image/jpeg,image/png"
const OK_EXT = /\.(pdf|docx?|rtf|odt|jpe?g|png)$/i
/** С резюме обязательны только эти поля (как в Medusa: lib/hiring/form.ts) */
const CONTACTS = STEPS[0].questions.map((q) => q.key)

const input = "h-12 w-full rounded-full border border-line bg-background px-5 text-[15px] outline-none focus:border-foreground"
const area = "min-h-[112px] w-full rounded-2xl border border-line bg-background px-5 py-3.5 text-[15px] leading-relaxed outline-none focus:border-foreground"
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`)

function readFile(f: File): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""))
    r.onerror = () => fail(new Error("Не получилось прочитать файл"))
    r.readAsDataURL(f)
  })
}

function check(q: Question, v: Value | undefined, relaxed: boolean): string | null {
  const required = q.required && !(relaxed && !CONTACTS.includes(q.key))
  const empty = Array.isArray(v) ? v.length === 0 : !String(v ?? "").trim()
  if (empty) return required ? "Заполните это поле" : null
  const s = String(v).trim()
  if (q.type === "number") {
    const n = Number(s)
    if (!Number.isInteger(n) || n < 14 || n > 80) return "Укажите возраст числом"
    if (n < 21) return "Мы рассматриваем кандидатов от 21 года"
  }
  if (q.type === "phone") {
    const d = s.replace(/\D/g, "")
    if (!(d.length === 10 || (d.length === 11 && /^[78]/.test(d)))) return "Проверьте номер телефона"
  }
  return null
}

function Field({ q, value, error, relaxed, onChange }: { q: Question; value: Value | undefined; error?: string | null; relaxed: boolean; onChange: (v: Value) => void }) {
  const required = q.required && !(relaxed && !CONTACTS.includes(q.key))
  const id = `vq-${q.key}`
  const label = (
    <label htmlFor={q.type === "choice" || q.type === "multi" ? undefined : id} className="block text-[15px] leading-snug">
      {q.label}{required ? <span className="text-muted"> *</span> : <span className="text-subtle"> — необязательно</span>}
    </label>
  )
  const hint = q.hint ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{q.hint}</p> : null
  let control: React.ReactNode
  if (q.type === "choice" || q.type === "multi") {
    const list = Array.isArray(value) ? value : value ? [value] : []
    const other = q.other && typeof value === "string" && value !== "" && !q.options!.includes(value) ? value : null
    const toggle = (o: string) => {
      if (q.type === "multi") onChange(list.includes(o) ? list.filter((x) => x !== o) : [...list, o])
      else onChange(list.includes(o) ? "" : o)
    }
    control = (
      <div role={q.type === "multi" ? "group" : "radiogroup"} aria-label={q.label} className="mt-3 flex flex-wrap gap-2">
        {q.options!.map((o) => {
          const on = list.includes(o)
          return (
            <button key={o} type="button" role={q.type === "multi" ? "checkbox" : "radio"} aria-checked={on} onClick={() => toggle(o)}
              className={`h-11 touch-manipulation select-none rounded-full border px-5 text-[14px] ${on ? "border-foreground bg-foreground text-background" : "border-line bg-background hover:border-foreground"}`}>
              {o}
            </button>
          )
        })}
        {q.other && (
          <input aria-label={`${q.label}: свой вариант`} placeholder="Свой вариант" value={other ?? ""} maxLength={100}
            onChange={(e) => onChange(e.target.value)} className={`${input} h-11 w-auto min-w-[180px] flex-1`} />
        )}
      </div>
    )
  } else if (q.type === "paragraph") {
    control = <textarea id={id} value={String(value ?? "")} maxLength={q.max} onChange={(e) => onChange(e.target.value)} className={`${area} mt-3`} />
  } else {
    control = (
      <input id={id} value={String(value ?? "")} maxLength={q.max ?? 300} placeholder={q.placeholder} autoComplete={q.autoComplete}
        type={q.type === "phone" ? "tel" : "text"} inputMode={q.type === "number" ? "numeric" : q.type === "phone" ? "tel" : undefined}
        onChange={(e) => onChange(e.target.value)} className={`${input} mt-3`} aria-invalid={!!error} />
    )
  }
  return (
    <div data-field={q.key}>
      {label}
      {hint}
      {control}
      {error && <p className="mt-2 text-[13px] text-[#c0392b]">{error}</p>}
    </div>
  )
}

function Resume({ file, onFile, error }: { file: File | null; onFile: (f: File | null) => void; error: string | null }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-surface px-5 py-4">
        <span aria-hidden className="text-[20px]">📎</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px]">{file.name}</p>
          <p className="text-[13px] text-muted">{size(file.size)} · с резюме можно пропустить вопросы, кроме контактов</p>
        </div>
        <button type="button" onClick={() => onFile(null)} className="shrink-0 text-[13px] text-muted underline underline-offset-4 hover:text-foreground">Убрать</button>
      </div>
    )
  }
  return (
    <div>
      <button type="button" onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f) }}
        className={`flex w-full flex-col items-center gap-1 rounded-2xl border border-dashed px-5 py-7 text-center transition-colors ${over ? "border-foreground bg-surface" : "border-line hover:border-foreground"}`}>
        <span className="text-[15px]">Есть резюме? Приложите его</span>
        <span className="text-[13px] text-muted">
          <span className="hidden md:inline">Перетащите файл сюда или нажмите, чтобы выбрать. </span>
          <span className="md:hidden">Нажмите, чтобы выбрать файл. </span>
          PDF, Word, RTF или фото, до 10 МБ
        </span>
        <span className="mt-1 text-[13px] text-muted">С резюме обязательны только контакты — остальные вопросы можно пропустить</span>
      </button>
      <input ref={ref} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = "" }} />
      {error && <p className="mt-2 text-[13px] text-[#c0392b]">{error}</p>}
    </div>
  )
}

export function VacancyForm({ vacancy }: { vacancy: string }) {
  const bot = useHoneypot()
  const [step, setStep] = useState(0)
  const [values, setValues] = useState<Record<string, Value>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [state, setState] = useState<"idle" | "sending" | "done">("idle")
  const [error, setError] = useState<string | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const relaxed = !!file
  const last = step === STEPS.length - 1

  const pickFile = (f: File | null) => {
    setFileError(null)
    if (!f) { setFile(null); return }
    if (!OK_EXT.test(f.name)) { setFileError("Подойдёт PDF, Word (DOC, DOCX), RTF, ODT или фото (JPG, PNG)"); return }
    if (f.size > RESUME_MAX) { setFileError("Файл больше 10 МБ — сожмите его или пришлите PDF"); return }
    setFile(f)
  }

  const validate = (upTo: number) => {
    const errs: Record<string, string> = {}
    for (const s of STEPS.slice(0, upTo + 1)) for (const q of s.questions) {
      const e = check(q, values[q.key], relaxed)
      if (e) errs[q.key] = e
    }
    setErrors(errs)
    const first = Object.keys(errs)[0]
    if (first) {
      const idx = STEPS.findIndex((s) => s.questions.some((q) => q.key === first))
      if (idx !== step) setStep(idx)
      requestAnimationFrame(() => document.querySelector(`[data-field="${first}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }))
      return false
    }
    return true
  }

  const go = (n: number) => {
    setStep(n)
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
  }

  const submit = async () => {
    setError(null)
    if (!validate(STEPS.length - 1)) return
    if (!consent) { setError("Нужно согласие на обработку персональных данных"); return }
    setState("sending")
    try {
      const answers: Record<string, unknown> = { ...values, consent: true }
      const resume = file ? { name: file.name, data: await readFile(file) } : null
      const r = await fetch("/api/vacancy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ vacancy, answers, resume, ...bot.extra() }) })
      const d = (await r.json().catch(() => ({}))) as { error?: string }
      if (!r.ok) throw new Error(d.error ?? "Не получилось отправить. Попробуйте ещё раз.")
      setState("done")
      requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    } catch (e) {
      setError((e as Error).message)
      setState("idle")
    }
  }

  if (state === "done") {
    return (
      <div ref={top} className="rounded-3xl bg-surface px-6 py-10 text-center md:px-10" role="status">
        <p className="text-[24px] tracking-tight">Спасибо! Анкета отправлена</p>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-muted">Мы посмотрим её и свяжемся с вами в Telegram или по телефону в течение 2–3 дней.</p>
      </div>
    )
  }

  const consentBox = (
    <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-relaxed">
      <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-foreground" />
      <span>
        Я согласен(а) на обработку моих персональных данных для рассмотрения моей кандидатуры в соответствии с{" "}
        <a href="/privacy" target="_blank" className="underline underline-offset-4">политикой конфиденциальности</a>
      </span>
    </label>
  )
  const sendButton = (label: string) => (
    <button type="button" onClick={submit} disabled={state === "sending"}
      className="h-12 rounded-full bg-foreground px-8 text-[15px] text-background disabled:opacity-60">
      {state === "sending" ? "Отправляем…" : label}
    </button>
  )

  return (
    <div ref={top} className="relative scroll-mt-24 touch-manipulation">
      {bot.field}
      <div className="flex items-center gap-2" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <button key={s.title} type="button" onClick={() => { if (i < step || validate(i - 1)) go(i) }}
            className="flex min-w-0 flex-1 flex-col gap-2 text-left">
            <span className={`h-1 rounded-full ${i <= step ? "bg-foreground" : "bg-line"}`} />
            <span className={`tag-font truncate text-[11px] uppercase ${i === step ? "text-foreground" : "text-muted"}`}>{i + 1}. {s.title}</span>
          </button>
        ))}
      </div>

      {step === 0 && <div className="mt-8"><Resume file={file} onFile={pickFile} error={fileError} /></div>}

      <div className="mt-8 flex flex-col gap-7">
        {STEPS[step].questions.map((q) => (
          <Field key={q.key} q={q} value={values[q.key]} error={errors[q.key]} relaxed={relaxed}
            onChange={(v) => { setValues((p) => ({ ...p, [q.key]: v })); if (errors[q.key]) setErrors((p) => { const n = { ...p }; delete n[q.key]; return n }) }} />
        ))}
      </div>

      <div className="mt-10 flex flex-col gap-5 border-t border-line pt-6">
        {(last || relaxed) && consentBox}
        {error && <p className="text-[14px] text-[#c0392b]" role="alert">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          {step > 0 && (
            <button type="button" onClick={() => go(step - 1)} className="h-12 rounded-full border border-line px-6 text-[15px] hover:border-foreground">Назад</button>
          )}
          {last ? sendButton("Отправить анкету") : (
            <>
              {relaxed && sendButton("Отправить с резюме")}
              <button type="button" onClick={() => { if (validate(step)) go(step + 1) }}
                className={`h-12 rounded-full px-8 text-[15px] ${relaxed ? "border border-line hover:border-foreground" : "bg-foreground text-background"}`}>
                {relaxed ? "Ответить на вопросы" : "Дальше"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
