import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { replay, txUrl, inspectTx, lookupBalances } from "../src/horizon.mjs"

const evidence=JSON.parse(readFileSync(new URL("../evidence/testnet.json",import.meta.url)))
test("only the recorded creation ID gets a labeled fallback, cleared on recovery",async()=>{
  const hash=evidence[0].hash
  const missing=async()=>{throw new Error("Horizon replied HTTP 404")}
  for(const read of [missing,async()=>[],async()=>[{}]]){
    const fallback=await lookupBalances(hash,evidence,read)
    assert.equal(fallback.recorded,true)
    assert.deepEqual(fallback.list.map(o=>o.report.issues[0]?.kind),[undefined,undefined,"race","gap"])
  }
  const other=evidence[1].hash
  await assert.rejects(lookupBalances(other,evidence,missing),/404/)
  assert.deepEqual(await lookupBalances(other,evidence,async()=>[]),{list:[],recorded:false})
  const fresh=evidence[0].operations.slice(1)
  assert.deepEqual(await lookupBalances(hash,evidence,async()=>fresh),{list:fresh,recorded:false})
})
test("real rehearsal outcomes, elapsed seconds and one-second hazards",()=>{
  const {grants,events}=replay(evidence)
  assert.deepEqual(events.map(t=>[t.index,t.elapsed,t.successful]),
    [[1,5,false],[0,10,true],[1,50,true],[2,50,true],[3,50,true]])
  assert.deepEqual(grants.map(g=>g.analysis.issues.map(w=>[w.kind,w.until-w.from])),
    [[],[],[["race",1]],[["gap",1]]])
  assert.deepEqual(grants.map(g=>g.amount),["7.0000000","11.0000000","3.0000000","5.0000000"])
})

for (const [label,mutate] of Object.entries({
  "wrong amount": e=>{e[2].effects.find(a=>a.type==="account_credited").amount="8.0000000"},
  "missing credit": e=>{e[3].effects=e[3].effects.filter(a=>a.type!=="account_credited")},
  "incorrect claimant": e=>{e[1].operations[0].claimant=e[2].source_account},
  "wrong balance": e=>{e[3].operations[1].balance_id=e[3].operations[0].balance_id},
  "different failure reason": e=>{const raw=Buffer.from(e[1].result_xdr,"base64");raw.writeInt32BE(-3,24);e[1].result_xdr=raw.toString("base64")},
  "incorrect predicate": e=>{e[0].operations[2].claimants[1].predicate.not.rel_before="4"},
  "borrowed operation": e=>{e[0].operations[2].transaction_hash=e[1].hash},
  "ledger out of order": e=>{e[3].ledger=e[1].ledger}
})) {
  test("rejects "+label,()=>{
    const copy=structuredClone(evidence)
    mutate(copy)
    assert.throws(()=>replay(copy),/Evidence mismatch/)
  })
}
test("only a single public transaction ID is accepted",()=>{
  assert.throws(()=>txUrl("https://example.invalid/"))
  assert.throws(()=>txUrl("a".repeat(64)+"?key=x"))
  assert.match(txUrl("a".repeat(64)),/^https:\/\/horizon-testnet\.stellar\.org\/transactions\//)
})
test("testnet lookup distinguishes successful creation from missing evidence",async t=>{
  const hash=evidence[0].hash
  const op={...evidence[0].operations[1],created_at:evidence[0].created_at}
  const fake=t.mock.method(globalThis,"fetch",async()=>Response.json({_embedded:{records:[
    {...op,transaction_successful:true}, {...op,transaction_successful:false}
  ]}}))
  const list=await inspectTx(hash)
  assert.equal(list.length,1)
  assert.equal(list[0].report.ok,true)
  fake.mock.mockImplementation(async()=>new Response(null,{status:404}))
  await assert.rejects(inspectTx(hash),/404/)
})
test("portable CLI returns 0, 1, 2 for passing, conflicting and invalid drafts",()=>{
  for (const [file,expected] of [["examples/repaired.json",0],["examples/late-ledger.json",1],["package.json",2]]) {
    const result=spawnSync(process.execPath,["audit.mjs",file],{cwd:new URL("../",import.meta.url)})
    assert.equal(result.status,expected)
  }
})
