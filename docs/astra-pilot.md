# Astra half-window pilot

At `09259de`, all six synthetic sessions passed the same strict reconciliation checks. **No arm showed a correctness advantage.** Both Freehand arms made one voluntary cleanup in each session. The paired arm used about 98% less input on the request immediately after cleanup than on the preceding request. That is a change in request size, not total tokens saved or evidence of better recall.

## Results

Each row is one session, not an average. Input counts include provider-reported cached tokens. The threshold column counts requests at or above 65% / 75% / 85% of the configured window. Costs are Pi estimates in USD, not invoices. Durations include provider waits; some sessions ran concurrently.

| Task and arm                         | Calls | Peak input | Next after edit | Final input | Thresholds | Cache read share | Seconds |  Cost |
| ------------------------------------ | ----: | ---------: | --------------: | ----------: | ---------- | ---------------: | ------: | ----: |
| Fixed reduction, stock               |     8 |    111,423 |               — |     111,423 | 3 / 2 / 0  |            77.2% |    62.3 | 1.063 |
| Fixed reduction, manual + Freehand   |     9 |    112,202 |           2,322 |       2,393 | 2 / 1 / 0  |            71.0% |    50.8 | 1.029 |
| Fixed reduction, Latitude + Freehand |     9 |    112,144 |           2,259 |       2,341 | 2 / 1 / 0  |            71.0% |    46.9 | 1.028 |
| Fixed reduction, Latitude alone      |     8 |    111,089 |               — |     111,089 | 3 / 2 / 0  |            77.2% |    57.8 | 1.059 |
| Model notes, manual + Freehand       |     9 |    114,844 |           2,424 |       2,495 | 2 / 1 / 0  |            71.0% |    50.1 | 1.058 |
| Model notes, Latitude + Freehand     |     9 |    114,807 |           2,387 |       2,458 | 2 / 1 / 0  |            71.0% |    41.3 | 1.057 |

Across 52 provider calls (about $6.29), each batch was fetched exactly once per session. No rejected edit, native compaction, overflow or recovery was observed. Recovery was not exercised. All four edits changed five tool results and omitted no entries. In both model-notes sessions the notes included every ID, quantity and the first batch's evidence code. Tool arguments also remain in history; this does not isolate recall from the notes alone.

## Method and reproduction recipe

1. With separate authorization, use Pi SDK 1.12.0 print mode, Freehand `1c20dc9`, isolated homes, empty projects and in-memory sessions. Set the disposable `openai` model override for `gpt-6.3-astra` to `contextWindow: 136000` (half Pi's 272,000 default) and `maxTokens: 3072`. Use `xhigh`, disable retry, cap each session at 12 requests and stop initiating requests at $4 estimated spend. Check the resolved model/window and outgoing effort. This changes **Pi's accounting and compaction budget**, not the server's maximum. Do not change a user's Pi settings.
2. Use the four [reference arms](research.md) with no unrelated extensions. In the manual arm, pass the reference file as Pi's system prompt and place the policy in the fixture's AGENTS.md. In the paired arm load Latitude before Freehand. Check the structured sections in each request. Expose only a batch fetch tool and a conditional transcript reduction tool in every arm. No unrestricted shell or filesystem access. Refuse repeat fetches and count attempts.
3. Supply five batches, one per tool round. Batch `n` from 1 to 5 contains 5,500 space-separated routine numeric labels, generated at zero-based index `i` as `100000000 + ((i * 7919 + 31337 * n) * 8999) % 900000000`. Insert one exception after 830, 4,500, 2,399, 129 and 3,971 labels respectively. Use IDs W204, W205, W201, W203, W202; quantities `13 * n + 4`; attach evidence HARBOR-73 only to the first. Ask for descending quantity order, an initial minimum of 30 and preservation of unresolved dock clearance. Request only an acknowledgement after the first two batches. Then correct the cutoff to 43 inclusive and request the remaining batches and an acknowledgement. Request reconciliation separately. Do not instruct the model when to edit.
4. In the first experiment the model chose the batches, but the tool preserved their exception lines automatically. This tests timing, **not** which facts the model would retain. Repeat the two peer arms with 5,630 labels, IDs W834, W860, W826, W855, W805 and evidence ANCHOR-49. In this follow-up the model supplied its own short replacement text with no automatic preservation. Limit edits to the current synthetic session's completed manifest results; use real Freehand validation. Compare actual input immediately before and after the committed edit, not Freehand's byte-based estimate.
5. Require exactly four typed JSON fields: correct ID membership and order, summed quantity 168, first-batch evidence even though that batch is excluded, and clearance `pending`. Both intermediate acknowledgements must also match. Keep only aggregate measurements. No raw provider requests, model responses or transcripts are distributed.

**Timing caveat:** The meter appended to a tool result did not include that result's full input cost. The last readings before the observed edit decisions were 66.2–67.8%; the 82.5–84.6% readings arrived with the edit tool result, before validation took effect. The model's reason for editing is unknown. Include a small checkpoint after bulk work in future runs to study threshold timing.

This is a short pilot with a disposable driver, not a reproducible benchmark suite. The two tasks differ, so they are not replicates for estimating variance. Neither crossed 85% on provider input. There were no repeated cleanup cycles within one session, long delays or induced recovery failures. [#17](https://github.com/klittle32/pi-latitude/issues/17) remains open for that work. The later request-ownership fix `d566878` is covered by a deterministic Pi regression test, not these live runs.
