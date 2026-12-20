/**
 * Анкета на вакансию (ТЗ, п. 6.8). Тот же список вопросов — на сайте (apps/storefront/src/lib/vacancy.ts):
 * меняете вопрос — меняйте в обоих местах.
 */

export type Question = {
  key: string
  label: string
  type: "text" | "paragraph" | "number" | "phone" | "choice" | "multi" | "consent"
  required: boolean
  options?: string[]
  /** Можно выбрать «Другое» и вписать своё */
  other?: boolean
  max?: number
}

export const VACANCIES: Record<string, string> = { "prodavec-konsultant": "Продавец-консультант" }

export const QUESTIONS: Question[] = [
  { key: "name", label: "Имя", type: "text", required: true, max: 80 },
  { key: "age", label: "Возраст", type: "number", required: true },
  { key: "phone", label: "Телефон", type: "phone", required: true },
  { key: "telegram", label: "Telegram", type: "text", required: true, max: 64 },
  { key: "social", label: "ВКонтакте или Instagram", type: "text", required: true, max: 300 },

  { key: "experience", label: "Опыт в продажах", type: "choice", required: true, options: ["Нет", "До 1 года", "1–3 года", "Больше 3 лет"] },
  { key: "last_job", label: "Последнее место работы и должность", type: "text", required: false, max: 300 },
  { key: "study", label: "Учёба", type: "choice", required: true, options: ["Не учусь", "Учусь очно", "Учусь заочно или дистанционно"] },
  { key: "schedule", label: "Подходящий график", type: "multi", required: true, options: ["2/2", "5/2", "Подойдёт любой"] },
  { key: "limits", label: "Ограничения по времени", type: "paragraph", required: false, max: 1000 },
  { key: "start", label: "Когда готов(а) выйти", type: "choice", required: true, options: ["Сразу", "Через 1–2 недели", "Через месяц"], other: true },
  { key: "pc", label: "Владение компьютером", type: "choice", required: true, options: ["Уверенно", "На базовом уровне", "Слабо"] },
  { key: "salary", label: "Ожидаемая зарплата", type: "text", required: true, max: 100 },
  { key: "long_term", label: "Работа на долгий срок", type: "choice", required: false, options: ["Да", "Нет, на время", "Пока не знаю"] },

  { key: "about", label: "О себе", type: "paragraph", required: true, max: 3000 },
  { key: "service", label: "Что такое «премиальный сервис»", type: "paragraph", required: true, max: 3000 },
  { key: "brands", label: "Любимые бренды и стиль", type: "text", required: false, max: 300 },
  { key: "used", label: "Пользовался(ась) услугами la:flamme", type: "choice", required: true, options: ["Да, неоднократно", "Да, один раз", "Нет, но планирую", "Нет"] },
  { key: "source", label: "Откуда узнал(а) о вакансии", type: "choice", required: false, options: ["Telegram", "ВКонтакте", "hh.ru", "Авито", "От знакомых"], other: true },
  { key: "consent", label: "Согласие на обработку персональных данных", type: "consent", required: true },
]

export type Answers = Record<string, string | string[] | number | boolean>

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max)
const cleanText = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)

/** С резюме обязательны только контакты и согласие — остальное кандидат может пропустить */
export const ALWAYS_REQUIRED = ["name", "age", "phone", "telegram", "social", "consent"]

