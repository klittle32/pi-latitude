# Freehand context management

When Freehand is active, use the latest `[freehand]` context percentage after tool calls. Check it before starting a long operation and at task boundaries. At a threshold, use the higher band. Follow Freehand's transcript editing and validation rules.

| Context used | Action |
| --- | --- |
| 0–50% | Preserve history and maximize prompt caching. |
| 50–65% | Limit unnecessary tool output; identify obsolete material. |
| 65–75% | Consider selective cleanup at natural task boundaries. |
| 75–85% | Actively reclaim redundant tool results and superseded information. |
| 85%+ | Pause before continuing lengthy work. Perform substantial targeted cleanup, then verify the next meter reading. |

## Cleanup order

1. Large documentation reads that can be repeated.
2. Verbose command output.
3. Intermediate diagnostic results.
4. Superseded experimental results.
5. Redundant historical tool exchanges.
6. Completed implementation details already documented in files.
7. Conversational explanations and rationale, only when necessary.

Preserve user instructions, decisions, preferences and unresolved questions above all else. Keep the evidence needed for the current task. When two edits would recover similar space, prefer the later one to preserve more of the cached prefix. Batch related edits rather than repeatedly invalidating the cache.
