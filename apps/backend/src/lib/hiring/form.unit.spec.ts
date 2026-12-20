import { parseResume, validateAnswers } from "./form"

const full = {
  name: "Аня", age: "21", phone: "8 (913) 111-22-33", telegram: "https://t.me/anya_k", social: "vk.com/anya",
  experience: "Нет", study: "Не учусь", schedule: ["2/2", "мусор"], start: "Через неделю", pc: "Уверенно", salary: "50 000",
  about: "Люблю одежду", service: "Внимание к клиенту", used: "Нет", consent: true,
}

describe("анкета на вакансию", () => {
  it("принимает полную анкету и чистит значения", () => {
    const a = validateAnswers(full)
    expect(a.phone).toBe("+79131112233")
    expect(a.telegram).toBe("@anya_k")
    expect(a.schedule).toEqual(["2/2"])
    expect(a.start).toBe("Через неделю")
    expect(a.age).toBe(21)
  })
  it("без резюме требует все обязательные ответы", () => {
    expect(() => validateAnswers({ ...full, about: "" })).toThrow("О себе")
  })
  it("с резюме хватает контактов и согласия", () => {
    const a = validateAnswers({ name: "Аня", age: 19, phone: "+7 913 111 22 33", telegram: "anya_k", social: "vk.com/a", consent: true }, true)
    expect(a.name).toBe("Аня")
    expect(() => validateAnswers({ name: "Аня", age: 19, phone: "+79131112233", telegram: "anya_k", consent: true }, true)).toThrow("ВКонтакте")
  })
  it("отклоняет младше 18 и без согласия", () => {
    expect(() => validateAnswers({ ...full, age: "17" })).toThrow("от 18")
    expect(() => validateAnswers({ ...full, consent: false })).toThrow("согласие")
  })
  it("резюме: тип по содержимому", () => {
    const pdf = Buffer.from("%PDF-1.4 test").toString("base64")
    expect(parseResume({ name: "cv", data: pdf })).toMatchObject({ name: "cv.pdf", mime: "application/pdf" })
    expect(parseResume({ name: "Резюме.PDF", data: `data:application/pdf;base64,${pdf}` })?.name).toBe("Резюме.PDF")
    expect(() => parseResume({ name: "virus.pdf", data: Buffer.from("MZ...").toString("base64") })).toThrow("PDF")
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]).toString("base64")
    expect(parseResume({ name: "cv.docx", data: docx })?.mime).toContain("wordprocessingml")
    expect(() => parseResume({ name: "cv.zip", data: docx })).toThrow()
    expect(parseResume(null)).toBeNull()
  })
})
