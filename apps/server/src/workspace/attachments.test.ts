import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { attachmentFileName } from "./attachments.ts"

/**
 * The learner's filename reaches the filesystem, so this is the one place a
 * name could climb out of the attachments directory or collide with another
 * upload. Both are silent failures, hence the test.
 */
describe("attachment filenames", () => {
  it("keeps the name readable behind the id", () => {
    assert.equal(
      attachmentFileName("att_1", "IMG 4021.PNG"),
      "att_1-img-4021.png"
    )
  })

  it("cannot escape the directory", () => {
    // Separators do not survive, so the whole path collapses into the name.
    assert.equal(
      attachmentFileName("att_1", "../../.ssh/authorized_keys"),
      "att_1-ssh-authorized-keys"
    )
    assert.equal(attachmentFileName("att_1", "/etc/passwd"), "att_1-etc-passwd")
  })

  it("survives a name that carries nothing usable", () => {
    assert.equal(attachmentFileName("att_1", "???"), "att_1")
    // A leading dot is a hidden file rather than an extension, which is what
    // Node's `extname` says too.
    assert.equal(attachmentFileName("att_1", ".png"), "att_1-png")
  })

  it("keeps an extension only when it is one", () => {
    assert.equal(attachmentFileName("att_1", "shot.JPEG"), "att_1-shot.jpeg")
    assert.equal(
      attachmentFileName("att_1", "notes.tar.gz;rm -rf"),
      "att_1-notes-tar"
    )
  })

  it("truncates a name long enough to break the filesystem", () => {
    const name = attachmentFileName("att_1", `${"a".repeat(300)}.png`)
    assert.equal(name, `att_1-${"a".repeat(60)}.png`)
  })
})
