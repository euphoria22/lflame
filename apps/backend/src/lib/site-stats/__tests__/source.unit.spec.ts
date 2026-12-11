import { classify } from "../source"

describe("источник визита", () => {
  it("поисковики и соцсети по адресу", () => {
    expect(classify({ ref: "https://yandex.ru/" })).toMatchObject({ source: "Яндекс", channel: "search" })
    expect(classify({ ref: "https://www.google.com/" })).toMatchObject({ source: "Google", channel: "search" })
    expect(classify({ ref: "https://m.vk.com/laflamme" })).toMatchObject({ source: "ВКонтакте", channel: "social" })
    expect(classify({ ref: "https://t.me/" })).toMatchObject({ source: "Telegram", channel: "messenger" })
  })
  it("свой сайт и пустой адрес — прямые заходы", () => {
    expect(classify({ ref: "https://laflamme.ru/brands" })).toMatchObject({ channel: "direct" })
    expect(classify({ ref: "" })).toMatchObject({ source: "Прямые заходы", channel: "direct" })
  })
  it("метки utm важнее адреса", () => {
    expect(classify({ ref: "https://vk.com/", utm_source: "vk", utm_medium: "cpc" })).toMatchObject({ source: "ВКонтакте (реклама)", channel: "ads" })
    expect(classify({ utm_source: "telegram", utm_medium: "post" })).toMatchObject({ source: "Telegram", channel: "social" })
    expect(classify({ utm_source: "newsletter" })).toMatchObject({ source: "Рассылка", channel: "email" })
    expect(classify({ yclid: true, ref: "https://yandex.ru/" })).toMatchObject({ source: "Яндекс Директ", channel: "ads" })
  })
  it("незнакомый сайт — по имени", () => {
    expect(classify({ ref: "https://www.example.org/page" })).toMatchObject({ source: "example.org", channel: "referral" })
  })
})

describe("classify: нейросети и Facebook", () => {
  it("ChatGPT, Gemini и Алиса — канал «Нейросети», а не поисковики", () => {
    expect(classify({ ref: "https://chatgpt.com/" })).toMatchObject({ source: "ChatGPT", channel: "ai" })
    expect(classify({ ref: "https://laflamme.ru/", utm_source: "chatgpt.com" })).toMatchObject({ source: "ChatGPT", channel: "ai" })
    expect(classify({ ref: "https://gemini.google.com/app" })).toMatchObject({ source: "Gemini", channel: "ai" })
    expect(classify({ ref: "https://alice.yandex.ru/" })).toMatchObject({ source: "Алиса", channel: "ai" })
    expect(classify({ ref: "https://www.google.com/" })).toMatchObject({ source: "Google", channel: "search" })
  })
  it("Facebook: реклама по меткам и обычный переход", () => {
    expect(classify({ utm_source: "facebook", utm_medium: "paid" })).toMatchObject({ source: "Facebook (реклама)", channel: "ads" })
    expect(classify({ ref: "https://l.facebook.com/" })).toMatchObject({ source: "Facebook", channel: "social" })
  })
})
