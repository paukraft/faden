import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { getPreferences, setCharacter, setLearnerName } from "./preferences.ts"

describe("learner preferences", () => {
  it("keeps a name as typed, trimmed", () => {
    const db = openDb(":memory:")
    assert.equal(setLearnerName(db, "  Pau  "), "Pau")
    assert.equal(getPreferences(db).learnerName, "Pau")
  })

  it("treats a blank name as taking it back", () => {
    const db = openDb(":memory:")
    setLearnerName(db, "Pau")
    assert.equal(setLearnerName(db, "   "), null)
    // Null rather than an empty string: the briefing asks whether there is a
    // name, and "" would put "they are called" in front of nothing.
    assert.equal(getPreferences(db).learnerName, null)
  })

  it("bounds a name before it can reach a system prompt", () => {
    const db = openDb(":memory:")
    const stored = setLearnerName(db, "x".repeat(500))
    assert.equal(stored?.length, 60)
  })

  it("defaults the character to the doctrine's own voice", () => {
    const db = openDb(":memory:")
    assert.equal(getPreferences(db).character, "standard")

    setCharacter(db, "neutral")
    assert.equal(getPreferences(db).character, "neutral")

    // Back to standard is the absence of a setting, not a stored one.
    setCharacter(db, "standard")
    assert.equal(getPreferences(db).character, "standard")
  })

  it("reads a hand-edited character it does not know as no preference", () => {
    const db = openDb(":memory:")
    db.prepare(`INSERT INTO preference (key, value) VALUES (?, ?)`).run(
      "tutor.character",
      "swashbuckling"
    )
    assert.equal(getPreferences(db).character, "standard")
  })
})
