/**
 * Вакансии на сайте (ТЗ, п. 6.8). Текст вакансии и вопросы анкеты. Те же вопросы и проверка —
 * в Medusa (apps/backend/src/lib/hiring/form.ts): меняете вопрос — меняйте в обоих местах.
 */

export type Vacancy = {
  slug: string
  title: string
  /** Для поиска и превью ссылки */
  description: string
  lead: string
  schedule: string
  duties: string[]
  offer: string[]
  requirements: string[]
  published: string
}

export const VACANCIES: Vacancy[] = [
  {
    slug: "prodavec-konsultant",
    title: "Продавец-консультант",
    description: "Вакансия продавца-консультанта в магазине оригинальной брендовой одежды Laflamme в Омске. График 2/2 или 5/2, от 21 года, опыт не обязателен — всему научим.",
    lead: "Ищем человека в команду магазина оригинальной одежды, обуви и аксессуаров мировых брендов: C.P. Company, Stone Island, Carhartt WIP, Polo Ralph Lauren и ещё 20+ брендов.",
    schedule: "2/2 или 5/2",
    duties: [
      "Поддерживать высокий уровень клиентского сервиса",
      "Работать с кассой и системой учёта товарных остатков",
      "Выкладывать товар и следить за порядком в торговом зале",
      "Помогать с приёмкой поставок и отправкой заказов",
    ],
    offer: ["Скидки для сотрудников", "Работа с мировыми брендами", "Нормальный график 2/2 или 5/2", "Возможности карьерного роста"],
    requirements: ["От 21 года", "Опыт — плюс, но не обязателен: всему научим"],
    published: "2026-12-20",
  },
]

export const vacancyBySlug = (slug: string) => VACANCIES.find((v) => v.slug === slug) ?? null

export type Question = {
  key: string
  label: string
  hint?: string
  type: "text" | "paragraph" | "number" | "phone" | "choice" | "multi"
  required: boolean
  options?: string[]
  other?: boolean
  placeholder?: string
  autoComplete?: string
  max?: number
}

export const STEPS: { title: string; questions: Question[] }[] = [
  {
    title: "Контакты",
    questions: [
      { key: "name", label: "Как вас зовут?", type: "text", required: true, autoComplete: "given-name", max: 80 },
      { key: "age", label: "Сколько вам лет?", type: "number", required: true },
      { key: "phone", label: "Номер телефона", type: "phone", required: true, placeholder: "+7 900 123-45-67", autoComplete: "tel" },
      { key: "telegram", label: "Ник в Telegram", hint: "Обычно мы связываемся именно в Telegram", type: "text", required: true, placeholder: "@nickname", max: 64 },
      { key: "social", label: "Ссылка на ВКонтакте или Instagram", hint: "Страница должна быть открыта", type: "text", required: true, placeholder: "vk.com/…", max: 300 },
    ],
  },
  {
    title: "Про работу",
    questions: [
      { key: "experience", label: "Есть ли у вас опыт в продажах?", type: "choice", required: true, options: ["Нет", "До 1 года", "1–3 года", "Больше 3 лет"] },
      { key: "last_job", label: "Последнее место работы и должность", hint: "Если опыта работы нет — пропустите", type: "text", required: false, max: 300 },
      { key: "study", label: "Учитесь ли вы сейчас?", type: "choice", required: true, options: ["Не учусь", "Учусь очно", "Учусь заочно или дистанционно"] },
      { key: "schedule", label: "Какой график вам подходит?", hint: "Можно выбрать несколько", type: "multi", required: true, options: ["2/2", "5/2", "Подойдёт любой"] },
      { key: "limits", label: "Есть ли ограничения по времени?", hint: "Учёба, другая работа, дни, когда не можете выходить. Если нет — пропустите", type: "paragraph", required: false, max: 1000 },
      { key: "start", label: "Когда готовы выйти на работу?", type: "choice", required: true, options: ["Сразу", "Через 1–2 недели", "Через месяц"], other: true },
      { key: "pc", label: "Как вы владеете компьютером?", type: "choice", required: true, options: ["Уверенно", "На базовом уровне", "Слабо"] },
      { key: "salary", label: "Ожидаемый уровень заработной платы", type: "text", required: true, max: 100 },
      { key: "long_term", label: "Ищете работу на долгий срок?", type: "choice", required: false, options: ["Да", "Нет, на время", "Пока не знаю"] },
    ],
  },
  {
    title: "О вас",
    questions: [
      { key: "about", label: "Расскажите о себе", hint: "Чем увлекаетесь, что вам интересно. Пишите как есть — нам правда интересно", type: "paragraph", required: true, max: 3000 },
      { key: "service", label: "Что для вас значит «премиальный сервис» в магазине одежды?", type: "paragraph", required: true, max: 3000 },
      { key: "brands", label: "Какие бренды или стиль одежды вам нравятся?", type: "text", required: false, max: 300 },
      { key: "used", label: "Пользовались ли вы услугами Laflamme?", type: "choice", required: true, options: ["Да, неоднократно", "Да, один раз", "Нет, но планирую", "Нет"] },
      { key: "source", label: "Откуда узнали о вакансии?", type: "choice", required: false, options: ["Telegram", "ВКонтакте", "hh.ru", "Авито", "От знакомых"], other: true },
    ],
  },
]
