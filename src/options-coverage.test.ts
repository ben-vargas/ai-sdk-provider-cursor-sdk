import type {
  AgentOptions,
  CloudAgentOptions,
  CloudSendOptions,
  CursorCredentialProvider,
  InteractionUpdate,
  LocalAgentOptions,
  LocalSendOptions,
  McpServerConfig,
  McpSkillsMode,
  NestedTaskUpdate,
  RunLimits,
  SendOptions,
} from '@cursor/sdk';
import type { CursorSettings } from './settings.js';

type AgentMappedKey =
  | 'model'
  | 'apiKey'
  | 'name'
  | 'local'
  | 'cloud'
  | 'mcpServers'
  | 'agents'
  | 'mode'
  | 'systemPrompt'
  | 'tools'
  | 'disallowedTools'
  | 'teamId';
type AgentProviderManagedKey = 'agentId' | 'idempotencyKey';
type AgentKnownExcludedKey = never;
type AgentAccountedKey = AgentMappedKey | AgentProviderManagedKey | AgentKnownExcludedKey;

// 1.6.0 widened these values without adding keys. The provider accepts both prompt
// forms but resolves a string key itself, never a rotating credential provider.
type AccountedSystemPrompt = NonNullable<CursorSettings['systemPrompt']>;
type AppendPromptKeys = keyof Exclude<AgentOptions['systemPrompt'], string | undefined>;
type AccountedApiKey = NonNullable<CursorSettings['apiKey']> | CursorCredentialProvider;

type SendMappedKey = 'model' | 'mode' | 'onDelta' | 'idempotencyKey' | 'limits' | 'local';
type SendProviderManagedKey = never;
// outputSchema checks only the final local reply, requires an object root and
// supports specific models. AI SDK JSON requests still warn and validate client-side.
// Since 1.6.1, signal would also cancel the run and reject with ABORT_ERR. The provider
// already cancels via run.cancel() and preserves the caller's original abort reason.
type SendKnownExcludedKey = 'onStep' | 'mcpServers' | 'cloud' | 'outputSchema' | 'signal';
type SendAccountedKey = SendMappedKey | SendProviderManagedKey | SendKnownExcludedKey;
type RunLimitsMappedKey = 'maxSteps' | 'maxOutputTokens';

type LocalSendMappedKey = 'force';
// Per-send `resourceProviderOptions`, `reportedWorkspacePath`, `fs`, `onMcpAuthRequest`,
// `onMcpElicitation`, `onToolApproval`, and `onConnectionStateChange` replace the agent-level
// values for one send. Only `force` is mapped per call. JSON options cannot carry callbacks.
type LocalSendKnownExcludedKey =
  | 'customTools'
  | 'subagentInherit'
  | 'resourceProviderOptions'
  | 'reportedWorkspacePath'
  | 'fs'
  | 'onMcpAuthRequest'
  | 'onMcpElicitation'
  | 'onToolApproval'
  | 'onConnectionStateChange';
type CloudSendKnownExcludedKey = 'envVars';

type LocalAgentMappedKey =
  | 'cwd'
  | 'dirs'
  | 'autoReview'
  | 'store'
  | 'settingSources'
  | 'loadParentRules'
  | 'sandboxOptions'
  | 'customTools'
  | 'enableAgentRetries'
  | 'onConnectionStateChange'
  | 'onToolApproval'
  | 'onMcpElicitation';
// `subagentInherit`, `resourceProviderOptions`, and `fs` carry live executor or file-system objects
// (or factories). `reportedWorkspacePath` only makes sense alongside them, and `hostMcpBridgeUrls`
// and `onMcpAuthRequest` are marked `@internal` by the SDK. None are modeled in the validated
// `local` settings; callers can pass them through `sdkAgentOptions.local`.
type LocalAgentKnownExcludedKey =
  | 'subagentInherit'
  | 'resourceProviderOptions'
  | 'reportedWorkspacePath'
  | 'fs'
  | 'hostMcpBridgeUrls'
  | 'onMcpAuthRequest';
