import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { test } from "node:test"
import { atLeast } from "./env.js"
import { appDir, dataDir, findCheckout, targetDir } from "./paths.js"
import { services } from "./supervise.js"

test("node version gate", async (t) => {
  await t.test("accepts the minimum itself and anything past it", () => {
    assert.equal(atLeast("22.19.0", "22.19.0"), true)
    assert.equal(atLeast("22.21.0", "22.19.0"), true)
    assert.equal(atLeast("24.0.0", "22.19.0"), true)
  })

  await t.test("rejects anything short of it", () => {
    assert.equal(atLeast("22.18.0", "22.19.0"), false)
    assert.equal(atLeast("20.11.1", "22.19.0"), false)
  })

  // 22.9 vs 22.19 is the comparison a string sort gets backwards, and the one
  // that would wave through a Node without node:sqlite.
  await t.test("compares segments as numbers, not as text", () => {
    assert.equal(atLeast("22.9.0", "22.19.0"), false)
    assert.equal(atLeast("22.100.0", "22.19.0"), true)
  })

  await t.test("reads a prerelease as its release", () => {
    assert.equal(atLeast("23.0.0-nightly20240101", "22.19.0"), true)
  })
})

test("where things live", async (t) => {
  await t.test("FADEN_DATA_DIR moves all of it together", () => {
    const previous = process.env.FADEN_DATA_DIR
    process.env.FADEN_DATA_DIR = "/tmp/elsewhere"
    try {
      assert.equal(dataDir(), "/tmp/elsewhere")
      assert.equal(appDir(), "/tmp/elsewhere/app")
    } finally {
      if (previous === undefined) delete process.env.FADEN_DATA_DIR
      else process.env.FADEN_DATA_DIR = previous
    }
  })

  await t.test("ports follow the same variables the server reads", () => {
    const previous = process.env.FADEN_PORT
    process.env.FADEN_PORT = "5000"
    try {
      const api = services().find((service) => service.name === "api")
      assert.equal(api.port, 5000)
    } finally {
      if (previous === undefined) delete process.env.FADEN_PORT
      else process.env.FADEN_PORT = previous
    }
  })
})

test("finding a checkout", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "faden-cli-"))
  const checkout = resolve(root, "faden")
  mkdirSync(resolve(checkout, "apps/server/src"), { recursive: true })
  writeFileSync(resolve(checkout, "turbo.json"), "{}")
  writeFileSync(resolve(checkout, "apps/server/src/bin.ts"), "")

  await t.test("finds it from a directory deep inside", () => {
    assert.equal(findCheckout(resolve(checkout, "apps/server/src")), checkout)
  })

  await t.test("finds nothing outside one", () => {
    assert.equal(findCheckout(root), null)
  })

  // Both markers, or a bare turbo.json makes every monorepo on the machine a
  // Faden checkout and commands start operating on the wrong tree.
  await t.test("wants both markers, not just turbo.json", () => {
    const impostor = resolve(root, "other")
    mkdirSync(impostor, { recursive: true })
    writeFileSync(resolve(impostor, "turbo.json"), "{}")
    assert.equal(findCheckout(impostor), null)
  })

  await t.test("falls back to the managed checkout", () => {
    const previous = process.env.FADEN_DATA_DIR
    process.env.FADEN_DATA_DIR = "/tmp/elsewhere"
    try {
      assert.equal(targetDir(root), "/tmp/elsewhere/app")
    } finally {
      if (previous === undefined) delete process.env.FADEN_DATA_DIR
      else process.env.FADEN_DATA_DIR = previous
    }
  })
})
