# Configuration reference

The provider has three configuration layers:

1. Provider defaults in `createCursor({ defaultSettings })`
2. Per-model `CursorSettings` in `cursor(modelId, settings)`
3. Per-call `providerOptions.cursor`

Later layers win. Provider defaults and model settings are merged shallowly by top-level key, so a
model-level `local`, `cloud`, `mcpServers`, `customTools`, or `agents` value replaces the whole
provider-default value for that key.

```ts
import { createCursor } from 'ai-sdk-provider-cursor-sdk';

const cursor = createCursor({
  apiKey: process.env.CURSOR_API_KEY,
  defaultSettings: {
    mode: 'plan',
    local: { cwd: process.cwd(), sandboxOptions: { enabled: true } },
  },
  logger: false,
});

const model = cursor('auto', {
  // Replaces the entire default local object; it does not preserve sandboxOptions.
  local: { cwd: '/another/workspace' },
});
```

Settings and call options use strict Zod schemas. Unknown keys and invalid combinations reject
before Cursor is invoked.

## Provider factory

```ts
createCursor(options?: CursorProviderSettings): CursorProvider
```

| Option            | Type              | Behavior                                                                                                        |
| ----------------- | ----------------- | --------------------------------------------------------------------------------------------------------------- |
| `apiKey`          | `string`          | Provider-wide key. A model-level `settings.apiKey` wins; otherwise the provider falls back to `CURSOR_API_KEY`. |
| `defaultSettings` | `CursorSettings`  | Shallow defaults for every model constructed by this provider.                                                  |
| `logger`          | `Logger \| false` | Provider lifecycle diagnostics. `false` disables them.                                                          |

The exported `cursor` value is `createCursor()` with no explicit options. Both providers are callable
and also expose `languageModel()` and the `chat()` alias. Call `close()` or `dispose()` to release
provider-owned Cursor agents.

## `CursorSettings`

### Authentication

#### `apiKey?: string`

Per-model API key. Precedence is model setting, provider factory option, then `CURSOR_API_KEY`.
Resolution is lazy at call time. If all are absent, `loadApiKey` throws `LoadAPIKeyError` before any
Cursor agent is created or resumed.

### Agent identity and lifecycle

#### `agentId?: string`

Resume a durable agent. Cursor routes IDs beginning with `bc-` to cloud and other IDs to the local
store. Empty or whitespace-only IDs fail validation.

#### `agent?: SDKAgent`

Inject a pre-built agent. It remains caller-owned and is never closed by the provider. The object is
validated for `agentId`, `send()`, and `close()`.

#### `createNewAgentPerCall?: boolean`

When `true`, each call creates a fresh agent and closes it after the call settles. Default `false`:
one provider-owned agent is lazily created and cached per model instance.

`agentId`, `agent`, and `createNewAgentPerCall: true` are mutually exclusive.

#### `agentName?: string`

Passed as `AgentOptions.name` when creating an agent. Cursor generates/falls back to a name when it
is omitted.

#### `teamId?: number`

Team to attribute the agent's requests to, for logins that belong to more than one team
(`@cursor/sdk` 1.0.40+). Cursor sends it as `x-cursor-team-id`; single-team logins can omit it. It
must be a positive integer (Cursor itself silently ignores other values). Cursor does not persist it, so the provider passes it on creation and on
every explicit `agentId` resume, and resumed handles are keyed by it. It does not reach an injected
`agent`; configure that agent where it is created.

#### `mode?: 'agent' | 'plan'`

Cursor conversation mode. Newly created agents default to `'agent'`. A call-level `mode` wins; when
neither tier configures a mode, sends omit the override so reused and resumed agents preserve their
current mode.

### Custom Cursor system prompt

#### `systemPrompt?: string | { append: string }`

Pass `systemPrompt: { append: 'Follow the project conventions.' }` to extend the local agent's
built-in prompt while keeping Cursor's tool-use guidance. A string replaces the entire prompt.
Both forms preserve whitespace and require non-blank text. Configure the prompt on the model or
in `defaultSettings`. The provider forwards it to both `Agent.create` and `Agent.resume`.

```ts
const model = cursor('auto', {
  local: { cwd: process.cwd() },
  systemPrompt:
    'You are a coding assistant. Inspect the workspace using the available tools, make requested changes, and explain the result.',
});
```

