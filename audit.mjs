import { readFileSync } from "node:fs"
import { auditDraft } from "./src/engine.mjs"

try {
  const path = process.argv[2]
  if (!path) throw new Error("Usage: node audit.mjs examples/late-ledger.json")
  const report = auditDraft(JSON.parse(readFileSync(path, "utf8")))
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exitCode = 1
} catch (err) {
  console.error(err instanceof SyntaxError ? "Invalid JSON" : err.message)
  process.exitCode = 2
}
