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
