import { tooManyFromIp } from "../email-check"

const SECRET = "общий-секрет-123"
let n = 0
/** Сколько отправок подряд прошло */
const passed = (headers: Record<string, unknown>, ip: string | undefined, bucket: string, tries: number, limit = 5) =>
  Array.from({ length: tries }, () => tooManyFromIp(headers, ip, bucket, limit)).filter((x) => !x).length

describe("Лимит форм — на покупателя, а не на сайт (ТЗ, п. 8.3)", () => {
  const env = process.env.STOREFRONT_REVALIDATE_SECRET
  let bucket = ""
  beforeEach(() => { process.env.STOREFRONT_REVALIDATE_SECRET = SECRET; bucket = `t${++n}` })
  afterAll(() => { process.env.STOREFRONT_REVALIDATE_SECRET = env })
  const site = (ip: string) => ({ "x-form-secret": SECRET, "x-client-ip": ip })

  it("покупатели с разными IP не тратят лимит друг друга", () => {
    for (let i = 1; i <= 30; i++) expect(tooManyFromIp(site(`91.1.2.${i}`), "172.18.0.5", bucket, 5)).toBe(false)
  })

  it("один покупатель и одна сеть Wi-Fi — один лимит", () => {
    expect(passed(site("91.1.2.3"), "172.18.0.5", bucket, 8)).toBe(5)
    expect(passed(site("2a00:1450::1"), "172.18.0.5", bucket, 8)).toBe(5)
  })

  it("без секрета и с неверным секретом переданному адресу не верим", () => {
    for (const secret of [undefined, "", "другой", `${SECRET}1`]) {
      bucket = `t${++n}`
      const tries = Array.from({ length: 8 }, (_, i) => tooManyFromIp({ "x-form-secret": secret, "x-client-ip": `9.9.9.${i}`, "x-forwarded-for": "91.1.2.3" }, "172.18.0.2", bucket, 5))
      expect(tries.filter((x) => !x)).toHaveLength(5)
      // Лимит покупателя, чей адрес подставили, цел
      expect(tooManyFromIp(site("9.9.9.1"), "172.18.0.5", bucket, 5)).toBe(false)
    }
  })

  it("секрет на сервере не задан — переданному адресу не верим", () => {
    process.env.STOREFRONT_REVALIDATE_SECRET = ""
    expect(Array.from({ length: 8 }, (_, i) => tooManyFromIp(site(`9.9.9.${i}`), "172.18.0.5", bucket, 5)).filter((x) => !x)).toHaveLength(5)
  })

  it("напрямую: адрес — последний в X-Forwarded-For, его ставит Caddy", () => {
    expect(Array.from({ length: 8 }, (_, i) => tooManyFromIp({ "x-forwarded-for": `9.9.9.${i}, 91.1.2.3` }, "172.18.0.2", bucket, 5)).filter((x) => !x)).toHaveLength(5)
  })

  it("витрина не знает адрес — считаем по адресу соединения, а не пропускаем без лимита", () => {
    for (const ip of ["unknown", "", "не адрес"]) { bucket = `t${++n}`; expect(passed(site(ip), "172.18.0.5", bucket, 8)).toBe(5) }
  })
})
