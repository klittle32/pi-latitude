# From companion to integrated memory

**Direction: one Latitude installation with optional working memory.** First prove the companion. Do not copy Freehand into v1 or install it behind the user's back.

## Gate 1 — prove the pairing

Ship the companion only after prompt parity, lifecycle and long-session continuity checks. Record which Pi and Freehand versions worked, including load order. Keep that pair as a regression baseline.

## Gate 2 — choose an integration boundary

Prefer an upstream-supported library or bundled adapter if it can provide one installation, explicit activation and independent upgrades. Otherwise compare maintaining a fork with an Effect-native implementation of the observed contract. Record a decision covering ownership, dependency upgrades, user migration, license and support burden. At inspected revision `1c20dc9`, upstream package metadata declares MIT but the checkout has no top-level license file. Verify the applicable notice and preserve required attribution before redistributing any upstream code.

## Gate 3 — prove single ownership and safe recovery

Prototype behind explicit opt-in. Exactly one backend owns transcript writes, meter output, validation, rollback and compaction control. Prefer a confirmed external backend during migration; if ownership is uncertain, do not start a second writer. Never silently convert live transcripts. Test invalid edit rollback, paired tool calls/results, session resume, interrupted writes, overflow behavior, disabling memory and reverting to the standalone pairing in disposable sessions.

## Gate 4 — decide whether to make it the default

Compare the prototype with the known-good companion on identical fixtures. Require continuity and recovery parity, no duplicate hooks or meters, documented compatibility and a tested downgrade path. Keep prompt-only mode. Default activation is a separate decision after review, not a consequence of merging code.