A string replaces Cursor's coding-assistant identity, tool-use protocol, and communication guidance.
Callers must supply the guidance their agent needs. Tool schemas, ambient rules/skills/user context,
and subagent prompts remain controlled by Cursor. Server access is gated: accounts without access
receive an `InvalidArgument` on the first send. Cloud agents do not support this option.
For an injected `agent`, set the prompt when constructing that agent instead.

Cursor does not persist this prompt. Pass it again when resuming in a new provider/model instance.
Resumed handles are cached by agent ID, effective prompt, tool restrictions, and `teamId`, including
`sdkAgentOptions` overrides. The escape hatch takes precedence over the first-class setting.

AI SDK `system` messages retain the existing `systemMessageMode` policy below; they are not
implicitly converted into a harness replacement. Setting `systemPrompt` does not consume or merge
those messages. This explicit option is separate from the lossy `prefix` fallback.

### Runtime

#### `local?: LocalAgentOptions`

Local runtime options:

| Field                     | Type                                                               | Notes                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cwd`                     | `string \| string[]`                                               | Primary workspace path. A `string[]` is still accepted for back-compat with `@cursor/sdk` ≤ 1.0.23 and is migrated to `cwd: arr[0]` plus extra `dirs` before the SDK is called. |
| `dirs`                    | `string[]`                                                         | Additional workspace roots (`@cursor/sdk` 1.0.27+). Merged after a migrated `cwd` array's extra entries. `cwd` remains the primary working directory and local store scope.     |
| `autoReview`              | `boolean`                                                          | Opt into Cursor's local classifier-backed Auto-review behavior.                                                                                                                 |
| `store`                   | `LocalAgentStore`                                                  | Custom persistence backend.                                                                                                                                                     |
| `settingSources`          | `('project' \| 'user' \| 'team' \| 'mdm' \| 'plugins' \| 'all')[]` | Ambient Cursor settings layers.                                                                                                                                                 |
| `loadParentRules`         | `boolean`                                                          | Include ancestor `AGENTS.md` files for extra `dirs` inside their git repo (`@cursor/sdk` 1.5.4+). Defaults to `true`. Applied at creation; see below for resume.                |
| `sandboxOptions`          | `{ enabled: boolean; binaryPath?: string }`                        | Enable Cursor's local sandbox. `binaryPath` (`@cursor/sdk` 1.5.0+) names a trusted `cursorsandbox` helper; see below.                                                           |
| `customTools`             | `Record<string, SDKCustomTool>`                                    | Local in-process tools registered through Cursor.                                                                                                                               |
| `enableAgentRetries`      | `boolean`                                                          | Cursor transport/stall retry policy.                                                                                                                                            |
| `onConnectionStateChange` | `(state: SDKConnectionState) => void`                              | Listener for local transport retries (`@cursor/sdk` 1.4.2+). Applied at creation; see below for resume.                                                                         |
| `onMcpElicitation`        | `McpElicitationHandler`                                            | Handles local MCP `elicitation/create` (`mode: 'url'`) challenges (`@cursor/sdk` 1.5.5+). Applied at creation; see below for resume.                                            |
| `onToolApproval`          | `ToolApprovalHandler`                                              | Decides local operations when Cursor asks, on creation and explicit resume (`@cursor/sdk` 1.6.0+).                                                                              |

Cursor's `local.subagentInherit` (`@cursor/sdk` 1.0.35+) is not modeled here. It takes executor
objects typed against unpublished SDK interfaces; pass it through `sdkAgentOptions.local` if you
need `Task` children to inherit executor overrides or the parent's `tools` / `disallowedTools`. On
resume, handles are also keyed by the `subagentInherit` object's identity, so reuse the same object
to share a resumed handle.

The same applies to `local.resourceProviderOptions`, `local.reportedWorkspacePath`, and `local.fs`
(`@cursor/sdk` 1.1.0+), which replace the agent's own executors or run its file tools on
a caller-supplied `FileSystem` tree instead of the host disk. Pass them through
`sdkAgentOptions.local`; an agent created with `fs` needs `fs` again on resume. Resumed handles are
keyed by the `fs` and `resourceProviderOptions` object identities and by the
`reportedWorkspacePath` value. Their per-send replacements are not exposed. The SDK-internal
`local.hostMcpBridgeUrls` is not modeled either; if you pass it through `sdkAgentOptions.local`,
resumed handles are keyed by the URL list.

Cursor calls `local.onConnectionStateChange` with `{ state: 'reconnecting', attempt, trigger? }`
when a local run commits to a transport retry and with `{ state: 'connected' }` once the retried
attempt makes progress, so an application can pause its own idle timeout in between. Cursor does
not persist the listener, and this setting is omitted on `agentId` resume. Pass it through
`sdkAgentOptions.local` there. Resumed handles are keyed by the listener's identity, so reuse one
function to share a resumed handle.

The SDK-internal `local.onMcpAuthRequest` (`@cursor/sdk` 1.4.2+), which answers the agent's MCP
sign-in requests, is not modeled. Cursor rejects those requests when it is unset. If you pass it
through `sdkAgentOptions.local`, resumed handles are keyed by the handler's identity.

`local.onMcpElicitation` (`@cursor/sdk` 1.5.5+) handles local MCP `elicitation/create` challenges
(currently `mode: 'url'`), advertising `elicitation.url` during MCP `initialize` and retrying the
tool call when accepted (unset or returning `undefined` declines). Cursor does not persist the
handler, and this setting is omitted on `agentId` resume. Pass it through
`sdkAgentOptions.local` there. Resumed handles are keyed by the handler's identity. Its per-send
replacement on `LocalSendOptions` is not exposed.

`local.onToolApproval` receives a request and `{ signal }`. Return an asynchronous decision such as
`{ kind: 'rejected', reason: 'Outside the allowed workspace' }`. Cursor sends the reason to the
model. Handle unknown request kinds explicitly. The SDK can ask about shell commands, writes,
deletes, reads outside the workspace and MCP operations, including in subagents. With a sandbox
or Auto-review, the handler can approve operations that would otherwise be refused. It never
covers custom tools and does not intercept every operation. This callback is independent of
AI SDK tool approval messages.

The provider forwards the handler on local creation and resume. For an injected agent, configure
it directly on that agent. A cloud target or a shallow override that would drop the handler fails
validation. When replacing `local`, include the handler and repeat any previously specified
`sandboxOptions` or `autoReview` settings, including explicit `false` values. Omitting
`sandboxOptions` can restore the user's ambient sandbox policy and change when Cursor asks.
Within a layer, `sdkAgentOptions.local` takes precedence over `local`. If provider defaults set
`sdkAgentOptions.local.onToolApproval`, override the policy at that same path on the model.
The provider rejects inherited SDK defaults that would mask a model's handler, Auto-review
choice, sandbox setting or sandbox helper path. Per-call options cannot replace the handler.

Define any of these callbacks once and reuse it across models that resume the same agent. A new
function for each model instance resumes another handle, and the provider keeps every resumed handle
open until `close()`.

`local.loadParentRules` (`@cursor/sdk` 1.5.4+) controls whether extra workspace `dirs` also load
ancestor `AGENTS.md` files inside each root's git repository (default `true`; no effect on a
single-root agent). Cursor does not persist it; pass it through `sdkAgentOptions.local` on resume,
where resumed handles are keyed by its value.

`sandboxOptions.binaryPath` must be an absolute path to an executable `cursorsandbox` helper;
Cursor checks it, not this provider, and tries `CURSOR_SDK_SANDBOX_BINARY` when it is unset. The
first helper a local agent configures serves the whole process: a later agent that passes a
different path fails, and one that passes none reuses it.

When both `local` and `cloud` are absent, the provider explicitly creates with `local: {}` rather
than relying on undocumented omit-both behavior.

On explicit `agentId` resume, the provider passes `settings.local.onToolApproval` together with
its `sandboxOptions` and `autoReview` values. Without a handler, `settings.local` remains
creation-only. To supply other resume options such as a custom store, use `sdkAgentOptions.local`
and repeat the entire approval policy there.

#### `cloud?: CloudAgentOptions`

Cloud runtime options:

| Field                   | Type                                                                                            | Notes                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env`                   | `{ type: 'cloud'; id?: string; name?: string } \| { type: 'pool' \| 'machine'; name?: string }` | Cursor-hosted, self-hosted pool, or named machine target. `id` (`@cursor/sdk` 1.5.1+) or `name` on `type: 'cloud'` selects a saved cloud environment and cannot be combined with `repos`. |
| `repos`                 | `{ url: string; startingRef?: string; prUrl?: string }[]`                                       | Repositories/refs for the VM.                                                                                                                                                             |
| `workOnCurrentBranch`   | `boolean`                                                                                       | Work on the existing branch.                                                                                                                                                              |
| `autoCreatePR`          | `boolean`                                                                                       | Ask Cursor to open a PR after the run.                                                                                                                                                    |
| `openAsCursorGithubApp` | `boolean`                                                                                       | Open PRs as the Cursor GitHub App instead of the API-key owner (`@cursor/sdk` 1.0.27+).                                                                                                   |
| `skipReviewerRequest`   | `boolean`                                                                                       | Do not request the caller as reviewer.                                                                                                                                                    |
| `envVars`               | `Record<string, string>`                                                                        | Agent-scoped cloud environment variables.                                                                                                                                                 |
| `agentServeAgent`       | `string`                                                                                        | Agent Serve `defineAgent` directory slug used for cloud skill discovery on personal-key creates; not user metadata.                                                                       |
| `metadata`              | `Record<string, string>`                                                                        | Caller-owned tags persisted on the cloud agent (`@cursor/sdk` 1.0.25+).                                                                                                                   |

