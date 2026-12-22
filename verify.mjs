import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { readRehearsal, replay } from "./src/horizon.mjs"

const saved = JSON.parse(readFileSync(new URL("./evidence/testnet.json",import.meta.url),"utf8"))
const rows = process.argv.includes("--offline") ? saved : await readRehearsal(saved.map(r=>r.hash))
assert.deepEqual(rows,saved)
const {grants,events}=replay(rows)
console.log(rows===saved?"Recorded testnet evidence only":"Live Horizon matches all four saved testnet transactions")
for (const g of grants) console.log(g.amount,"test XLM",g.analysis.issues.map(w=>w.kind).join(",")||"exclusive")
for (const e of events) console.log("+"+e.elapsed+"s", "balance", e.index+1, e.successful?"credited":"CANNOT_CLAIM",e.hash)
