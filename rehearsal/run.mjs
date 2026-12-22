// A one-off integration exercise. Fresh process-only accounts, never real assets.
import { writeFile } from "node:fs/promises"
import { setTimeout as sleep } from "node:timers/promises"
import { Keypair, Account, Asset, Operation, Networks, Claimant, TransactionBuilder } from "@stellar/stellar-sdk"
import { pair } from "../src/engine.mjs"

if (process.argv[2] !== "--testnet") throw new Error("Explicit --testnet required")
const host = "https://horizon-testnet.stellar.org"
const sponsor = Keypair.random(), recipient = Keypair.random()
const issuer = sponsor.publicKey(), payee = recipient.publicKey()
const out = new URL("./run-" + Date.now() + ".json", import.meta.url)
const plans = [[60,60,"7"],[45,45,"11"],[30,29,"3"],[30,31,"5"]]
const log = { network:"testnet", issuer, payee, plans, transactions:[] }

async function get(path) {
  const r = await fetch(host + path, {signal:AbortSignal.timeout(15000),redirect:"error"})
  if (!r.ok) throw new Error("Horizon HTTP " + r.status)
  return r.json()
}

async function send(key, ops, label, expectedFailure=false) {
  const a = await get("/accounts/" + key.publicKey())
  const b = new TransactionBuilder(new Account(key.publicKey(),a.sequence), {
    fee:"1000", networkPassphrase:Networks.TESTNET
  })
  for (const op of ops) b.addOperation(op)
  const tx = b.setTimeout(120).build()
  tx.sign(key)
  const record = {label,hash:Buffer.from(tx.hash()).toString("hex")}
  if (!/^[0-9a-f]{64}$/.test(record.hash)) throw new Error("Transaction ID encoding mismatch")
  if (label === "fund") record.balances = plans.map((_,i) => tx.getClaimableBalanceId(i+1))
  log.transactions.push(record)
  await writeFile(out, JSON.stringify(log,null,2))
  const r = await fetch(host + "/transactions",{
    method:"POST", body:new URLSearchParams({tx:tx.toXDR()}),
    signal:AbortSignal.timeout(31000), redirect:"error"
  })
  const data = await r.json()
  const codes = data.extras?.result_codes
  if (expectedFailure) {
    if (r.status !== 400 || codes?.operations?.[0] !== "op_cannot_claim") {
      throw new Error("Expected op_cannot_claim, received " + JSON.stringify(codes ?? r.status))
    }
    record.reason = codes.operations[0]
  } else if (!r.ok || data.hash !== record.hash || !data.successful) {
    throw new Error("Unexpected transaction result " + JSON.stringify(codes ?? r.status))
  }
  const ledger = await get("/transactions/" + record.hash)
  if (ledger.successful === expectedFailure) throw new Error("Unexpected ledger outcome")
  Object.assign(record,{ledger:ledger.ledger,created_at:ledger.created_at,successful:ledger.successful})
  await writeFile(out, JSON.stringify(log,null,2))
  console.log(label,record.hash,ledger.created_at,record.reason ?? "accepted")
  return record
}

function grant([end,back,amount]) {
  const [to,from] = pair(end,back,payee,issuer)
  const before = Claimant.predicateBeforeRelativeTime
  return Operation.createClaimableBalance({
    asset:Asset.native(), amount,
    claimants:[
      new Claimant(to.destination,before(to.predicate.rel_before)),
      new Claimant(from.destination,Claimant.predicateNot(before(from.predicate.not.rel_before)))
    ]
  })
}

const network = await get("/")
if (network.network_passphrase !== Networks.TESTNET) throw new Error("Wrong network")
console.log("Testnet only. Records:",out.pathname)
const faucet = await fetch("https://friendbot.stellar.org?addr=" + issuer, {signal:AbortSignal.timeout(35000)})
if (!faucet.ok) throw new Error("Friendbot HTTP " + faucet.status)
await faucet.text()
await sleep(1300)
const fund = await send(sponsor,[
  Operation.createAccount({destination:payee, startingBalance:"10"}), ...plans.map(grant)
],"fund")
const claim = index => Operation.claimClaimableBalance({balanceId:fund.balances[index]})
await send(sponsor,[claim(1)],"early",true)
await send(recipient,[claim(0)],"collect")
const deadline = Date.parse(fund.created_at) + 45000
let ready = false
for (let i=0;i<25;i++) {
  const latest = await get("/")
  if (Date.parse(latest.history_latest_ledger_closed_at) >= deadline) { ready = true; break }
  await sleep(2600)
}
if (!ready) throw new Error("No ledger past the recovery cutoff yet")
await send(sponsor,[claim(1),claim(2),claim(3)],"recover")
console.log("Four balances consumed. No secrets persisted.")
