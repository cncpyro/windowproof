import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { Account, Asset, Claimant, Operation, Networks, TransactionBuilder } from "@stellar/stellar-sdk"
import { preflight } from "./preflight.mjs"

const rows=JSON.parse(readFileSync(new URL("../evidence/testnet.json",import.meta.url)))
const payer=rows[0].source_account
const payee=rows[2].source_account
const before=Claimant.predicateBeforeRelativeTime
const by=Claimant.predicateBeforeAbsoluteTime
const opposite=Claimant.predicateNot
function create(first,last) {
  return Operation.createClaimableBalance({asset:Asset.native(),amount:"1",
    claimants:[new Claimant(payee,first),new Claimant(payer,last)]})
}
// Deliberately expired fixture with no signatures. Only the predicates are examined.
const tx=new TransactionBuilder(new Account(payer,"0"), {
  fee:"100",networkPassphrase:Networks.TESTNET,timebounds:{minTime:0,maxTime:1}
}).addOperation(create(before("60"),opposite(by("1800000060"))))
  .addOperation(create(before("60"),opposite(before("60"))))
  .addOperation(create(Claimant.predicateOr(before("10"),opposite(before("30"))),
    Claimant.predicateAnd(opposite(before("10")),before("30"))))
  .build()
const xdr=tx.toXDR()
const r=preflight(xdr,1800000000,1800000120)
assert.deepEqual(r.balances.map(x=>x.report.ok),[false,true,true])
assert.equal(r.balances[0].report.example.start,1800000001)
assert.equal(r.ok,false)
console.log("Unsigned round trip passed for three Stellar operations")
