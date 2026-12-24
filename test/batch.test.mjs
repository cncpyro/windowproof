import {test} from "node:test"
import assert from "node:assert/strict"
import {grantExamples, reviewGrants, grantFinding} from "../src/batch.mjs"
import {audit} from "../src/engine.mjs"
import {spawnSync} from "node:child_process"

test("two different timing failures and one valid handoff", () => {
  const batch = grantExamples()
  const review = reviewGrants(batch)
  assert.equal(review.held, 2)
  assert.deepEqual(review.results.map(r => r.risk),[
    {delay:1, at:59, kind:"race", never:[]},
    {delay:0, at:60, kind:"gap", never:[]}, null])
  for (const result of review.results) {
    const {earliest,latest,claimants} = result.draft
    let failed = 0
    for (let t=earliest;t<=latest;t++) if (!audit(claimants,t).ok) failed++
    assert.equal(result.ok,failed===0)
  }
  assert.equal(reviewGrants(grantExamples(true)).held,0)
  assert.deepEqual(batch,grantExamples())
})
test("an unreachable claimant needs review even without a gap", () => {
  const one=grantExamples(true)[0]
  one.claimants[0].predicate={rel_before:"0"}
  one.claimants[1].predicate={unconditional:true}
  const {held,results}=reviewGrants([one])
  assert.equal(held,1)
  assert.match(grantFinding(results[0]),/recipient/)
})
test("reject partial, duplicate and malformed batches", () => {
  const a=grantExamples()[0]
  for(const bad of [[],null,[a,a], [a,null], [a,{name:"next"}], [a,{...a,name:" "}],Array(26).fill(a)]) {
    assert.throws(()=>reviewGrants(bad))
  }
})
test("CLI distinguishes hold, pass and invalid file", () => {
  for (const [args,expected] of [[[],1],[["--aligned"],0],[["examples/late-ledger.json"],2]]) {
    const run=spawnSync(process.execPath,["examples/review-grants.mjs",...args],{cwd:new URL("../",import.meta.url)})
    assert.equal(run.status,expected)
  }
})
