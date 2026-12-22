import test from "node:test"
import assert from "node:assert/strict"
import { audit, auditDraft, sweep, pair } from "../src/engine.mjs"

const rel = n => ({rel_before:String(n)})
const abs = n => ({abs_before_epoch:String(n)})
const yes = {unconditional:true}
const not = a => ({not:a})
const rules = (...predicates) => predicates.map((predicate,i) => ({destination:"role" + i, predicate}))
const at = (r,t) => r.windows.find(w => t>=w.from && (w.until===null || t<w.until))?.eligible

test("strict before and inclusive return at equality", () => {
  const r = audit(pair(60,60), 1000)
  assert.equal(r.ok,true)
  assert.deepEqual(at(r,1059), ["recipient"])
  assert.deepEqual(at(r,1060), ["treasury"])
  assert.equal(r.windows.at(-1).until, null)
})

test("one second on each side of equality changes the result", () => {
  const a = audit(pair(60,59),1000), b = audit(pair(60,61),1000)
  assert.deepEqual(a.issues,[{from:1059,until:1060,kind:"race",eligible:["recipient","treasury"]}])
  assert.deepEqual(b.issues,[{from:1060,until:1061,kind:"gap",eligible:[]}])
})

test("sole expiring claimant can strand a balance permanently", () => {
  assert.deepEqual(audit(rules(rel(17)),10).issues,[{from:27,until:null,kind:"gap",eligible:[]}])
})

test("dead recipient flagged even when fallback covers all time", () => {
  assert.deepEqual(audit(rules(abs(11),not(abs(11))),11).never,["role0"])
  assert.equal(audit(pair(0,0),0).ok,false)
})

test("nested disjoint windows and complements", () => {
  const outside = {or:[rel(10), not(abs(120))]}
  const inside = {and:[not(rel(10)), abs(120)]}
  const r = audit(rules(outside,inside),100)
  assert.equal(r.ok,true)
  assert.deepEqual(r.windows.map(w=>w.from),[100,110,120])
  assert.deepEqual(at(r,119),["role1"])
})

test("equal boundaries can collapse adjacent windows", () => {
  assert.equal(audit(rules({or:[abs(9),not(rel(9))]}),0).windows.length,1)
})

test("range sweep finds first counterexample without stepping through the years", () => {
  const claimants = rules(rel(60),not(abs(1060)))
  const r = auditDraft({claimants,earliest:1000,latest:9000000000})
  assert.equal(r.ok,false)
  assert.equal(r.example.start,1001)
  assert.equal(r.example.issues[0].kind,"race")
  assert.equal(r.range.spans.length,4)
  assert.equal(sweep(pair(60,60),1000,9000000000).ok,true)
})

test("Horizon ISO timestamp and matching epoch", () => {
  const p = {abs_before:"2027-01-01T00:00:00Z",abs_before_epoch:"1798761600"}
  assert.equal(audit(rules(p),0).issues[0].from,1798761600)
  assert.throws(()=>audit(rules({...p,abs_before_epoch:"1"}),0),/Conflicting/)
  assert.throws(()=>audit(rules({abs_before:"2027-02-30T00:00:00Z"}),0),/date/)
})

test("malformed input never gets an all-clear", () => {
  for (const p of [null,{},[],{or:[]},{and:[yes]},not(null),not(not(not(not(yes)))),{unconditional:1},
    {unconditional:true,rel_before:"3"},{rel_before:-1},{rel_before:"3.1"},{abs_before_epoch:"999999999999999999"}]) {
    assert.throws(()=>audit(rules(p),0))
  }
  assert.throws(()=>audit([],0))
  assert.throws(()=>audit(rules(...Array(11).fill(yes)),0))
  assert.throws(()=>audit(pair(1,2,"ab","ab"),0))
  assert.throws(()=>audit(pair(1,2,"<svg>","ab"),0))
  assert.throws(()=>sweep(pair(3,5),6,5))
  assert.throws(()=>sweep(pair(3,5),6,Number.MAX_SAFE_INTEGER))
})

// A slow, independent point evaluator checks a bounded domain. Every generated
// cut is <= 32, so the extra samples cover the infinite tail as well.
function evalAt(p,start,t) {
  if (p.unconditional) return true
  if (p.not) return !evalAt(p.not,start,t)
  if (p.or) return p.or.some(x=>evalAt(x,start,t))
  if (p.and) return p.and.every(x=>evalAt(x,start,t))
  return t < (p.abs_before_epoch !== undefined ? +p.abs_before_epoch : start + +p.rel_before)
}
test("300 seeded predicate trees match an exhaustive per-second oracle", () => {
  let seed = 149
  const roll = n => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) >>> 8) % n
  function tree(depth) {
    const n = roll(depth ? 6 : 3)
    if (n === 0) return yes
    if (n === 1) return rel(roll(21))
    if (n === 2) return abs(roll(22))
    if (n === 3) return not(tree(depth-1))
    return {[n===4 ? "or" : "and"]:[tree(depth-1),tree(depth-1)]}
  }
  for (let i=0;i<300;i++) {
    const cs=rules(...Array.from({length:1+roll(4)},()=>tree(3)))
    const range=sweep(cs,0,12)
    for (let start=0; start<=12; start++) {
      const r=audit(cs,start)
      let exclusive=true
      const seen=new Set()
      for(let t=start;t<=33;t++) {
        const names=cs.filter(c=>evalAt(c.predicate,start,t)).map(c=>c.destination)
        assert.deepEqual(at(r,t),names)
        names.forEach(n=>seen.add(n))
        if(names.length!==1) exclusive=false
      }
      const pass=exclusive && seen.size===cs.length
      assert.equal(r.ok,pass)
      assert.equal(range.spans.find(s=>s.from<=start && s.through>=start).ok,pass)
    }
  }
})
