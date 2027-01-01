# Effect-native architecture

Use native TypeScript source loaded by Pi. Type-check with the native TypeScript compiler; Pi's loader and type checking are separate concerns. Package runtime dependencies in `dependencies`, keep host-provided modules external, and exercise the published layout under Pi's loader. Pin compatible versions of Effect v4, its Vitest integration, the native compiler and pnpm when scaffolding.

## Data flow

1. A thin Pi adapter registers flags, commands and lifecycle callbacks. Snapshot only the necessary structured inputs. Never retain Pi's whole event or system prompt in status state.
2. Decode inputs with Schema. A configuration provider represents Pi flags. Model profile, capability and decisions as tagged values; include a reason for each skip.
3. A pure decision function resolves precedence, meter availability and duplication. Return a plan containing an optional base replacement, optional policy section and sanitized status. Keep reference assets immutable. Prefer pure functions to services for deterministic transformations.
4. Validate the whole plan before applying it synchronously to Pi's mutable options. Apply only owned fields. On failure leave the original options untouched, report a typed diagnostic, and do not record a false success.
5. Store only sanitized status per session. Scope any resources to their actual lifetime; clear state on session changes. No background polling or persistent transcript cache.

## Boundaries

Compose actual dependencies with `Context.Service` and `Layer`. Keep execution of the Effect runtime at the adapter, not inside domain logic. Bridge promises only where Pi requires them. Test pure decisions with table-driven inputs and service behavior with test layers. Add a real Pi integration harness with a recording provider and synthetic data so CI needs no model credentials. Confirm API names against installed v4 declarations.

Freehand remains external. The capability adapter should let a future integrated backend supply the same facts without changing policy semantics. Do not design a general plugin framework before a second implementation exists.
