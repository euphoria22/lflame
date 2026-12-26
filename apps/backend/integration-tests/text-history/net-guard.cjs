/** Проверка на копии: наружу — ни одного соединения. Попытка записывается и обрывается (подключается через NODE_OPTIONS=--require) */
const net = require("net"), fs = require("fs")
const LOCAL = /^(localhost|127\.|::1|\/)/
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0]
  const host = typeof o === "object" && o ? o.path || o.host || "localhost" : typeof a[1] === "string" ? a[1] : "localhost"
  if (LOCAL.test(String(host)) && !(process.env.HTTPS_PROXY || "").includes(`:${o && o.port}`)) return connect.apply(this, a)
  fs.appendFileSync(process.env.NET_GUARD_LOG || "/tmp/net-guard.log", `${host}:${o && o.port}\n`)
  process.nextTick(() => this.destroy(new Error(`Проверка: соединение с ${host} запрещено`)))
  return this
}
