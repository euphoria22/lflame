/**
 * Источник визита по адресу, откуда пришёл посетитель, и меткам utm.
 * channel: search — поисковики, ads — реклама, social — соцсети, messenger — мессенджеры,
 * email — рассылки, ai — нейросети (ChatGPT, Perplexity…), referral — другие сайты,
 * direct — прямые заходы (закладки, ввод адреса, приложения без адреса).
 */
export type Channel = "search" | "ads" | "social" | "messenger" | "email" | "ai" | "referral" | "direct"
export type Source = { source: string; channel: Channel; referrer: string | null }

export const CHANNEL_LABEL: Record<Channel, string> = {
  search: "Поисковики", ads: "Реклама", social: "Соцсети", messenger: "Мессенджеры",
  email: "Рассылки", ai: "Нейросети", referral: "Другие сайты", direct: "Прямые заходы",
}

const HOSTS: [RegExp, string, Channel][] = [
  // Нейросети — раньше поисковиков: gemini.google.com и alice.yandex.ru иначе попали бы в «Google» и «Яндекс»
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, "ChatGPT", "ai"],
  [/(^|\.)perplexity\.ai$/, "Perplexity", "ai"],
  [/(^|\.)gemini\.google\.com$/, "Gemini", "ai"],
  [/(^|\.)claude\.ai$/, "Claude", "ai"],
  [/(^|\.)copilot\.microsoft\.com$/, "Copilot", "ai"],
  [/(^|\.)(chat\.deepseek\.com|deepseek\.com)$/, "DeepSeek", "ai"],
  [/(^|\.)alice\.yandex\.ru$/, "Алиса", "ai"],
  [/(^|\.)yandex\.[a-z.]+$|(^|\.)ya\.ru$/, "Яндекс", "search"],
  [/(^|\.)google\.[a-z.]+$/, "Google", "search"],
  [/(^|\.)bing\.com$/, "Bing", "search"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo", "search"],
  [/(^|\.)(go\.)?mail\.ru$/, "Mail.ru", "search"],
  [/(^|\.)vk\.(com|ru)$|(^|\.)vk\.cc$/, "ВКонтакте", "social"],
  [/(^|\.)instagram\.com$/, "Instagram", "social"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube", "social"],
  [/(^|\.)ok\.ru$/, "Одноклассники", "social"],
  [/(^|\.)dzen\.ru$/, "Дзен", "social"],
  [/(^|\.)pinterest\.[a-z.]+$/, "Pinterest", "social"],
  [/(^|\.)tiktok\.com$/, "TikTok", "social"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "Facebook", "social"],
  [/(^|\.)(t\.me|telegram\.org|telegram\.me)$/, "Telegram", "messenger"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "WhatsApp", "messenger"],
  [/(^|\.)avito\.ru$/, "Авито", "referral"],
]

const UTM_SOURCES: [RegExp, string][] = [
  [/^(yandex|ya|direct|yandex[_-]?direct)$/, "Яндекс"], [/^google$/, "Google"],
  [/^(vk|vkontakte|vk[_-]?ads)$/, "ВКонтакте"], [/^(tg|telegram)$/, "Telegram"],
  [/^(ig|instagram|insta)$/, "Instagram"], [/^(email|mail|newsletter|unisender|sendpulse)$/, "Рассылка"],
  [/^avito$/, "Авито"],
  [/^(fb|facebook|meta)$/, "Facebook"],
  [/^(chatgpt(\.com)?|openai)$/, "ChatGPT"], [/^perplexity(\.ai)?$/, "Perplexity"],
]

function hostOf(ref: string | null | undefined): string | null {
  if (!ref) return null
  try { return new URL(ref).hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "") } catch { return null }
}

export function classify(input: { ref?: string | null; utm_source?: string | null; utm_medium?: string | null; yclid?: boolean; ownHost?: string }): Source {
  const host = hostOf(input.ref)
  const own = (input.ownHost ?? "laflamme.ru").replace(/^www\./, "")
  const referrer = host && host !== own && !host.endsWith(`.${own}`) ? host : null
  const us = (input.utm_source ?? "").trim().toLowerCase().slice(0, 60)
  const um = (input.utm_medium ?? "").trim().toLowerCase().slice(0, 60)

  if (input.yclid) return { source: "Яндекс Директ", channel: "ads", referrer }
  if (us) {
    const name = UTM_SOURCES.find(([re]) => re.test(us))?.[1] ?? us
    const channel: Channel = /^(cpc|ppc|cpm|paid|ads?|banner|display|target|retarget)/.test(um) ? "ads"
      : /mail|newsletter/.test(um) || name === "Рассылка" ? "email"
      : /social|smm|post|story|stories/.test(um) ? "social"
      : /messenger|telegram|chat/.test(um) || name === "Telegram" ? "messenger"
      : HOSTS.find(([, n]) => n === name)?.[2] ?? "referral"
    return { source: channel === "ads" && !/реклама/i.test(name) ? `${name} (реклама)` : name, channel, referrer }
  }
  if (!referrer) return { source: "Прямые заходы", channel: "direct", referrer: null }
  const hit = HOSTS.find(([re]) => re.test(referrer))
  if (hit) return { source: hit[1], channel: hit[2], referrer }
  return { source: referrer, channel: "referral", referrer }
}
