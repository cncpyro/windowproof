import { audit } from "./engine.mjs"

export const horizon = "https://horizon-testnet.stellar.org"
export const txUrl = hash => {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Enter a 64-character testnet transaction ID")
  return horizon + "/transactions/" + hash
}
const select = (obj, names) => Object.fromEntries(names.split(" ").filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]))

async function get(url) {
  const r = await fetch(url,{signal:AbortSignal.timeout(15000),cache:"no-store",redirect:"error",credentials:"omit"})
  if (!r.ok) throw new Error("Horizon replied HTTP " + r.status)
  return r.json()
}
export async function inspectTx(hash) {
  const url = txUrl(hash)
  const page = await get(url + "/operations?limit=200&include_failed=true")
  const ops = page._embedded.records
  if (ops.length >= 200 || ops.some(op => op.transaction_hash !== hash)) throw new Error("Incomplete or mismatched operation list")
  return ops.filter(op=>op.type === "create_claimable_balance" && op.transaction_successful).map(op => ({
    ...select(op,"id asset amount created_at claimants transaction_hash"),
    report:audit(op.claimants, Date.parse(op.created_at)/1000)
  }))
}

// A saved rehearsal can outlive Horizon's history. Never substitute it for another ID.
export async function lookupBalances(hash, recording, read = inspectTx) {
  const sample = Boolean(recording?.[0]?.hash && hash === recording[0].hash)
  try {
    const list = await read(hash)
    if (sample && list.length !== 4) throw new Error("The live rehearsal record is incomplete")
    return {list, recorded:false}
  } catch (error) {
    if (!sample) throw error
    const {grants} = replay(recording)
    const list = grants.map(({amount, claimants, analysis}) =>
      ({asset:"native", amount, claimants, report:analysis}))
    return {list, recorded:true, reason:error.message}
  }
}

// Keep only the public facts used in the replay. Never follow remote links.
async function load(hash) {
  const url = txUrl(hash)
  const [tx, page] = await Promise.all([get(url),get(url+"/operations?include_failed=true&limit=200")])
  if (tx.hash !== hash || page._embedded.records.length !== tx.operation_count) throw new Error("Incomplete transaction")
  const effects = tx.successful ? (await get(url+"/effects?limit=200"))._embedded.records : []
  if (effects.length >= 200) throw new Error("Evidence page too large")
  return {
    ...select(tx,"hash ledger created_at successful source_account"),
    ...(tx.successful ? {} : {result_xdr:tx.result_xdr}),
    operations:page._embedded.records.map(o=>select(o,"id transaction_hash type source_account asset amount claimants claimant balance_id")),
    effects:effects.filter(e=>["claimable_balance_created","claimable_balance_claimed","account_credited"].includes(e.type))
      .map(e=>select(e,"id type account balance_id asset asset_type amount"))
  }
}

export async function readRehearsal(ids) {
  if (!Array.isArray(ids) || ids.length !== 4 || new Set(ids).size !== 4) throw new Error("Expected four distinct transaction IDs")
  ids.forEach(txUrl)
  const rows = []
  for (const id of ids) rows.push(await load(id))
  return rows
}

function check(ok, msg) {
  if (!ok) throw new Error("Evidence mismatch • " + msg)
}
const epoch = row => Date.parse(row.created_at)/1000
function effectsFor(tx,op) {
  return tx.effects.filter(e => BigInt(e.id.split("-")[0]) === BigInt(op.id))
}

// Fixed layout only: classic txFAILED, one opINNER, CLAIM_CLAIMABLE_BALANCE,
// CLAIM_CLAIMABLE_BALANCE_CANNOT_CLAIM, ext v0. First 8 bytes are the fee.
function denied(value) {
  const raw = Uint8Array.from(atob(value),c=>c.charCodeAt(0))
  if (raw.length !== 32) return false
  const view = new DataView(raw.buffer)
  return [-1,1,0,15,-2,0].every((n,i)=>view.getInt32(8 + i*4) === n)
}

export function replay(rows) {
  check(rows.length === 4 && new Set(rows.map(t=>t.hash)).size === 4,"transaction count")
  const [fund,early,collect,recover] = rows
  for (const [i,tx] of rows.entries()) {
    txUrl(tx.hash)
    check(tx.operations.length === [5,1,1,3][i] && tx.operations.every(o=>o.transaction_hash === tx.hash),"operation set")
    check(tx.successful === (i !== 1),"outcome")
    check(Number.isSafeInteger(epoch(tx)) && (!i || tx.ledger > rows[i-1].ledger && epoch(tx)>epoch(rows[i-1])),"ledger order")
  }
  check(denied(early.result_xdr), "expected CANNOT_CLAIM")
  check(fund.operations[0].type === "create_account", "recipient setup")
  const sponsor=fund.source_account, payee=collect.source_account
  check(sponsor !== payee,"distinct claimant accounts")
  const grants = fund.operations.slice(1).map((op,i) => {
    check(op.type === "create_claimable_balance" && op.source_account === sponsor && op.asset === "native","funding")
    const created=effectsFor(fund,op).filter(e=>e.type === "claimable_balance_created")
    check(created.length===1 && created[0].asset === "native" && created[0].amount === op.amount,"balance creation")
    check(op.claimants.length===2 && op.claimants[0].destination===payee && op.claimants[1].destination===sponsor,"roles")
    const analysis=audit(op.claimants,epoch(fund))
    return { index:i, id:created[0].balance_id, amount:op.amount, claimants:op.claimants, analysis }
  })
  check(new Set(grants.map(g=>g.id)).size===4,"duplicate balance")
  const events = []
  const spent = new Set()
  for (const [index,tx] of [early,collect,recover].entries()) {
    for (const [j,op] of tx.operations.entries()) {
      const g = grants[[[1],[0],[1,2,3]][index][j]]
      const who = index===1 ? payee : sponsor
      check(op.type==="claim_claimable_balance" && op.balance_id===g.id && op.claimant===who && op.source_account===who,"claim reference")
      check(!spent.has(g.id),"balance already spent")
      const t=epoch(tx)
      const window=g.analysis.windows.find(w=>t>=w.from && (w.until===null || t<w.until))
      check(window && window.eligible.includes(who)===tx.successful,"prediction disagrees with result")
      if (tx.successful) {
        const effects=effectsFor(tx,op)
        check(effects.some(e=>e.type==="claimable_balance_claimed" && e.account===who && e.balance_id===g.id &&
          e.asset==="native" && e.amount===g.amount),"claim effect")
        check(effects.some(e=>e.type==="account_credited" && e.account===who &&
          e.asset_type==="native" && e.amount===g.amount),"native account credit")
        spent.add(g.id)
      }
      events.push({ index:g.index, who, elapsed:t-epoch(fund), successful:tx.successful, hash:tx.hash, ledger:tx.ledger })
    }
  }
  check(spent.size===4, "incomplete recovery")
  return {grants,events,sponsor,payee}
}