`local` and `cloud` are mutually exclusive. Local custom tools, `tools`, and `disallowedTools`
combined with `cloud` fail validation; `limits` also fails validation when the effective target is a
cloud agent (an explicit local `agentId` or injected local `agent` overrides inherited `cloud`
defaults).

`cloud.agentServeAgent` is a creation setting. Cursor persists it so the cloud pod discovers skills
under `/cursor/stores/user/agent-serve/<agentServeAgent>/skills`; agent Get/List responses omit this
internal value. Normal cloud resume uses the persisted configuration.

### Cursor tools and configuration

#### `tools?: ToolName[]` / `disallowedTools?: ToolName[]`

First-class `AgentOptions.tools` / `AgentOptions.disallowedTools` (`@cursor/sdk` 1.0.27+). Passed on
both `Agent.create` and `Agent.resume` because Cursor does not persist the restriction. Local agents
only; combining either key with `cloud` fails validation (same as `customTools`).

- `undefined` — the model's standard built-in toolset
- `tools: []` — no built-in tools; the model can only respond with text
- Non-empty `tools` — only the listed tools are offered
- `disallowedTools` — deny-list; deny wins when both are set

Names use Cursor's public tool vocabulary (`shell`, `read`, `edit`, `mcp`, `task`, …). Unknown names
are rejected by the SDK at create/resume, not by this provider.