// `local.sandboxOptions` is validated key by key, so a new nested key is rejected by the strict
// schema without changing `keyof LocalAgentOptions`; `binaryPath` arrived that way in 1.5.0.
type SandboxMappedKey = 'enabled' | 'binaryPath';
type McpServerStdioConfig = Extract<McpServerConfig, { command: string }>;
type McpServerHttpConfig = Extract<McpServerConfig, { url: string }>;
type McpServerStdioMappedKey = 'type' | 'command' | 'args' | 'env' | 'cwd' | 'skills';
type McpServerHttpMappedKey = 'type' | 'url' | 'headers' | 'auth' | 'skills';
type McpServerHttpAuthConfig = NonNullable<McpServerHttpConfig['auth']>;
type McpServerHttpAuthMappedKey = 'CLIENT_ID' | 'CLIENT_SECRET' | 'scopes';
type McpServerStdioTypeMapped = 'stdio';
type McpServerHttpTypeMapped = 'http' | 'sse';
type McpSkillsModeMapped = 'approve' | 'auto' | 'disabled';
type CloudEnvOption = NonNullable<CloudAgentOptions['env']>;
type CloudEnvCloudMappedKey = 'type' | 'id' | 'name';
type CloudEnvPoolMappedKey = 'type' | 'name';
type CloudEnvMachineMappedKey = 'type' | 'name';
type CloudAgentMappedKey =
  | 'env'
  | 'repos'
  | 'workOnCurrentBranch'
  | 'autoCreatePR'
  | 'openAsCursorGithubApp'
  | 'skipReviewerRequest'
  | 'envVars'
  | 'metadata'
  | 'agentServeAgent';

type InteractionMappedType =
  | 'text-delta'
  | 'thinking-delta'
  | 'thinking-completed'
  | 'tool-call-started'
  | 'partial-tool-call'
  | 'tool-call-completed'
  | 'shell-output-delta'
  | 'turn-ended'
  | 'token-delta'
  | 'step-started'
  | 'step-completed'
  | 'summary'
  | 'summary-started'
  | 'summary-completed'
  | 'user-message-appended'
  | 'tool-requests-listed'
  | 'model-call-completed'
  | 'tool-call-delta'
  | 'shell-tool-call-delta';

// `tool-call-delta.taskUpdate` carries its own narrower union, so it drifts independently of
// `InteractionUpdate['type']`. Every entry below is recursed through the same normalizer switch.
type NestedTaskMappedType =
  | 'text-delta'
  | 'thinking-delta'
  | 'thinking-completed'
  | 'tool-call-started'
  | 'partial-tool-call'
  | 'tool-call-completed'
  | 'step-started'
  | 'step-completed'
  | 'tool-requests-listed';

type UnaccountedAgentKey = Exclude<keyof AgentOptions, AgentAccountedKey>;
type StaleAgentKey = Exclude<AgentAccountedKey, keyof AgentOptions>;
type UnaccountedSendKey = Exclude<keyof SendOptions, SendAccountedKey>;
type StaleSendKey = Exclude<SendAccountedKey, keyof SendOptions>;
type UnaccountedRunLimitsKey = Exclude<keyof RunLimits, RunLimitsMappedKey>;
type StaleRunLimitsKey = Exclude<RunLimitsMappedKey, keyof RunLimits>;
type UnaccountedLocalSendKey = Exclude<
  keyof LocalSendOptions,
  LocalSendMappedKey | LocalSendKnownExcludedKey
>;
type StaleLocalSendKey = Exclude<
  LocalSendMappedKey | LocalSendKnownExcludedKey,
  keyof LocalSendOptions
>;
type UnaccountedCloudSendKey = Exclude<keyof CloudSendOptions, CloudSendKnownExcludedKey>;
type StaleCloudSendKey = Exclude<CloudSendKnownExcludedKey, keyof CloudSendOptions>;
type UnaccountedLocalAgentKey = Exclude<
  keyof LocalAgentOptions,
  LocalAgentMappedKey | LocalAgentKnownExcludedKey
>;
type StaleLocalAgentKey = Exclude<
  LocalAgentMappedKey | LocalAgentKnownExcludedKey,
  keyof LocalAgentOptions
>;
type SandboxOptionsKey = keyof NonNullable<LocalAgentOptions['sandboxOptions']>;
type UnaccountedSandboxKey = Exclude<SandboxOptionsKey, SandboxMappedKey>;
type StaleSandboxKey = Exclude<SandboxMappedKey, SandboxOptionsKey>;
type UnaccountedMcpServerVariant = Exclude<
  McpServerConfig,
  McpServerStdioConfig | McpServerHttpConfig
>;
type UnaccountedMcpStdioType = Exclude<
  NonNullable<McpServerStdioConfig['type']>,
  McpServerStdioTypeMapped
>;
type StaleMcpStdioType = Exclude<
  McpServerStdioTypeMapped,
  NonNullable<McpServerStdioConfig['type']>
>;
type UnaccountedMcpHttpType = Exclude<
  NonNullable<McpServerHttpConfig['type']>,
  McpServerHttpTypeMapped
