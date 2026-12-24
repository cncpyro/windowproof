import { audit, auditDraft, pair, sweep } from "./engine.mjs"
import { grantExamples, exceptionExample, reviewGrants, grantFinding } from "./batch.mjs"
import { lookupBalances, readRehearsal, replay, txUrl } from "./horizon.mjs"

const el = id => document.getElementById(id)
const set = (id,value) => { el(id).textContent = value }
function add(parent,tag,content,css="") {
  const n = document.createElement(tag)
  n.textContent = content
  n.className = css
  parent.append(n)
  return n
}
function download(name,value) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+"\n"],{type:"application/json"}))
  a.download = name + ".json"
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function route() {
  const page = ["batch","inspect","proof"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "simulator"
  for (const item of document.querySelectorAll("[data-page]")) {
    const active = item.dataset.page === page
    if (active) item.setAttribute("aria-current","page")
    else item.removeAttribute("aria-current")
    el("page-"+item.dataset.page).hidden = !active
  }
  window.scrollTo(0,0)
}
window.addEventListener("hashchange",route)
route()

// The planned start is a synthetic round Unix second, never the browser clock.
const planned = 1800000000
let draft, report, beforeRepair
function showAt(t) {
  const c=el("cursor")
  c.value=String(Math.max(0,Math.min(t,+c.max)))
  const time=report.start + +c.value
  const win=report.windows.find(w=>time>=w.from && (w.until===null || time<w.until))
  set("now","+"+c.value+" s")
  el("needle").style.left=(100*c.value/c.max)+"%"
  const who=win.eligible[0]
  const message=win.kind==="race"?"Either can claim":win.kind==="gap"?"No one can claim":
    who==="recipient"?"Recipient only":"Treasury only"
  set("can",message)
  c.setAttribute("aria-valuetext","+"+c.value+" seconds. "+message)
  el("can").style.setProperty("--dot",win.kind!=="exclusive"?"#dd6727":who==="recipient"?"#504de7":"#109e8e")
}

function update(keepUndo=false) {
  if (!keepUndo) beforeRepair = undefined
  const end=+el("end").value, lag=+el("lag").value, rule=el("fallback").value
  const back=({fixed:end-lag,after:end,gap:end+1,none:null})[rule]
  const start=planned+lag
  const claimants=pair(end,end)
  if (rule==="none") claimants.pop()
  if (rule==="gap") claimants[1].predicate.not.rel_before=String(end+1)
  if (rule==="fixed") claimants[1].predicate.not={abs_before_epoch:String(planned+end)}
  draft={earliest:start,latest:start,claimants}
  report=audit(claimants,start)
  const range=sweep(claimants,planned,planned+30)
  const passing=range.spans.filter(s=>s.ok).reduce((n,s)=> n+s.through-s.from+1,0)
  set("scanline","Delays from 0 to 30 s  ·  Exclusive handoff at "+passing+" of 31 possible start times.")
  set("lagout",lag+" s")
  set("explain",{
    fixed:"The recipient’s timer starts at ledger creation. Treasury recovery uses the original calendar deadline.",
    after:"Both rules start at ledger creation. A delay shifts both deadlines together.",
    gap:"Treasury recovery starts one second after the recipient’s claim expires.",
    none:"If the recipient misses the deadline, there is no recovery rule."
  }[rule])
  const issue=report.issues[0]
  const sole=issue?.until===null
  const width=issue && !sole ? issue.until-issue.from : 0
  set("result",!issue?"Exclusive handoff":sole?"No recovery path":width+"-second "+(issue.kind==="gap"?"gap":"overlap"))
  set("detail",!issue?("Only the treasury can claim from +"+end+" s onward."):
    sole?"An unclaimed balance becomes unreachable at +"+end+" s.":
    (issue.kind==="gap"?"Neither account":"Either account")+" can claim from +"+(issue.from-start)+" s until +"+(issue.until-start)+" s.")
  el("verdict").classList.toggle("ok",report.ok)
  el("repair").hidden=report.ok && !beforeRepair && range.ok
  set("repair",beforeRepair?"Undo fix":report.ok?"Align clocks":"Fix handoff")
  const max=end*1.5
  el("cursor").max=max
  const pct=n=>100*n/max+"%"
  set("rt","0 – "+end+" s")
  set("st",back===null?"No access":"From +"+back+" s")
  el("recipient").style.width=pct(end)
  el("sponsor").hidden=back===null
  el("sponsor").style.left=pct(back ?? max)
  el("sponsor").style.right="0"
  const shade=el("overlay")
  shade.hidden=!issue
  if (issue) {
    shade.style.left=pct(issue.from-start)
    shade.style.width=pct(sole?max-end:width)
  }
  el("ticks").replaceChildren()
  for (let i=0;i<=3;i++) add(el("ticks"),"span","+"+i*end/2+" s")
  showAt(issue?issue.from-start:end)
}
for (const id of ["lag","end","fallback"]) el(id).oninput=()=>update()
el("repair").onclick=()=>{
  if (beforeRepair) { el("fallback").value=beforeRepair; update() }
  else { beforeRepair=el("fallback").value; el("fallback").value="after"; update(true) }
}
el("reset").onclick=()=>{
  el("end").value="60"
  el("lag").value="12"
  el("fallback").value="fixed"
  update()
}
el("cursor").oninput=e=>showAt(+e.target.value)
el("prev").onclick=()=>showAt(+el("cursor").value-1)
el("next").onclick=()=>showAt(+el("cursor").value+1)
el("export").onclick=()=>download("windowproof-simulation",{
  source:"Hypothetical. Timing only.", draft, report, sensitivity:sweep(draft.claimants,planned,planned+30)
})
el("viewdraft").onclick=()=>openDraft(draft)
update()

const brief=name=>name.length>24?name.slice(0,6)+"…"+name.slice(-6):name
const badge=(parent,ok,label)=>add(parent,"span",label,"status"+(ok?" ok":""))
function format(a) {
  if (a.ok) return "Exclusive"
  const i=a.issues[0]
  if (!i) return "Unreachable role"
  if (i.until===null) return i.kind==="gap"?"Permanent gap":"Open-ended race"
  return (i.until-i.from)+" s "+(i.kind==="gap"?"gap":"overlap")
}
function checkDraft() {
  const area=el("analysis")
  area.replaceChildren()
  el("savecheck").disabled=true
  el("savejson").disabled=true
  try {
    const data=JSON.parse(el("json").value)
    const {example:r,range,ok}=auditDraft(data)
    const state=ok?"Exclusive across the selected creation range":"Timing conflict found"
    add(area,"div",state,"notice "+(ok?"ok":"warn"))
    add(area,"p",(ok?"Example":"First counterexample")+" at creation second "+r.start+". End times are exclusive.")
    for (const w of r.windows) {
      const row=add(area,"div","","record")
      const times=add(row,"div","+"+(w.from-r.start)+" s to "+(w.until===null?"∞":"+"+(w.until-r.start)+" s"))
      add(times,"small",w.eligible.map(brief).join(" + ")||"Nobody").title=w.eligible.join(" + ")
      badge(row,w.kind==="exclusive",w.kind)
    }
    if (r.never.length) add(area,"p","Never eligible · "+r.never.map(brief).join(", "))
    if (range.last>range.first) {
      const d=add(area,"details","")
      add(d,"summary","All creation times · "+range.spans.length+" intervals")
      for (const s of range.spans) add(d,"p",s.from+" – "+s.through+" inclusive · "+(s.ok?"exclusive":s.firstIssue?.kind||"unreachable role"))
    }
    const clean={earliest:range.first,latest:range.last,claimants:data.claimants.map(({destination,predicate})=>({destination,predicate}))}
    el("savejson").onclick=()=>download("windowproof-draft",clean)
    el("savecheck").onclick=()=>download("windowproof-audit",{draft:clean,range,example:r,ok})
    el("savecheck").disabled=false
    el("savejson").disabled=false
  } catch (e) {
    add(area,"div",e instanceof SyntaxError?"Invalid JSON. Check the draft and try again.":e.message,"notice warn")
  }
}
function openDraft(data,scroll=true) {
  el("json").value=JSON.stringify(data,null,2)
  checkDraft()
  if (scroll) {
    location.hash="inspect"
    if (innerWidth<=760) setTimeout(()=>el("json").scrollIntoView({block:"center"}),60)
  }
}
el("analyze").onclick=checkDraft

// Batch results are independent of single-draft edits and the testnet history.
let batchRequest = 0
async function displayBatch(mode, file) {
  const request = ++batchRequest
  const list = el("batch-results"), summary = el("batch-summary")
  const save = el("batch-export")
  const custom = mode === "local", aligned = mode === "aligned"
  save.disabled = true
  save.onclick = null
  list.replaceChildren()
  const starts = el("batch-starts")
  starts.replaceChildren()
  set("batch-context", custom ? "Local file · timing only" :
    "Synthetic example · 60 seconds to claim · creation can be up to 12 seconds late. " +
    (aligned ? "Treasury recovery now begins exactly when each recipient’s window ends." :
      "Compare the original drafts with aligned deadlines. No transactions are sent."))
  for (const name of ["original", "aligned", "middle"]) el("batch-"+name).setAttribute("aria-pressed", String(name === mode))
  summary.textContent = "Checking timing…"
  summary.className = ""
  try {
    if (custom && file.size > 256 * 1024) throw new Error("Choose a JSON file up to 256 KB.")
    const drafts = custom ? JSON.parse(await file.text()) : mode === "middle" ? exceptionExample() : grantExamples(aligned)
    if (request !== batchRequest) return
    const {held, results} = reviewGrants(drafts)
    if (mode === "middle") {
      const {earliest,latest,claimants} = drafts[0]
      const unsafe = []
      for (let t=earliest;t<=latest;t++) if (!audit(claimants,t).ok) unsafe.push(t)
      const endpoints = [earliest,latest].filter(t=>!unsafe.includes(t)).length
      set("batch-context","Synthetic grant · The recipient gets five seconds. An exception lets the treasury claim at second 1008. " +
        endpoints+" of 2 endpoint checks pass. Checking all "+(latest-earliest+1)+" start times finds "+
        unsafe.length+" unsafe starts. Select a start time to see who can claim.")
      for (let t=earliest;t<=latest;t++) {
        const overlap=unsafe.includes(t)
        const b=add(starts,"button",String(t),overlap?"needs-review":"timing-pass")
        add(b,"span",overlap?"Race":"Pass")
        b.onclick=()=>openDraft({earliest:t,claimants})
      }
    }
    summary.className = held ? "needs-review" : "timing-pass"
    summary.textContent = held ? held + " of " + results.length + (held===1 ? " needs review" : " need review") :
      "Timing checks passed for " + results.length + (results.length === 1 ? " draft" : " drafts")
    for (const grant of results) {
      const row = add(list,"div","","batch-row")
      add(row,"strong",grant.ok ? "Pass" : "Hold",grant.ok ? "timing-pass" : "needs-review")
      const body = add(row,"div","")
      add(body,"h3",grant.name)
      add(body,"p",grantFinding(grant))
      const button = add(row,"button","Inspect →","link")
      button.setAttribute("aria-label","Inspect " + grant.name)
      button.onclick = () => openDraft(grant.draft)
    }
    save.onclick = () => download("windowproof-batch",{source: custom ? "Local file" : "Synthetic " + mode, held, results})
    save.disabled = false
  } catch (error) {
    if (request !== batchRequest) return
    summary.className = "needs-review"
    summary.textContent = error instanceof SyntaxError ? "Invalid JSON. No result." : error.message
  }
}
el("batch-original").onclick = () => displayBatch("original")
el("batch-aligned").onclick = () => displayBatch("aligned")
el("batch-middle").onclick = () => displayBatch("middle")
el("batch-load").onclick = () => el("batch-file").click()
el("batch-file").onchange = event => {
  const file = event.target.files[0]
  if (file) displayBatch("local",file)
  event.target.value = ""
}
el("batch-sample").onclick = () => download("windowproof-example",grantExamples())
displayBatch("original")
el("json").oninput=()=>{
  set("analysis","Draft changed. Check it again to update the result.")
  el("savecheck").disabled=el("savejson").disabled=true
}
const mixed={earliest:planned,latest:planned+120,claimants:pair(60,60)}
mixed.claimants[1].predicate.not={abs_before_epoch:String(planned+60)}
el("mixed").onclick=()=>openDraft(mixed)
el("gap").onclick=()=>openDraft({earliest:planned,claimants:pair(60,61)})
el("lost").onclick=()=>openDraft({earliest:planned,claimants:pair(60,60).slice(0,1)})
el("safe").onclick=()=>openDraft({earliest:planned,latest:planned+120,claimants:pair(60,60)})
openDraft(mixed,false)

let rehearsalRows
el("lookup").onclick=async()=>{
  const found=el("found")
  found.replaceChildren()
  const input=el("hash")
  const id=input.value.trim().toLowerCase()
  input.disabled=el("lookup").disabled=el("sampletx").disabled=true
  set("lookupnote","Requesting public operations…")
  try {
    const {list,recorded,reason}=await lookupBalances(id,rehearsalRows)
    set("lookupnote",recorded ? "Live verification unavailable ("+reason+"). Showing four recorded testnet balances only." :
      list.length ? "Live Horizon lookup · "+list.length+" created balances. Select one to inspect.":"No successful balance creation found in this transaction.")
    list.forEach((o,i)=>{
      const b=add(found,"button",(recorded?"Recorded ":"")+(i+1)+" · "+o.amount+" "+(o.asset==="native"?"XLM":brief(o.asset))+" · "+format(o.report),"link")
      b.onclick=()=>openDraft({earliest:o.report.start,claimants:o.claimants})
    })
  } catch (e) { set("lookupnote",e.message+". When offline, try the included examples.") }
  finally { input.disabled=el("lookup").disabled=el("sampletx").disabled=false }
}
el("hash").oninput=()=>{el("found").replaceChildren();set("lookupnote","")}
el("hash").onkeydown=e=>{if(e.key==="Enter")el("lookup").click()}

function renderEvidence(rows) {
  const {grants,events,payee}=replay(rows)
  const area=el("ledger")
  area.replaceChildren()
  const log=add(area,"div","","card pad")
  add(log,"h2","Five claim attempts across four balances")
  add(log,"p","One early rejection and four observed credits. All five outcomes match the time rules.")
  const items=[
    ["Created four balances","26 test XLM split across four grants."],
    ["Early recovery blocked","The treasury tried to take back 11 test XLM before its 45-second deadline."],
    ["Recipient collected","Stellar credited the recipient with 7 test XLM."],
    ["Treasury recovered the rest","Three separate credits of 11, 3 and 5 test XLM."]
  ]
  for (const [i,t] of rows.entries()) {
    const row=add(log,"div","","record")
    const time=(Date.parse(t.created_at)-Date.parse(rows[0].created_at))/1000
    add(row,"span","+"+time+" s","mono")
    const title=add(row,"div","")
    add(title,"b",items[i][0])
    add(title,"small",items[i][1])
    const a=add(row,"a","Ledger "+t.ledger+" ↗")
    a.href=txUrl(t.hash)
    a.target="_blank"; a.rel="noopener noreferrer"
  }
  const compare=add(area,"div","","card pad")
  add(compare,"h2","Inspect the rules Stellar recorded")
  add(compare,"p","The last two grants have deliberate one-second errors. The ledger recorded those rules. Neither balance was claimed during its one-second interval.")
  for (const g of grants) {
    const row=add(compare,"div","","record")
    add(row,"b",Number(g.amount)+" XLM")
    const summary=add(row,"div","")
    badge(summary,g.analysis.ok,format(g.analysis))
    const attempts=events.filter(e=>e.index===g.index).map(e=>(e.who===payee?"Recipient":"Treasury")+(e.successful?" credited":" blocked")+" at +"+e.elapsed+" s")
    add(summary,"small",attempts.join(" · "))
    const b=add(row,"button","Inspect rules →","link")
    b.onclick=()=>openDraft({earliest:g.analysis.start,claimants:g.claimants})
  }
  set("teaser","Five claim attempts. One early rejection. Four verified credits.")
}

async function initEvidence() {
  const origin=el("origin")
  el("recheck").disabled=el("sampletx").disabled=true
  try {
    const rows=await fetch("evidence/testnet.json").then(r=>r.json())
    renderEvidence(rows)
    rehearsalRows=rows
    const saved="Recorded Stellar testnet results · "+rows[0].created_at.replace("T"," ").replace("Z"," UTC")
    set("origin",saved)
    el("sampletx").onclick=()=>{ el("hash").value=rows[0].hash; el("lookup").click() }
    el("recheck").onclick=async()=>{
      el("recheck").disabled=true
      origin.className="notice"
      set("origin","Comparing transaction IDs, operations, ledger times and account credits with Horizon…")
      try {
        const fresh=await readRehearsal(rows.map(t=>t.hash))
        if (JSON.stringify(fresh)!==JSON.stringify(rows)) throw new Error("Returned records differ")
        renderEvidence(fresh)
        origin.className="notice ok"
        set("origin","Matched all four transactions and five claim outcomes on Stellar testnet · "+new Date().toLocaleTimeString())
      } catch(e) {
        origin.className="notice warn"
        set("origin","Live verification unavailable ("+e.message+"). Showing the original recording only.")
      } finally { el("recheck").disabled=false }
    }
    el("recheck").disabled=el("sampletx").disabled=false
  } catch {
    origin.className="notice warn"
    set("origin","The evidence could not be loaded or verified. Use node serve.mjs to open the demo.")
  }
}
initEvidence()
