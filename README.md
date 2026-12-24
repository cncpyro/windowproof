# Windowproof

[**Open Windowproof**](https://cncpyro.github.io/windowproof/) · [Review a batch](https://cncpyro.github.io/windowproof/#batch) · [Watch the one-minute demo with captions](https://cncpyro.github.io/windowproof/demo/)

**Who can take this Stellar payout if the ledger closes a second late?**

A grant operator gives a developer 60 seconds to collect. The developer’s window starts when the balance is created. The treasury’s fallback starts at a fixed time. If the ledger closes 12 seconds late, both parties can claim the entire grant for 12 seconds. Only the first successful claim gets it.

Windowproof shows the first conflicting second, the accounts involved and how to align the rules. It also flags gaps, permanently inaccessible balances and claimants who never get a turn. Use the visual simulator, inspect a real Stellar testnet transaction, or check an unsigned transaction file before signing.

[Video file](demo/Windowproof.mp4) · [Transcript](demo/Windowproof.srt) · [Ledger evidence](#stellar-testnet-evidence)

![A 12-second overlap between the recipient and the treasury](demo/desktop.png)

## How to run

From the repository root, use Node.js 22.12 or newer. The app requires no package installation, wallet, environment variables or API credentials.

```sh
node serve.mjs
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). Use Ctrl+C to stop the server. The optional `PORT` variable can select a different port. For a standalone file, run `node bundle.mjs` and open the resulting Windowproof.html.

### Try it in one minute

1. Move the creation delay to zero, then forward by one second. At +59 both accounts qualify. At +60 only the treasury qualifies.
2. Select **Fix handoff**. The treasury now uses the exact complement of the recipient’s relative cutoff. Try any delay. Use **Undo fix** to compare. This changes only the simulated draft.
3. Open **Testnet evidence** and click **Recheck with Horizon**. The client compares four real transactions against the bundled record. It checks a rejection and four individual account credits.
4. Open **Inspect rules** and choose **Use rehearsal ID**. Select the third or fourth balance. The grants contain deliberate one-second errors. Change a predicate, run **Check rules**, and export the analysis. If Horizon cannot return the complete rehearsal, the inspector labels the four bundled balances as recorded. Other IDs never receive this fallback.
5. In [Batch review](https://cncpyro.github.io/windowproof/#batch), choose **Test the endpoints**. In this separate synthetic example, the recipient gets five seconds and a treasury exception permits a claim at second 1008. Both endpoint starts (1000 and 1012) look safe. Windowproof flags an overlap for starts 1004 through 1008. Select **Inspect** to see the first conflict. An independent check of all thirteen creation seconds is in [the test](test/batch.test.mjs).

## Stellar testnet evidence

Four transactions from a fresh rehearsal on December 22, 2026, UTC. Test XLM has no monetary value. Times below are relative to the ledger that created the balances.

| Elapsed | Network result | Independent Horizon link |
| --- | --- | --- |
| 0 s | Created the recipient account and four native claimable balances worth 7, 11, 3 and 5 test XLM | [Creation and rules](https://horizon-testnet.stellar.org/transactions/7e6c0270b75c618db23bedbe4f116b591cf8859cea199b0028c4979bb2e4f4e1/operations) |
| 5 s | Rejected early treasury recovery of the 11 XLM balance with CANNOT_CLAIM | [Failed transaction](https://horizon-testnet.stellar.org/transactions/ad84e56feacb5c8bd4b3510234ec1510e570a35303fc0cd93838f97b8e78cb61) |
| 10 s | Recipient claimed 7 XLM | [Recipient credit](https://horizon-testnet.stellar.org/transactions/a717701c77f2e0ba851581d740b7f03daada62bd7dc422ac1f6c3ef4101b6f9c/effects) |
| 50 s | Treasury claimed the remaining 11, 3 and 5 XLM in one transaction | [Three treasury credits](https://horizon-testnet.stellar.org/transactions/03b8d9a39c1f5b143612b13338fbbbe63cbef7005900df4c3d78020ee8e210cd/effects) |

The 3 XLM rule overlaps from +29 to +30. The 5 XLM rule has a gap from +30 to +31. These are deductions from the recorded predicates. Neither balance was claimed during its one-second interval. The failure occurred on the separate 11 XLM balance. In this rehearsal the treasury submitted a claim after expiration. Stellar does not automatically return an unclaimed balance.

```sh
node --test
node verify.mjs --offline
node verify.mjs
```

The first two commands stay offline. The third fetches public data from Stellar's Horizon testnet and compares selected fields with [the recording](evidence/testnet.json). It checks operation IDs, balance IDs, predicates, ledger times, claimants, amounts, claim effects, credit effects and the specific failure in a classic single-operation result. Testnet resets and data retention can remove live history. The offline replay can still run. It relies on the included recording. The live verifier trusts Horizon and is not a consensus verifier.

## Which grants would you hold before signing?

[Open the three-draft review](https://cncpyro.github.io/windowproof/#batch). A grants team intends to give each recipient exactly 60 seconds. A ledger may create a balance up to 12 seconds later than planned. Simply checking the rules at the planned time misses the first problem.

| Synthetic draft | Finding over all 13 possible start times |
| --- | --- |
| Developer | Hold. If creation slips one second, both parties can claim at second 59. Only one can collect. |
| Translation | Hold. Neither party can claim at second 60 because recovery starts a second late. |
| Community | Pass. The recipient expires exactly when recovery begins. |

Select **Aligned deadlines**. Using the same relative cutoff for both parties clears all three timing checks. **Inspect** opens the exact rules behind a finding. These examples are separate from the real testnet transactions above. No wallet, network connection or funds are required for the analysis.

Run each command separately. The first intentionally exits with status 1. The second exits with 0.

```sh
node examples/review-grants.mjs
node examples/review-grants.mjs --aligned
```

For your own drafts, download the example JSON under **Check your own drafts**. Each array item is a single draft as described below with a unique `name`. Open the edited file locally in the browser (up to 256 KB) or run `node examples/review-grants.mjs path/to/batch.json`. Both interfaces use the same [timing checks](src/batch.mjs) on 1–25 drafts. A hold means review the timing before signing. An invalid input aborts the entire batch and the CLI exits with 2. The browser can export its findings. No file is uploaded.

## Check a single draft

A wallet or grants team can check drafts during review or in CI. Run the following separately. The first intentionally exits with code 1 and prints the earliest counterexample. The second exits with 0. Input or syntax failures return 2.

```sh
node audit.mjs examples/late-ledger.json
node audit.mjs examples/repaired.json
```

Use `earliest` and optional `latest` as inclusive creation ledger times in integer Unix seconds. Supply 1–10 `claimants` in Stellar Horizon format. Drafts can use lowercase role labels instead of real G addresses. Address shape is checked, ownership and address checksums are outside the timing model. The CLI and browser use the same [engine](src/engine.mjs). Numeric inputs must fit nonnegative safe integers, including computed deadlines. ISO absolute deadlines use UTC whole seconds.

**Optional unsigned XDR support.** The official Stellar SDK is isolated in `rehearsal/`. Install only those dependencies to use the adapter or run another integration test. The first command uses the checked-in lockfile. The second constructs a local unsigned example with three operations and tests it without a network call.

```sh
npm ci --prefix rehearsal --ignore-scripts
node rehearsal/check-adapter.mjs
```

Run `node rehearsal/preflight.mjs draft.xdr 1800000000 1800000120` with a local base64 unsigned classic envelope and the range of plausible creation times. The adapter checks all CreateClaimableBalance operations. It ignores transaction time bounds, non-creation operations, funding, fees, and authorization. Supply a range that reflects your use case. It refuses signed or fee-bump envelopes. It never broadcasts or requests a key.

**Optional fresh testnet creation.** Only `node rehearsal/run.mjs --testnet` sends testnet transactions. It uses Friendbot and two new in-memory test keys, deliberately attempts one disallowed early claim, then waits for ledger time to recover the balances. Keep the process open until it finishes. The public run log contains IDs and outcomes. Keys are discarded on exit, so an interrupted run may leave test balances inaccessible. The log does not replace the published rehearsal. No mainnet endpoint or wallet input exists.

## Why the interval check works

For one creation time, each before predicate changes truth at a single cutoff. Boolean combinations cannot change between those cutoffs. The engine sorts the cutoffs, evaluates the left endpoint of each half-open interval, and includes the final unbounded interval. A gap means no predicate matches. A race means multiple accounts qualify. An exclusive result requires one eligible claimant throughout and a turn for each named account.

For a range of possible creation times, relative cutoffs move together. Only the ordering against a fixed cutoff can change. The engine checks each point where an absolute time equals creation plus an offset, and the next integer second. The zero offset includes creation itself. The [tests](test/engine.test.mjs) compare this method with a separate second-by-second evaluator across 300 generated rule sets and 3,900 creation times. [Evidence tests](test/evidence.test.mjs) mutate amounts, claims, ordering, failure codes and credits to confirm mismatches are rejected.

## Scope and limits

- This is a timing review tool for Stellar's native claimable balances. The sample grants are synthetic. There are no claimed customers, production funds or user study results.
- A possible second may never be a real ledger close. A timing pass does not check account access, reserves, trustlines, authorization, clawback risk or whether an existing balance remains unspent. Some policies deliberately allow multiple claimants. Review those warnings in context.
- No funds move when the web app inspects or repairs a draft. The initial view uses the local recording. Live recheck and transaction lookup send only public IDs to Horizon. No analytics, backend database, wallet or external font service.
- Built for Stellar Hacks Full Orbit in December 2026 with AI assistance for implementation, tests, documentation and an explicitly synthetic narration over real app captures. Original code is MIT licensed. DM Sans files retain their [SIL Open Font License](assets/DM-Sans-LICENSE.txt). The optional [Stellar JavaScript SDK](https://github.com/stellar/js-stellar-sdk) and dependencies retain their own licenses.

Protocol references include [Stellar claimable balances](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances) and the [Horizon create operation](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/create-claimable-balance).
