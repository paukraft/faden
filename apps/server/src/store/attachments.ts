import type { Attachment } from "@workspace/contracts"
import { type Db, transact } from "../db/index.ts"
import { nowIso } from "../ids.ts"

interface AttachmentRow {
  id: string
  thread_id: string
  message_id: string | null
  name: string
  mime_type: string
  size: number
  path: string
  created_at: string
}

const toAttachment = (row: AttachmentRow): Attachment => ({
  id: row.id,
  threadId: row.thread_id,
  messageId: row.message_id,
  name: row.name,
  mimeType: row.mime_type,
  size: row.size,
  path: row.path,
  createdAt: row.created_at,
})

const SELECT = `
  SELECT id, thread_id, message_id, name, mime_type, size, path, created_at
    FROM attachment`

/**
 * Records an upload. Unclaimed until a send names it, so a file picked and then
 * removed in the composer costs a row and a file and nothing else.
 *
 * The id comes from the caller because it is part of the filename — two photos
 * called `IMG_4021.jpeg` are the common case — so the bytes cannot be written
 * until it exists. Use `newId("attachment")`.
 */
export function createAttachment(
  db: Db,
  input: {
    id: string
    threadId: string
    name: string
    mimeType: string
    size: number
    /** Relative to the workspace directory. */
    path: string
  }
): Attachment {
  const attachment: Attachment = {
    id: input.id,
    threadId: input.threadId,
    messageId: null,
    name: input.name,
    mimeType: input.mimeType,
    size: input.size,
    path: input.path,
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO attachment
       (id, thread_id, message_id, name, mime_type, size, path, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
  ).run(
    attachment.id,
    attachment.threadId,
    attachment.name,
    attachment.mimeType,
    attachment.size,
    attachment.path,
    attachment.createdAt
  )

  return attachment
}

export function getAttachment(db: Db, id: string): Attachment | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    | AttachmentRow
    | undefined
  return row ? toAttachment(row) : null
}

/**
 * The uploads a send is allowed to carry, in the order it asked for them.
 *
 * Throws rather than dropping the odd one out: an attachment the learner can
 * see in the composer but the tutor never receives is worse than a refused
 * send, because nothing on screen says which happened. Still unclaimed and
 * still this thread's are the two things a client cannot check for itself.
 */
export function resolveAttachments(
  db: Db,
  threadId: string,
  ids: readonly string[]
): Attachment[] {
  return ids.map((id) => {
    const attachment = getAttachment(db, id)
    if (!attachment || attachment.threadId !== threadId) {
      throw new Error(`Unknown attachment: ${id}`)
    }
    if (attachment.messageId) {
      throw new Error(`Attachment already sent: ${attachment.name}`)
    }
    return attachment
  })
}

/** Binds resolved uploads to the message that carries them. */
export function claimAttachments(
  db: Db,
  messageId: string,
  attachments: readonly Attachment[]
): Attachment[] {
  if (attachments.length === 0) return []

  transact(db, () => {
    const claim = db.prepare(
      `UPDATE attachment SET message_id = ? WHERE id = ? AND message_id IS NULL`
    )
    for (const attachment of attachments) claim.run(messageId, attachment.id)
  })

  return attachments.map((attachment) => ({ ...attachment, messageId }))
}

/**
 * Attachments for a page of messages, keyed by message.
 *
 * One query for the page rather than one per message: history is read in pages
 * of a hundred, and almost none of them have a file on them.
 */
export function attachmentsByMessage(
  db: Db,
  messageIds: readonly string[]
): Map<string, Attachment[]> {
  const byMessage = new Map<string, Attachment[]>()
  if (messageIds.length === 0) return byMessage

  const placeholders = messageIds.map(() => "?").join(", ")
  const rows = db
    .prepare(
      `${SELECT} WHERE message_id IN (${placeholders})
        ORDER BY created_at, id`
    )
    .all(...messageIds) as unknown as AttachmentRow[]

  for (const row of rows) {
    const attachment = toAttachment(row)
    const existing = byMessage.get(row.message_id!)
    if (existing) existing.push(attachment)
    else byMessage.set(row.message_id!, [attachment])
  }

  return byMessage
}
