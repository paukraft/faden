import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { extname, resolve } from "node:path"

/**
 * Where a learner's files land inside the workspace.
 *
 * Beside the markdown rather than in a blob store, for the same reason the
 * prose is: the tutor's working directory is the workspace, so `Read
 * attachments/att_x-working.png` needs no plumbing at all, and a photo of
 * someone's algebra outlives this app along with the rest of the directory.
 */
export const ATTACHMENTS_DIR = "attachments"

/** How much of one upload we will hold. Photos from a phone reach ~10MB. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

/**
 * Filename, from the learner's own with the id in front.
 *
 * The id is what makes it unique — two photos called `IMG_4021.jpeg` are the
 * common case — and keeping their name after it is what makes the directory
 * readable months later. Only `[a-z0-9._-]` survives, so nothing here can climb
 * out of the attachments directory.
 */
export function attachmentFileName(id: string, name: string): string {
  const extension = extname(name).toLowerCase().slice(0, 10)
  const stem = name
    .slice(0, name.length - extname(name).length)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  const safeExtension = /^\.[a-z0-9]+$/.test(extension) ? extension : ""
  return `${id}${stem ? `-${stem}` : ""}${safeExtension}`
}

/** Writes an upload into the workspace, returning its path relative to it. */
export function writeAttachment(
  workspaceDir: string,
  input: { id: string; name: string; bytes: Buffer }
): string {
  const dir = resolve(workspaceDir, ATTACHMENTS_DIR)
  mkdirSync(dir, { recursive: true })

  const file = attachmentFileName(input.id, input.name)
  writeFileSync(resolve(dir, file), input.bytes)
  return `${ATTACHMENTS_DIR}/${file}`
}

/** Absolute path of a stored attachment. */
export const attachmentPath = (
  workspaceDir: string,
  relativePath: string
): string => resolve(workspaceDir, relativePath)

export function readAttachment(
  workspaceDir: string,
  relativePath: string
): Buffer {
  return readFileSync(attachmentPath(workspaceDir, relativePath))
}