>;
type StaleMcpHttpType = Exclude<McpServerHttpTypeMapped, NonNullable<McpServerHttpConfig['type']>>;
type UnaccountedMcpStdioKey = Exclude<keyof McpServerStdioConfig, McpServerStdioMappedKey>;
type StaleMcpStdioKey = Exclude<McpServerStdioMappedKey, keyof McpServerStdioConfig>;
type UnaccountedMcpHttpKey = Exclude<keyof McpServerHttpConfig, McpServerHttpMappedKey>;
type StaleMcpHttpKey = Exclude<McpServerHttpMappedKey, keyof McpServerHttpConfig>;
type UnaccountedMcpHttpAuthKey = Exclude<keyof McpServerHttpAuthConfig, McpServerHttpAuthMappedKey>;
type StaleMcpHttpAuthKey = Exclude<McpServerHttpAuthMappedKey, keyof McpServerHttpAuthConfig>;
type UnaccountedMcpSkillsMode = Exclude<McpSkillsMode, McpSkillsModeMapped>;
type StaleMcpSkillsMode = Exclude<McpSkillsModeMapped, McpSkillsMode>;
type CloudEnvType = CloudEnvOption['type'];
type UnaccountedCloudEnvType = Exclude<CloudEnvType, 'cloud' | 'pool' | 'machine'>;
type StaleCloudEnvType = Exclude<'cloud' | 'pool' | 'machine', CloudEnvType>;
type CloudEnvCloudKey = keyof Extract<CloudEnvOption, { type: 'cloud' }>;
type UnaccountedCloudEnvCloudKey = Exclude<CloudEnvCloudKey, CloudEnvCloudMappedKey>;
type StaleCloudEnvCloudKey = Exclude<CloudEnvCloudMappedKey, CloudEnvCloudKey>;
type CloudEnvPoolKey = keyof Extract<CloudEnvOption, { type: 'pool' }>;
type UnaccountedCloudEnvPoolKey = Exclude<CloudEnvPoolKey, CloudEnvPoolMappedKey>;
type StaleCloudEnvPoolKey = Exclude<CloudEnvPoolMappedKey, CloudEnvPoolKey>;
type CloudEnvMachineKey = keyof Extract<CloudEnvOption, { type: 'machine' }>;
type UnaccountedCloudEnvMachineKey = Exclude<CloudEnvMachineKey, CloudEnvMachineMappedKey>;
type StaleCloudEnvMachineKey = Exclude<CloudEnvMachineMappedKey, CloudEnvMachineKey>;
type UnaccountedCloudAgentKey = Exclude<keyof CloudAgentOptions, CloudAgentMappedKey>;
type StaleCloudAgentKey = Exclude<CloudAgentMappedKey, keyof CloudAgentOptions>;
type UnaccountedInteractionType = Exclude<InteractionUpdate['type'], InteractionMappedType>;
type StaleInteractionType = Exclude<InteractionMappedType, InteractionUpdate['type']>;
type UnaccountedNestedTaskType = Exclude<NestedTaskUpdate['type'], NestedTaskMappedType>;
type StaleNestedTaskType = Exclude<NestedTaskMappedType, NestedTaskUpdate['type']>;

// Force assignability in both directions. A newly added or removed SDK key names itself here.
type SameOptions<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const promptCovered: SameOptions<
  NonNullable<AgentOptions['systemPrompt']>,
  AccountedSystemPrompt
> = true;
const noUnaccountedAppendKeys: Record<Exclude<AppendPromptKeys, 'append'>, never> = {};
const noStaleAppendKeys: Record<Exclude<'append', AppendPromptKeys>, never> = {};
const apiKeyCovered: SameOptions<NonNullable<AgentOptions['apiKey']>, AccountedApiKey> = true;
const noUnaccountedAgentKeys: Record<UnaccountedAgentKey, never> = {};
const noStaleAgentKeys: Record<StaleAgentKey, never> = {};
const noUnaccountedSendKeys: Record<UnaccountedSendKey, never> = {};
const noStaleSendKeys: Record<StaleSendKey, never> = {};
const noUnaccountedRunLimitsKeys: Record<UnaccountedRunLimitsKey, never> = {};
const noStaleRunLimitsKeys: Record<StaleRunLimitsKey, never> = {};
const noUnaccountedLocalSendKeys: Record<UnaccountedLocalSendKey, never> = {};
const noStaleLocalSendKeys: Record<StaleLocalSendKey, never> = {};
const noUnaccountedCloudSendKeys: Record<UnaccountedCloudSendKey, never> = {};
const noStaleCloudSendKeys: Record<StaleCloudSendKey, never> = {};
const noUnaccountedLocalAgentKeys: Record<UnaccountedLocalAgentKey, never> = {};
const noStaleLocalAgentKeys: Record<StaleLocalAgentKey, never> = {};
const noUnaccountedSandboxKeys: Record<UnaccountedSandboxKey, never> = {};
const noStaleSandboxKeys: Record<StaleSandboxKey, never> = {};
const noUnaccountedMcpServerVariants: [UnaccountedMcpServerVariant] extends [never]
  ? Record<never, never>
  : never = {};
