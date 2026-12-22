// The public API uses Horizon's claim predicates. All times are integer Unix seconds.
function requireThat(ok, message) {
  if (!ok) throw new TypeError(message)
}

function seconds(value, label = "time") {
  const n = typeof value === "string" && /^\d{1,19}$/.test(value) ? Number(value) : value
  requireThat(Number.isSafeInteger(n) && n >= 0, "Use nonnegative safe integer seconds for " + label)
  return n
}

function absolute(p) {
  let t
  if ("abs_before" in p) {
    const s = p.abs_before
    requireThat(typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s), "Expected a UTC timestamp")
    t = seconds(Date.parse(s) / 1000)
    requireThat(new Date(t * 1000).toISOString().replace(".000Z", "Z") === s, "Invalid calendar date")
  }
  if ("abs_before_epoch" in p) {
    const n = seconds(p.abs_before_epoch)
    requireThat(t === undefined || n === t, "Conflicting absolute times")
    t = n
  }
  return t
}

// Compile once. Every known leaf is constant between consecutive cut points.
function compile(p, clock, depth = 1) {
  requireThat(depth <= 4, "Stellar permits at most four levels of predicates")
  requireThat(p && typeof p === "object" && !Array.isArray(p), "Expected a predicate object")
  const keys = Object.keys(p)
  if (keys.length && keys.every(k => k === "abs_before" || k === "abs_before_epoch")) {
    const t = absolute(p)
    clock.fixed.add(t)
    return (time) => time < t
  }
  requireThat(keys.length === 1, "Use exactly one predicate per object")
  const op = keys[0]
  if (op === "rel_before") {
    const t = seconds(p[op], op)
    clock.offsets.add(t)
    return (time, start) => time - start < t
  }
  if (op === "not") {
    const child = compile(p.not, clock, depth + 1)
    return (time, start) => !child(time, start)
  }
  if (op === "and" || op === "or") {
    requireThat(Array.isArray(p[op]) && p[op].length === 2, op + " needs two predicates")
    const [a,b] = p[op].map(item => compile(item, clock, depth + 1))
    return op === "and"
      ? (time, start) => a(time, start) && b(time, start)
      : (time, start) => a(time, start) || b(time, start)
  }
  requireThat(op === "unconditional" && p.unconditional === true, "Unsupported or malformed claim predicate")
  return () => true
}

function prepare(claimants) {
  requireThat(Array.isArray(claimants) && claimants.length >= 1 && claimants.length <= 10, "Expected 1–10 claimants")
  const clock = { fixed: new Set(), offsets: new Set([0]) }
  const names = new Set()
  const rules = claimants.map(c => {
    requireThat(typeof c?.destination === "string" && /^(G[A-Z2-7]{55}|[a-z][a-z0-9_-]{0,30})$/.test(c.destination),
      "Use public G addresses or lowercase role labels")
    requireThat(!names.has(c.destination), "Duplicate destination")
    names.add(c.destination)
    return { who: c.destination, test: compile(c.predicate, clock) }
  })
  return { rules, ...clock }
}

const sorted = s => [...s].sort((a,b) => a-b)
function scan({rules, fixed, offsets}, start) {
  const cuts = new Set([...fixed].filter(t => t >= start))
  for (const offset of offsets) cuts.add(seconds(start + offset, "deadline"))
  const points = sorted(cuts)
  const windows = []
  const seen = new Set()
  for (const [i, from] of points.entries()) {
    const until = points[i + 1] ?? null
    const eligible = rules.filter(r => r.test(from, start)).map(r => r.who)
    eligible.forEach(who => seen.add(who))
    const prev = windows.at(-1)
    if (prev && prev.eligible.join(",") === eligible.join(",")) {
      prev.until = until
      continue
    }
    const kind = eligible.length === 0 ? "gap" : eligible.length > 1 ? "race" : "exclusive"
    windows.push({ from, until, eligible, kind })
  }
  const never = rules.map(r => r.who).filter(name => !seen.has(name))
  const issues = windows.filter(w => w.kind !== "exclusive")
  return { start, windows, issues, never, ok: issues.length === 0 && never.length === 0 }
}

export function audit(claimants, createdAt) {
  return scan(prepare(claimants), seconds(createdAt, "creation time"))
}

// As creation moves, a relative boundary can cross a fixed one only at
// createdAt = absolute - offset. Check equality and the first integer after it.
// Between these pivots, all truth vectors occur in precisely the same order.
export function sweep(claimants, first, last) {
  const model = prepare(claimants)
  first = seconds(first, "earliest creation")
  last = seconds(last, "latest creation")
  requireThat(first <= last, "Creation range is reversed")
  seconds(last + Math.max(...model.offsets), "latest deadline")
  const pivots = new Set([first])
  for (const abs of model.fixed) {
    for (const offset of model.offsets) {
      const equal = abs - offset
      for (const t of [equal, equal + 1]) if (t > first && t <= last) pivots.add(t)
    }
  }
  const times = sorted(pivots)
  const spans = times.map((from,i) => {
    const report = scan(model, from)
    return { from, through: times[i+1] === undefined ? last : times[i+1]-1, ok: report.ok,
      firstIssue: report.issues[0] ?? null, never: report.never }
  })
  return { first, last, ok: spans.every(r => r.ok), spans }
}

export function pair(secondsToClaim, returnAfter, recipient = "recipient", sponsor = "treasury") {
  return [
    { destination: recipient, predicate: { rel_before: String(seconds(secondsToClaim)) } },
    { destination: sponsor, predicate: { not: { rel_before: String(seconds(returnAfter)) } } }
  ]
}

export function auditDraft({claimants, earliest, latest = earliest}) {
  const range = sweep(claimants, earliest, latest)
  const at = range.spans.find(s => !s.ok)?.from ?? range.first
  return { ok: range.ok, range, example: audit(claimants, at) }
}
