// Offline adapter for an unsigned, classic Stellar transaction envelope.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { TransactionBuilder, Transaction, Networks } from "@stellar/stellar-sdk"
import { auditDraft } from "../src/engine.mjs"

function fromSep51(p) {
  if (p==="unconditional") return {unconditional:true}
  if (p?.not) return {not:fromSep51(p.not)}
  if (p?.and) return {and:p.and.map(fromSep51)}
  if (p?.or) return {or:p.or.map(fromSep51)}
  if (p?.before_relative_time!==undefined) return {rel_before:p.before_relative_time}
  if (p?.before_absolute_time!==undefined) return {abs_before_epoch:p.before_absolute_time}
  throw new Error("Unknown XDR predicate")
}
export function preflight(envelope, earliest, latest=earliest) {
  if (envelope.length>150000 || !/^[a-zA-Z0-9+/]+=*$/.test(envelope)) throw new Error("Expected a base64 envelope")
  const tx=TransactionBuilder.fromXDR(envelope,Networks.TESTNET)
  if (!(tx instanceof Transaction) || tx.signatures.length) throw new Error("Expected an unsigned classic transaction")
  const balances=[]
  tx.operations.forEach((op,index)=>{
    if (op.type!=="createClaimableBalance") return
    const claimants=op.claimants.map(c=>({destination:c.destination,predicate:fromSep51(c.predicate.toJson())}))
    const draft={earliest,latest,claimants}
    balances.push({index,amount:op.amount,asset:op.asset.toString(),draft,report:auditDraft(draft)})
  })
  if (!balances.length) throw new Error("No CreateClaimableBalance operation found")
  return {ok:balances.every(b=>b.report.ok),balances,operations:tx.operations.length}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [file,first,last]=process.argv.slice(2)
    const r=preflight(readFileSync(file,"utf8").trim(),first,last)
    console.log(JSON.stringify(r,null,2))
    if (!r.ok) process.exitCode=1
  } catch {
    console.error("Could not analyze input. Use node rehearsal/preflight.mjs FILE EARLIEST [LATEST] with unsigned classic XDR and integer Unix seconds.")
    process.exitCode=2
  }
}