const noUnaccountedMcpStdioTypes: Record<UnaccountedMcpStdioType, never> = {};
const noStaleMcpStdioTypes: Record<StaleMcpStdioType, never> = {};
const noUnaccountedMcpHttpTypes: Record<UnaccountedMcpHttpType, never> = {};
const noStaleMcpHttpTypes: Record<StaleMcpHttpType, never> = {};
const noUnaccountedMcpStdioKeys: Record<UnaccountedMcpStdioKey, never> = {};
const noStaleMcpStdioKeys: Record<StaleMcpStdioKey, never> = {};
const noUnaccountedMcpHttpKeys: Record<UnaccountedMcpHttpKey, never> = {};
const noStaleMcpHttpKeys: Record<StaleMcpHttpKey, never> = {};
const noUnaccountedMcpHttpAuthKeys: Record<UnaccountedMcpHttpAuthKey, never> = {};
const noStaleMcpHttpAuthKeys: Record<StaleMcpHttpAuthKey, never> = {};
const noUnaccountedMcpSkillsModes: Record<UnaccountedMcpSkillsMode, never> = {};
const noStaleMcpSkillsModes: Record<StaleMcpSkillsMode, never> = {};
const noUnaccountedCloudEnvTypes: Record<UnaccountedCloudEnvType, never> = {};
const noStaleCloudEnvTypes: Record<StaleCloudEnvType, never> = {};
const noUnaccountedCloudEnvCloudKeys: Record<UnaccountedCloudEnvCloudKey, never> = {};
const noStaleCloudEnvCloudKeys: Record<StaleCloudEnvCloudKey, never> = {};
const noUnaccountedCloudEnvPoolKeys: Record<UnaccountedCloudEnvPoolKey, never> = {};
const noStaleCloudEnvPoolKeys: Record<StaleCloudEnvPoolKey, never> = {};
const noUnaccountedCloudEnvMachineKeys: Record<UnaccountedCloudEnvMachineKey, never> = {};
const noStaleCloudEnvMachineKeys: Record<StaleCloudEnvMachineKey, never> = {};
const noUnaccountedCloudAgentKeys: Record<UnaccountedCloudAgentKey, never> = {};
const noStaleCloudAgentKeys: Record<StaleCloudAgentKey, never> = {};
const noUnaccountedInteractionTypes: Record<UnaccountedInteractionType, never> = {};
const noStaleInteractionTypes: Record<StaleInteractionType, never> = {};
const noUnaccountedNestedTaskTypes: Record<UnaccountedNestedTaskType, never> = {};
const noStaleNestedTaskTypes: Record<StaleNestedTaskType, never> = {};

describe('Cursor SDK options and events drift guard', () => {
  it('accounts for every SDK key and interaction event type in both directions', () => {
    expect(promptCovered && apiKeyCovered).toBe(true);
    expect(
      [
        noUnaccountedAgentKeys,
        noStaleAgentKeys,
        noUnaccountedAppendKeys,
        noStaleAppendKeys,
        noUnaccountedSendKeys,
        noStaleSendKeys,
        noUnaccountedRunLimitsKeys,
        noStaleRunLimitsKeys,
        noUnaccountedLocalSendKeys,
        noStaleLocalSendKeys,
        noUnaccountedCloudSendKeys,
        noStaleCloudSendKeys,
        noUnaccountedLocalAgentKeys,
        noStaleLocalAgentKeys,
        noUnaccountedSandboxKeys,
        noStaleSandboxKeys,
        noUnaccountedMcpServerVariants,
        noUnaccountedMcpStdioTypes,
        noStaleMcpStdioTypes,
        noUnaccountedMcpHttpTypes,
        noStaleMcpHttpTypes,
        noUnaccountedMcpStdioKeys,
        noStaleMcpStdioKeys,
        noUnaccountedMcpHttpKeys,
        noStaleMcpHttpKeys,
        noUnaccountedMcpHttpAuthKeys,
        noStaleMcpHttpAuthKeys,
        noUnaccountedMcpSkillsModes,
        noStaleMcpSkillsModes,
        noUnaccountedCloudEnvTypes,
        noStaleCloudEnvTypes,
        noUnaccountedCloudEnvCloudKeys,
        noStaleCloudEnvCloudKeys,
        noUnaccountedCloudEnvPoolKeys,
        noStaleCloudEnvPoolKeys,
        noUnaccountedCloudEnvMachineKeys,
        noStaleCloudEnvMachineKeys,
        noUnaccountedCloudAgentKeys,
        noStaleCloudAgentKeys,
        noUnaccountedInteractionTypes,
        noStaleInteractionTypes,
        noUnaccountedNestedTaskTypes,
        noStaleNestedTaskTypes,
      ].flatMap(Object.keys)
    ).toEqual([]);
  });
});
