# Effect-native architecture

Use native TypeScript source loaded by Pi. Type-check with the native TypeScript compiler; Pi's loader and type checking are separate concerns. Package runtime dependencies in `dependencies`, keep host-provided modules external, and exercise the published layout under Pi's loader. Pin compatible versions of Effect v4, its Vitest integration, the native compiler and pnpm when scaffolding.

## Data flow

1. A thin Pi adapter registers flags, commands and lifecycle callbacks. Snapshot only the necessary structured inputs. Never retain Pi's whole event or system prompt in status state.
2. Decode inputs with Schema. A configuration provider represents Pi flags. Model profile, capability and decisions as tagged values; include a reason for each skip.
3. Compose Effect programs for precedence, meter availability and duplication. Return a plan containing an optional base replacement, optional policy section and sanitized status. Keep reference assets immutable.
4. Validate the whole plan before applying it synchronously to Pi's mutable options. Apply only owned fields. On failure leave the original options untouched, report a typed diagnostic, and do not record a false success.
5. Store only sanitized status per session. Scope any resources to their actual lifetime; clear state on session changes. No background polling or persistent transcript cache.

## Boundaries

Compose actual dependencies with `Context.Service` and `Layer`. Keep execution of the Effect runtime at the adapter, not inside domain logic. Bridge promises only where Pi requires them. Test decision Effects with table-driven inputs and service behavior with test layers. Use the real Pi integration harness with a recording provider and synthetic data so CI needs no model credentials. Confirm API names against installed v4 declarations.

Freehand remains external. The capability adapter should let a future integrated backend supply the same facts without changing policy semantics. Do not design a general plugin framework before a second implementation exists.

## Pi 1.12.0 and Freehand 0.1.0: request boundary

The real-extension spike in `test/freehand.test.ts` pins Freehand `1c20dc9` for development only. On the first request, a `before_agent_start` probe sees the structured `freehand` section only if Freehand runs first. Registration and the presence of `freehand-off` aren't evidence of activation. The public `context_with_system` hook sees the replayed section in **both** active orders, but not with the extension off or absent. Reloading with Freehand disabled removes it. Do not inspect sidecars for activation.

Decision: use `before_agent_start` to respect existing prompts and select a safe, meter-free `customPrompt`. For each provider request, use `context_with_system` to confirm capability from the current structured sections, not a previous turn. Upgrade only an owned preamble and project the policy onto a request copy. Leave stored system messages, tool deltas and peer content intact. This means Pi's durable base can differ from the provider preamble. Pi applies forced replacements after this hook, and later extensions can still change the request. Inspection can describe Latitude's own decision, not guarantee final delivery.

### Provider comparison rules

`test/controls.test.ts` exercises Pi's CLI parser and SDK loader, not a shell subprocess. Compare the replayed, ordered section keys and exact values, opaque content, model, provider, synthetic input and ordered tool declarations. Check each disposable cwd against its own fixture before excluding that field from cross-home equality. Do not trim prose or remove XML wrappers. In the meter-free arm, omit the single resource-meter paragraph and the blank line following it. Stock `tools`, `rules` and `docs` prose is deliberately absent on Pi's custom path; executable tool declarations must still match.

### Scope and compatibility limits

Pi's loader supplies `pi-ai` and `pi-coding-agent`. Only Effect and the Node platform are runtime dependencies. The session's `ManagedRuntime` publishes validated assets and a fresh status `SynchronizedRef` only after successful startup. A semaphore serializes start, use and shutdown. Off and invalid selections don't start the asset layer. Pi requires Promise callbacks; `src/index.ts` is the runtime bridge.

The signal is the **current** `freehand` section after Pi replays section deltas. Require the active session ID in the mirror-path suffix and compare the length and Effect `Hash.string` of the complete wrapped section with that single path replaced by `<path>`. This is a version compatibility check, not authentication of other extensions. Never read the referenced file. Missing means inactive; a different shape, fingerprint or session means unknown. Recheck the full real-peer matrix before changing this compatibility fixture. A missing section at an early hook is never the decision point.

Only an owned, unchanged short preamble can be upgraded. The default profile retains stock prose. A named `<latitude_policy>` wrapper contains the unmodified policy bytes, including its terminal newline. The paired comparison removes only the expected location/wrapper difference between project policy and the named section, and checks each dynamic Freehand path against its own disposable session before substituting a placeholder. Unrelated content and executable tool declarations aren't normalized away.

### Cancellation boundaries

The `Semaphore` serializes use, rebind and shutdown; it does not by itself transfer ownership. While startup waits on `ManagedRuntime.contextEffect`, the initializer owns the candidate. This wait is interruptible. Failure or interruption disposes the unpublished runtime, including the layer build fiber. A narrow `Effect.uninterruptibleMask` protects transfer into the active `Ref`. Shutdown clears the reference and finishes disposal without an interruptible gap. An in-flight `use` runs in the caller's fiber with the session context: shutdown waits for that operation to finish rather than cancelling it. Don't return a session-bound fiber or scoped resource from `use`.

The test harness has a different boundary: interrupting an Effect that waits for a host Promise doesn't stop work already running in Pi. Keep the temporary home installed until the host operation settles. For a prompt, request Pi cancellation and wait for the underlying work before restoring the worker environment. Never run two home brackets concurrently in one worker. The interruption tests coordinate fibers with `Deferred` rather than inferring ordering from elapsed time.

### Effect composition

`src/assets.ts` loads and validates the two files once per session. The session Layer pairs `Assets` with `Status`. `src/session.ts` records `beginTurn` intent separately from the last `Run`. `prepareRequest` uses `SynchronizedRef.modifyEffect` so the result returned to Pi and the status exposed to inspection describe the same projection. A temporary peer override never replaces the selected base for the next request. Only the adapter writes Pi's option or converts `Option.none` to the host's `undefined`.

`src/prompt.ts`, `src/policy.ts`, `src/config.ts`, `src/projection.ts` and `src/inspection.ts` return lazy Effect programs, including helpers that do not need services. Domain logic depends on Effect services, never on the mutable Pi instance. An absent lifetime or projection is represented by `Option`; Pi's public types still control the shapes of inbound events and outgoing messages.
