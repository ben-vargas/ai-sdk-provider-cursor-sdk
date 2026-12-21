# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.9] - 2026-12-21

### Changed

- Pin `@cursor/sdk` to `1.6.1` (#32). The provider keeps cancellation under its control and
  omits the new `SendOptions.signal` to avoid cancelling the same run twice.

### Validation

- Typecheck and offline tests passed against `1.6.1` on Node 22 and 24. Live Cursor integration
  tests were skipped.

## [1.0.8] - 2026-12-14

### Added

- Extend the local Cursor system prompt with `systemPrompt: { append: text }`. A string still
  replaces the prompt. Both forms work on creation and resume.
- Pass `local.onToolApproval` together with its sandbox and Auto-review settings to local agents
  on creation and resume. The provider separates resumed handles by these settings and handler
  identity. It rejects overrides that would silently drop an approval handler.

### Changed

- Pin `@cursor/sdk` from `1.5.5` to `1.6.0` (#30). The drift guard now also checks the accepted
  forms of `systemPrompt` and `apiKey`. Provider credentials remain strings.
- Keep per-send approval callbacks and `outputSchema` outside the provider's call options.
  AI SDK JSON requests still warn and use client-side validation. Updated the warning to explain
  the provider's behavior now that Cursor supports constrained replies on selected local models.

### Validation

- Tested against `1.6.0` with recorded events and mocked agents on Node 22 and 24. The live
  Cursor integration suite was skipped. Approval decisions and appended prompts have yet to be
  verified against the live service.

## [1.0.7] - 2026-12-08

### Added

- Support explicit local run caps via `settings.limits` and per-call
  `providerOptions.cursor.limits` (`{ maxSteps?, maxOutputTokens? }`, new in `@cursor/sdk` `1.5.4`),
  plus the JSON-compatible `CursorRunLimits` type (and JSON-compatible `CursorProviderOptions`
  type) so typed values satisfy AI SDK's `providerOptions` directly. Validated strictly to match the
  SDK bounds, rejected on cloud runtimes and `bc-` cloud agent IDs, and kept separate from AI SDK's
  single-call `maxOutputTokens` (which remains ignored with a warning because Cursor's run limits
  are local-only, account-gated, and checked after each model call). When a cap stops another model
  call, `generateText` rejects with a non-retryable `APICallError` (`data.code === 'run_limit_reached'`);
  use `streamText` or `settings.onRunResult` to retain prior text and usage.
- Support `local.loadParentRules` (new in `@cursor/sdk` `1.5.4`) to control ancestor `AGENTS.md`
  loading for multi-root local agents with extra `dirs`. Passed at creation; on `agentId` resume,
  pass it through `sdkAgentOptions.local`.
- Support `local.onMcpElicitation` (new in `@cursor/sdk` `1.5.5`) for handling local MCP
  `elicitation/create` (`mode: 'url'`) challenges. Passed at creation; on `agentId` resume, pass it
  through `sdkAgentOptions.local`.
- Accept `cloud.env.id` on `type: 'cloud'` environments (`@cursor/sdk` `1.5.1`) and
  `mcpServers.*.skills` (`'approve' | 'auto' | 'disabled'`, `@cursor/sdk` `1.5.4`) on both stdio
  and HTTP/SSE top-level `mcpServers` configs. Both are nested inside already-mapped strict schemas
  and would otherwise have been rejected at validation time.

### Changed

- Pin `@cursor/sdk` from `1.5.0` to `1.5.5` (#28). `@cursor/sdk` `1.5.2` drops
  `@bufbuild/protobuf`, `@connectrpc/connect`, and `@connectrpc/connect-web` from its runtime
  dependencies (bundling them internally); peer and Node engine requirements are unchanged. Verified
  live against `@cursor/sdk` `1.5.5`: all 7 live integration tests, all 15 end-user local examples,
  `limits` (`maxSteps: 1` and `maxOutputTokens: 1`, confirming `run_limit_reached`), and A/B
  `local.loadParentRules` suppression (`true` vs `false` in a Git multi-root fixture) passed; see
  the gap analysis and assumptions register for remaining live-only surfaces.
- Classify the per-send `local.onMcpElicitation` replacement on `LocalSendOptions` as
  known-excluded in the SDK drift guard (the provider maps only `force` per call).
- Reject inline `McpServerConfig` records in `agents.*.mcpServers` at both the type level
  (`CursorAgentDefinition`) and settings validation to match `@cursor/sdk`'s runtime contract
  (custom subagents accept string references only and inherit the parent agent's `mcpServers`
  config, including `skills`), and reject saved cloud environments (`cloud.env` with `type: 'cloud'`
  and `id` or `name`) combined with non-empty `cloud.repos`.
- Key resumed handles by the effective `mcpServers` configuration (including `skills` policy and
  server removals, respecting `sdkAgentOptions.mcpServers` precedence),
  `sdkAgentOptions.local.onMcpElicitation` function identity, and
  `sdkAgentOptions.local.loadParentRules` value.
- Map `RunLimitReachedError` and terminal `run_limit_reached` run errors as non-retryable
  `APICallError`s with `data.code === 'run_limit_reached'`. `RateLimitError.rateLimit` (new in
  `1.5.2`) stays readable on the mapped error's `cause`.
- Extend the SDK drift guard to check nested `RunLimits`, `McpServerConfig` (transport union
  exhaustiveness, transport discriminators, `auth` keys, `skills`, and both transport branches),
  `McpSkillsMode`, and `CloudAgentOptions['env']` variants and keys in both directions.

### Fixed

- Prompt `examples/images.ts` to answer visually without running tools so `grok-4.7` compares the
  bundled PNG directly instead of running multi-step shell pixel-counting commands.

## [1.0.6] - 2026-11-25

### Changed

- Verified live against `@cursor/sdk` `1.5.0`: the live integration suite passed 7/7, every local
  example passed, and a live shell tool call streamed `shell-tool-call-delta` updates between the
  call's start and its completion, which the provider passes through as raw-only events. Each
  `step-started` / `step-completed` pair bracketed one model call and completed right after
  `model-call-completed`. No code or dependency changed.
- Updated the assumptions register and the gap analysis with these live results.

## [1.0.5] - 2026-11-25

### Added

- Support `local.onConnectionStateChange`, a listener Cursor calls when a local run starts
  retrying its transport and again when the retried attempt connects, so an application can pause
  its own idle timeout in between. It is passed at agent creation; on `agentId` resume, pass it
  through `sdkAgentOptions.local`.
- Accept `local.sandboxOptions.binaryPath`, new in `@cursor/sdk` `1.5.0`: the path of a
  `cursorsandbox` helper the host trusts.

### Changed

- Pin `@cursor/sdk` from `1.4.0` to `1.5.0` (#24). The SDK's runtime and peer dependencies are
  unchanged.
- Classify the new SDK-internal `local.onMcpAuthRequest` agent and send option, and the per-send
  replacement for `local.onConnectionStateChange`, as known-excluded in the SDK drift guard.
  `onMcpAuthRequest` is reachable through `sdkAgentOptions.local`; see the configuration
  reference. `CursorLocalSettings` omits it.
- Resumed handles are also keyed by the identity of an `onMcpAuthRequest` or
  `onConnectionStateChange` function passed through `sdkAgentOptions.local`. Reuse one function
  across models that resume the same agent to share a handle.
- The SDK drift guard now also checks the nested `local.sandboxOptions` keys, so a key Cursor adds
  there fails the canary instead of the strict settings validation at run time.

### Fixed

- Treat the new `shell-tool-call-delta` Cursor update as a raw-only event. Its name matches the
  fail-closed unknown-event heuristic, so a `1.5.0` stream that emits it would otherwise fail with
  a protocol-consistency error. A shell call that runs to completion still reports its output in
  its completed result.

## [1.0.4] - 2026-11-15

### Added

- Support `teamId` to attribute requests to one Cursor team when a login belongs to several. It is
  sent on create and on every resume, validated as a positive integer, and part of the resume
  cache key.

### Changed

- Pin `@cursor/sdk` from `1.0.36` to `1.4.0`. The SDK now takes `zod` as a peer dependency
  (`^3.25.0 || ^4.0.0`) instead of depending on zod 3, so it resolves to this package's zod 4 peer.
- Classify the new local options `resourceProviderOptions`, `reportedWorkspacePath`, `fs`, and
  `hostMcpBridgeUrls` as known-excluded in the SDK drift guard, for the agent and (except the
  bridge URLs, which are agent-only) per send. They are reachable through `sdkAgentOptions.local`;
  see the configuration reference. `CursorLocalSettings` omits them, and resumed handles are also
  keyed by the `fs` and `resourceProviderOptions` object identities and by the
  `reportedWorkspacePath` and `hostMcpBridgeUrls` values.

### Fixed

- Accept `maxMode` on a subagent's `agents.*.model`. The SDK type allows it since `1.0.38`, but
  the strict settings validation rejected it.
- Stop double-counting cache tokens in usage. Since `@cursor/sdk` `1.1.0`, Cursor's `inputTokens`
  is the whole prompt with cache reads and writes included. `usage.inputTokens.total` is now
  Cursor's `inputTokens` (it previously added the cache fields again), `noCache` is that value
  minus cache reads and writes, and the fallback `totalTokens` summed from turns is input + output.
- Treat the new `model-call-completed` Cursor update as a raw-only event. Its name matched the
  fail-closed unknown-event heuristic, so every `1.4.0` stream that emitted it failed with a
  protocol-consistency error. Usage still comes from `turn-ended`, which already includes each
  model call's tokens.

## [1.0.3] - 2026-10-06

### Changed

- Pin `@cursor/sdk` from `1.0.32` to `1.0.36`.
- Classify the new `local.subagentInherit` agent and send option as known-excluded in the SDK
  drift guard. It is reachable through `sdkAgentOptions.local`; see the configuration reference.
  `CursorLocalSettings` omits it so the type matches the validated settings, and resumed handles
  are keyed by the `subagentInherit` object's identity.
- Examples default to `grok-4.7` (still overridable with `CURSOR_MODEL`).
- The image example's bundled fixture is now a PNG. Cursor delivers SVG to the model as a file to
  read rather than as an image, so the example dropped SVG from its accepted extensions.

### Fixed

- `abort-signal.ts` and `integration-test.ts` no longer expect iterating `fullStream` to throw on
  abort. The AI SDK ends a started stream with an `abort` part, and an abort before the stream
  starts rejects it; the examples now accept either and check the caller's original abort reason.
- `limitations.ts` handles `NoObjectGeneratedError` when a model replies with prose instead of
  JSON, instead of crashing, and uses a less directive structured-output prompt.

## [1.0.2] - 2026-09-28

### Changed

- Pin `@cursor/sdk` from `1.0.31` to `1.0.32`.

### Fixed

- Treat the new `tool-requests-listed` Cursor update, top-level or nested in `tool-call-delta`, as
  a raw-only informational event. Previously its name matched the fail-closed unknown-event
  heuristic, so a `1.0.32` stream that emitted it failed with a protocol-consistency error.

## [1.0.1] - 2026-09-07

### Added

- Support `systemPrompt` as an explicit local Cursor harness replacement on create and resume,
  with non-blank validation, cloud/injected-agent rejection, and prompt-aware resume caching.
- Support `cloud.agentServeAgent` for Agent Serve skill discovery on cloud creation.

### Changed

- Pin `@cursor/sdk` from the `1.0.0` release's `1.0.23` to `1.0.31`, including the earlier
  unreleased `1.0.28` compatibility work and coverage for the two new SDK options.
- Map first-class `tools` / `disallowedTools` on create and resume (local only).
- Map `local.dirs`, `cloud.metadata`, and `cloud.openAsCursorGithubApp`. Legacy `local.cwd`
  arrays remain accepted and are converted to `cwd` plus `dirs` at the SDK boundary.
- Normalize `tool-call-delta.taskUpdate` so nested subagent text and tools remain visible.
- Preserve AI SDK system-message policies and document the separate Cursor harness replacement.

### Fixed

- Replace the invalid live image-test PNG (bad IDAT CRC/zlib checksum) with a valid red PNG
  and assert the recognized color. Add opt-in live SDK option smoke commands.

- Parse `npm pack --json` when Node 22 / npm 10 includes lifecycle output before the JSON.
- Key resumed handles by agent ID, effective system prompt, and tool restrictions, including
  `sdkAgentOptions` overrides, so different configurations cannot inherit a mismatched handle.

## [1.0.0] - 2026-07-14

### Added

- AI SDK v7 `LanguageModelV4` / `ProviderV4` adapter for `@cursor/sdk@1.0.23`.
- Streaming and non-streaming text, reasoning, provider-executed tool activity, usage, response
  metadata, raw Cursor deltas, and terminal provider metadata.
- Local and cloud agent creation, model-instance reuse, explicit agent resume, call-scoped agents,
  per-agent send serialization, cancellation, and provider-owned cleanup.
- Inline and URL image input, Cursor custom tools, MCP server definitions, subagents, and strict
  provider settings/call options.
- Prompt-history and system-message policies with explicit warnings for lossy behavior.
- Cursor-to-AI-SDK error mapping and authentication, busy-agent, and stale-agent helpers.
- Unit, mocked AI SDK v7, opt-in live integration, package drift-guard, and packed-consumer tests.
- User documentation, gap analysis, assumptions register, examples, CI, and weekly SDK canary.

### Changed

- Cursor model IDs remain an open string set; `'auto'` and `'composer-2.5'` are convenience aliases,
  while `Cursor.models.list()` remains authoritative for each account.

### Fixed

- Live integration tests require the explicit `CURSOR_INTEGRATION=1` opt-in in addition to an API
  key, preventing accidental live calls during the normal test suite.
- Sends without an explicit call-level or model-level mode now preserve a reused or resumed agent's
  current conversation mode instead of forcing it back to `'agent'`.

### Breaking Changes

- Initial release; no earlier public API to migrate.

### Version Compatibility

- Requires Node.js `>=22.13`, AI SDK v7, `@ai-sdk/provider ^4.0.2`,
  `@ai-sdk/provider-utils ^5.0.5`, Zod `^4.1.8`, and ESM.
- Publishes from `main` under the `latest` npm dist-tag.