/** Проверка анкеты: возвращает очищенные ответы или бросает Error с понятным текстом */
export function validateAnswers(input: Record<string, unknown>, withResume = false): Answers {
  const out: Answers = {}
  for (const q0 of QUESTIONS) {
    const q = withResume && !ALWAYS_REQUIRED.includes(q0.key) ? { ...q0, required: false } : q0
    const v = input[q.key]
    const miss = () => new Error(`Заполните поле «${q.label}»`)
    switch (q.type) {
      case "text": case "paragraph": {
        const s = q.type === "text" ? clean(v, q.max ?? 300) : cleanText(v, q.max ?? 3000)
        if (!s) { if (q.required) throw miss(); continue }
        out[q.key] = s
        break
      }
      case "number": {
        const n = Number(String(v ?? "").trim())
        if (!String(v ?? "").trim()) throw miss()
        if (!Number.isInteger(n) || n < 14 || n > 80) throw new Error("Укажите возраст числом")
        if (n < 21) throw new Error("Мы рассматриваем кандидатов от 21 года")
        out[q.key] = n
        break
      }
      case "phone": {
        const digits = String(v ?? "").replace(/\D/g, "")
        if (!digits) throw miss()
        const ru = digits.length === 11 && /^[78]/.test(digits) ? `7${digits.slice(1)}` : digits.length === 10 ? `7${digits}` : ""
        if (!ru) throw new Error("Проверьте номер телефона")
        out[q.key] = `+${ru}`
        break
      }
      case "choice": {
        const s = clean(v, 100)
        if (!s) { if (q.required) throw miss(); continue }
        if (!q.options!.includes(s) && !q.other) throw new Error(`Выберите вариант в поле «${q.label}»`)
        out[q.key] = s
        break
      }
      case "multi": {
        const list = (Array.isArray(v) ? v : []).map((x) => clean(x, 50)).filter((x) => q.options!.includes(x))
        if (!list.length) { if (q.required) throw miss(); continue }
        out[q.key] = [...new Set(list)]
        break
      }
      case "consent":
        if (v !== true) throw new Error("Нужно согласие на обработку персональных данных")
        out[q.key] = true
        break
    }
  }
  // Ник Telegram: принимаем «@nick», «nick», «t.me/nick»; телефон тоже допустим
  const tg = String(out.telegram).replace(/^https?:\/\/(t\.me|telegram\.me)\//i, "").replace(/^@/, "").trim()
  out.telegram = /^[A-Za-z0-9_]{4,32}$/.test(tg) ? `@${tg}` : String(out.telegram)
  return out
}

export const STATUSES: Record<string, string> = {
  new: "Новый",
  contacted: "Связались",
  interview: "Собеседование",
  hired: "Принят",
  rejected: "Отказ",
}

/** Резюме: PDF, Word, RTF, OpenDocument или фото, до 10 МБ. Тип проверяем по содержимому файла, а не по названию */
export const RESUME_MAX = 10 * 1024 * 1024
const SIGNS: [string, (b: Buffer) => boolean][] = [
  ["application/pdf", (b) => b.subarray(0, 5).toString("latin1") === "%PDF-"],
  ["application/rtf", (b) => b.subarray(0, 5).toString("latin1") === "{\\rtf"],
  ["application/msword", (b) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))],
  ["application/zip", (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
]
const ZIP_MIME: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
}

export type Resume = { name: string; mime: string; data: Buffer }

export function parseResume(input: unknown): Resume | null {
  if (!input || typeof input !== "object") return null
  const r = input as { name?: unknown; data?: unknown }
  const b64 = String(r.data ?? "").replace(/^data:[^,]*,/, "")
  if (!b64) return null
  if (b64.length > Math.ceil(RESUME_MAX / 3) * 4 + 4) throw new Error("Файл резюме больше 10 МБ")
  const data = Buffer.from(b64, "base64")
  if (!data.length) throw new Error("Файл резюме пустой")
  if (data.length > RESUME_MAX) throw new Error("Файл резюме больше 10 МБ")
  let name = String(r.name ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(-120) || "resume"
  const ext = (name.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "").toLowerCase()
  let mime = SIGNS.find(([, test]) => test(data))?.[0]
  if (mime === "application/zip") mime = ZIP_MIME[ext]
  if (!mime) throw new Error("Резюме принимаем в PDF, Word (DOC, DOCX), RTF, ODT или фото (JPG, PNG)")
  const want: Record<string, string> = { "application/pdf": "pdf", "application/rtf": "rtf", "application/msword": "doc", "image/jpeg": "jpg", "image/png": "png", [ZIP_MIME.docx]: "docx", [ZIP_MIME.odt]: "odt" }
  if (!ext || (want[mime] !== ext && !(mime === "image/jpeg" && ext === "jpeg"))) name = `${name.replace(/\.[a-z0-9]{2,5}$/i, "")}.${want[mime]}`
  return { name, mime, data }
}