#### `customTools?: Record<string, SDKCustomTool>`

Shorthand that becomes `local.customTools` during agent creation:

```ts
const model = cursor('auto', {
  local: { cwd: process.cwd() },
  customTools: {
    deployment_status: {
      description: 'Return deployment status for a service.',
      inputSchema: {
        type: 'object',
        properties: { service: { type: 'string' } },
        required: ['service'],
      },
      async execute(args) {
        const service = String(args.service ?? 'unknown');
        return { service, status: 'healthy' };
      },
    },
  },
});
```

Only the presence of `execute()` is runtime-validated by this provider; Cursor validates and uses the
tool's schema/result contract. Custom tools are local only.

#### `mcpServers?: Record<string, McpServerConfig>`

Inline stdio, HTTP, or SSE servers:

```ts
const model = cursor('auto', {
  mcpServers: {
    localDocs: {
      type: 'stdio',
      command: 'node',
      args: ['./mcp-server.mjs'],
      cwd: process.cwd(),
      env: { MODE: 'read-only' },
    },
    remoteDocs: {
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: `Bearer ${process.env.MCP_TOKEN}` },
      auth: {
        CLIENT_ID: 'cursor-provider',
        CLIENT_SECRET: process.env.MCP_CLIENT_SECRET,
        scopes: ['docs:read'],
      },
    },
  },
});
```

For HTTP/SSE servers, `auth.CLIENT_ID` is required when `auth` is present;
`auth.CLIENT_SECRET` and `auth.scopes` are optional. Both stdio and HTTP/SSE servers also accept
`skills?: 'approve' | 'auto' | 'disabled'` (`@cursor/sdk` 1.5.4+) to control MCP skills capability
advertisement on local agents (cloud agents strip it). The object is strictly validated, so unknown
keys are rejected before Cursor is called.

The provider uses the creation/resume channel. Cursor's per-send `mcpServers` option fully replaces
creation-time servers, so it is deliberately not exposed through `providerOptions.cursor`. Because
Cursor does not persist inline MCP definitions, resumed handles are keyed by the effective
`mcpServers` configuration (including per-server `skills` policy and removals, with
`sdkAgentOptions.mcpServers` taking precedence).

