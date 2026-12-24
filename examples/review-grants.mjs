import {readFileSync} from "node:fs"
import {grantExamples, reviewGrants, grantFinding} from "../src/batch.mjs"

try {
  const args = process.argv.slice(2)
  const aligned = args[0] === "--aligned"
  if (args.length > 1 || (!aligned && args[0]?.startsWith("-"))) {
    throw new Error("Run node examples/review-grants.mjs [--aligned | path-to-batch.json]")
  }
  const custom = args.length && !aligned
  const drafts = custom ? JSON.parse(readFileSync(args[0], "utf8")) : grantExamples(aligned)
  const {held, results} = reviewGrants(drafts)
  console.log(custom ? "Local file" : "Synthetic grants · 60s window · 0–12s creation delay")
  for (const grant of results) {
    console.log(grant.ok ? "PASS" : "HOLD", grant.name, "·", grantFinding(grant))
  }
  console.log(held + " of " + results.length + " drafts need timing review. No transaction created.")
  process.exitCode = held ? 1 : 0
} catch (e) {
  console.error(e instanceof SyntaxError ? "Invalid JSON" : e.message)
  process.exitCode = 2
}
