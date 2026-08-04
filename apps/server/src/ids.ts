import { randomUUID } from "node:crypto"

/**
 * Prefixed ids. The prefix costs nothing and makes logs, SQLite dumps and
 * event payloads readable without cross-referencing which table an id came
 * from.
 */
const prefixes = {
  workspace: "wsp",
  thread: "thr",
  message: "msg",
  artifact: "art",
  lesson: "lsn",
  check: "chk",
  watch: "wch",
  turn: "trn",
  command: "cmd",
  attachment: "att",
  usage: "usg",
} as const

export type IdKind = keyof typeof prefixes

export function newId(kind: IdKind): string {
  return `${prefixes[kind]}_${randomUUID().replaceAll("-", "").slice(0, 20)}`
}

export function nowIso(): string {
  return new Date().toISOString()
}