#### `agents?: Record<string, CursorAgentDefinition>`

Inline Cursor subagents. Each definition requires `description` and `prompt`, and can include a
model selection or `'inherit'` plus referenced MCP server names (`string[]`). Inline
`McpServerConfig` objects in `agents.*.mcpServers` are rejected during settings validation to match
`@cursor/sdk`'s runtime contract: custom subagents inherit the parent agent's `mcpServers`
configuration, so configure inline servers and their `skills` mode on top-level `mcpServers`.

```ts
const model = cursor('auto', {
  agents: {
    reviewer: {
      description: 'Review changes for concrete defects.',
      prompt: 'Inspect the diff and report only reproducible issues.',
      model: 'inherit',
    },
  },
});
```

### Prompt policies

#### `promptHistoryMode?: 'reject' | 'ignore' | 'flatten'`

Default `'reject'`.

- `reject`: throws when assistant/tool messages or multiple user turns are present.
- `ignore`: sends only the latest user turn and emits an `other` warning.
- `flatten`: serializes supported roles and tool data into one user text and emits compatibility or
  unsupported warnings for lossy parts.

This setting does not change automatically for resumed/reused agents.

#### `systemMessageMode?: 'reject' | 'ignore' | 'prefix'`

Default `'reject'` for non-empty system messages.

- `reject`: throws `UnsupportedFunctionalityError`.
- `ignore`: drops system text with an unsupported warning.
- `prefix`: prepends `<system>...</system>` to user text with a compatibility warning.

`prefix` is text emulation and does not preserve system-role authority.

### Model and stream behavior

#### `modelParams?: ModelParameterValue[]`

Cursor model parameters as `{ id, value }` strings. Discover valid values with
`Cursor.models.list()`. The provider sets them on agent creation and reasserts the requested model
and parameters on every send.

#### `limits?: CursorRunLimits`

Default per-run caps (`{ maxSteps?: number; maxOutputTokens?: number }`, `@cursor/sdk` 1.5.4+)
forwarded on every send unless replaced as a whole by `providerOptions.cursor.limits` (fields are
not merged across layers). At least one field must be set; `maxSteps` must be a positive integer up
to `4294967295` (uint32) and `maxOutputTokens` a positive safe integer.

Cursor enforces these caps on local agents only (resolved using the same acquisition precedence as
`CursorAgentManager`: cloud creation settings, `bc-` cloud agent IDs, injected `bc-` agents, and
`sdkAgentOptions.cloud` reject `limits`, while an explicit local `agentId` or injected local agent
still accepts `limits` even when provider defaults set `cloud`) and requires server-side account
access. Caps are checked after each model call of the main agent loop (excluding `Task` subagents),
so a single call can exceed `maxOutputTokens` and finish normally if no further model call is
needed. If the connection drops right after a model call and the run reconnects, that call can go
uncounted, so each reconnect can allow one model call past a cap.

When a cap stops another model call:

- Low-level `doStream` emits prior streamed `text-delta` parts, then an `error` part carrying a
  non-retryable `APICallError` (`data.code === 'run_limit_reached'`), followed by a `finish` part
  with `finishReason: { unified: 'error', raw: 'run_limit_reached' }` and preserved `usage`.
- AI SDK `streamText().fullStream` surfaces those parts as `text-delta`, `error` (carrying the same
  non-retryable `APICallError`), and `finish` with `finishReason: 'error'`,
  `rawFinishReason: 'run_limit_reached'`, and `totalUsage`.
- `generateText` / `doGenerate` rejects with that non-retryable `APICallError` and returns no
  result object; use `streamText` or `settings.onRunResult` if you need to retain partial text and
  usage on a capped run.

AI SDK's `maxOutputTokens` call option is deliberately not auto-mapped here and continues to emit an
`unsupported` warning. When passing typed per-call limits through `providerOptions.cursor`, type
the variable as `CursorRunLimits` / `CursorProviderOptions` (which are JSON-compatible type
aliases); if you already hold an `@cursor/sdk` `RunLimits` interface value, spread it
(`limits: { ...sdkLimits }`) so it satisfies AI SDK's `JSONObject` constraint.

#### `experimentalPreliminaryToolResults?: boolean`

