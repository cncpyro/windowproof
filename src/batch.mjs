import {auditDraft, pair} from "./engine.mjs"

// Keep the training inputs identical in the browser and in the CLI.
export function grantExamples(aligned = false) {
  const earliest = 1800000000
  const draft = (name, claimants) => ({name, earliest, latest: earliest + 12, claimants})
  const developer = pair(60, 60)
  if (!aligned) developer[1].predicate.not = {abs_before_epoch: String(earliest + 60)}
  return [
    draft("Developer grant", developer),
    draft("Translation grant", pair(60, aligned ? 60 : 61)),
    draft("Community grant", pair(60, 60))
  ]
}

// A one-second exception in a treasury rule can overlap the first five seconds
// of the recipient's window even when both endpoint creation times are safe.
export function exceptionExample() {
  const claimants = pair(5,5)
  claimants[1].predicate = {or:[
    claimants[1].predicate,
    {and:[{abs_before_epoch:"1009"},{not:{abs_before_epoch:"1008"}}]}
  ]}
  return [{name:"One-second treasury exception", earliest:1000, latest:1012, claimants}]
}

export function reviewGrants(drafts) {
  if (!Array.isArray(drafts) || drafts.length < 1 || drafts.length > 25) {
    throw new Error("Supply a JSON array of 1 to 25 named drafts.")
  }
  const names = new Set()
  const results = drafts.map((item, index) => {
    try {
      const name = item?.name
      if (typeof name !== "string" || !name.trim() || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
        throw new Error("Use a descriptive name of 1 to 80 printable characters.")
      }
      if (names.has(name.trim())) throw new Error("Each draft needs a unique name.")
      names.add(name.trim())
      const {earliest, latest = earliest, claimants} = item
      const draft = {earliest, latest, claimants}
      const {ok, example, range} = auditDraft(draft)
      const first = example.issues[0]
      // Cases in which a party never gets a turn can fail even without a gap or race.
      const risk = ok ? null : {
        delay: example.start - range.first,
        at: first ? first.from - example.start : null,
        kind: first?.kind ?? "unreachable",
        never: example.never
      }
      return {name:name.trim(), draft, ok, risk}
    } catch (error) {
      throw new Error("Draft " + (index + 1) + " — " + error.message)
    }
  })
  return {held:results.filter(r => !r.ok).length, results}
}

export function grantFinding({risk}) {
  if (!risk) return "One eligible party at a time. Each gets a turn."
  const when = risk.delay ? "Created " + risk.delay + "s late" : "Created on time"
  if (risk.kind === "unreachable") return when + " · no turn for " + risk.never.join(", ")
  return when + " · at +" + risk.at + "s " + (risk.kind === "race" ?
    "multiple parties qualify." : "nobody qualifies.")
}