Default `false`. When enabled, the provider emits a tool call from the start-time argument snapshot,
then emits correlatable partial tool snapshots/shell output as preliminary tool results. Final tool
results replace preliminary results in non-streaming reduction. Snapshot payloads are unstable and
may not contain final arguments.

### Agent option escape hatch

#### `sdkAgentOptions?: Partial<Omit<AgentOptions, 'model' | 'apiKey' | 'agentId' | 'idempotencyKey'>>`

Merged last into `Agent.create()` or `Agent.resume()` options. The provider rejects these managed
keys:

- `model`
- `apiKey`
- `agentId`
- creation-time `idempotencyKey`

The provider also rejects `sdkAgentOptions.outputSchema`, an unsupported send option, and
`sdkAgentOptions.onToolApproval`, which belongs under `local`. The `local` override replaces the
whole local configuration, including the approval policy.

The exposed `settings.idempotencyKey` is a send-level key; it is deliberately separate from Cursor's
cloud-only creation-time key.

#### `idempotencyKey?: string`

Default `SendOptions.idempotencyKey`; a per-call key wins.

### Diagnostics and callbacks

#### `logger?: Logger | false`

Model-level diagnostic logger. It must implement `debug`, `info`, `warn`, and `error`. `false`
disables it. Without `verbose`, custom/default loggers emit warn/error only for model diagnostics.

#### `verbose?: boolean`

Enables debug/info diagnostic methods for that model. Default `false`.

#### `onDeltaEvent?: (update: InteractionUpdate) => void`

Called synchronously for every Cursor update before queueing/normalization. Use for observation; the
typed AI SDK stream remains the stable consumer surface.

#### `onRunCreated?: (run: Run) => void`

Called once `agent.send()` resolves with a live run. Useful for advanced observation/cancellation.

#### `onRunResult?: (result: RunResult) => void`

Called after `run.wait()` and delta draining, before terminal AI SDK emission.

## `providerOptions.cursor`

Call-level keys are strict and override model/provider defaults where they overlap.

| Key              | Type                              | Behavior                                                                                                                                                                                              |
| ---------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agentId`        | `string`                          | Resume target for this call. Non-empty after trimming.                                                                                                                                                |
| `mode`           | `'agent' \| 'plan'`               | Per-send mode.                                                                                                                                                                                        |
| `modelParams`    | `{ id: string; value: string }[]` | Per-send model parameters.                                                                                                                                                                            |
| `limits`         | `CursorRunLimits`                 | Per-send local run caps (`maxSteps` / `maxOutputTokens`, `@cursor/sdk` 1.5.4+); replaces `settings.limits` as a whole. Account-gated; rejected on cloud targets.                                      |
| `idempotencyKey` | `string`                          | Per-send idempotency key.                                                                                                                                                                             |
| `localForce`     | `boolean`                         | Sends `local: { force: true }` to preempt a live local run or recover a run whose host exited after claiming but before starting it (ordinary exited-host orphans close automatically since `1.5.2`). |

```ts
const result = await generateText({
  model,
  prompt: 'Continue.',
  providerOptions: {
    cursor: {
      agentId,
      mode: 'agent',
      modelParams: [{ id: 'fast', value: 'true' }],
      idempotencyKey: crypto.randomUUID(),
    },
  },
});
```

Message- and content-part-level provider options are not interpreted.

## Settings combinations rejected before a call

- More than one of `agentId`, `agent`, and `createNewAgentPerCall: true`
- Both `local` and `cloud`
- `cloud` with `customTools` or `local.customTools`
- `cloud` with `tools` or `disallowedTools`
- `limits` targeting a cloud agent (via `cloud` creation settings, `sdkAgentOptions.cloud`, a `bc-` cloud agent ID, or an injected `bc-` cloud agent; an explicit local `agentId` or injected local `agent` overrides inherited `cloud` defaults)
- `cloud.env` with `type: 'cloud'` and `id` or `name` combined with non-empty `cloud.repos`
- Inline `McpServerConfig` records inside `agents.*.mcpServers` (string references only)
- Blank `agentId`
- Managed keys inside `sdkAgentOptions`
- `sdkAgentOptions.outputSchema` or `sdkAgentOptions.onToolApproval`
- An approval handler on an injected or cloud agent, a masked or discarded handler, or an
  override that drops a specified sandbox or Auto-review setting while using a handler
- Unknown keys or invalid nested shapes

See [sessions.md](sessions.md) for lifecycle behavior and [troubleshooting.md](troubleshooting.md)
for common validation/runtime failures.
