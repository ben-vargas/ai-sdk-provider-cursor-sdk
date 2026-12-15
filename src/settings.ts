import type {
  AgentDefinition,
  AgentOptions,
  CloudAgentOptions,
  InteractionUpdate,
  LocalAgentOptions,
  McpServerConfig,
  ModelParameterValue,
  Run,
  RunResult,
  SDKAgent,
  SDKCustomTool,
  ToolName,
} from '@cursor/sdk';
import { z } from 'zod';
import type { Logger } from './logger.js';
import type { CursorPromptHistoryMode, CursorSystemMessageMode } from './types.js';

/**
 * Provider-facing local options. `@cursor/sdk` 1.0.24+ types `cwd` as a single
 * string and adds `dirs` for extra workspace roots. Arrays remain accepted here
 * for back-compat and are migrated to `cwd` + `dirs` at the SDK call edge.
 * `subagentInherit`, `resourceProviderOptions`, `reportedWorkspacePath`, `fs`,
 * `hostMcpBridgeUrls`, and `onMcpAuthRequest` are not modeled; pass them through
 * `sdkAgentOptions.local`.
 */
export type CursorLocalSettings = Omit<
  LocalAgentOptions,
  | 'cwd'
  | 'subagentInherit'
  | 'resourceProviderOptions'
  | 'reportedWorkspacePath'
  | 'fs'
  | 'hostMcpBridgeUrls'
  | 'onMcpAuthRequest'
> & {
  cwd?: string | string[];
};

/**
 * Provider-facing subagent definition. `@cursor/sdk` types `mcpServers` as
 * `Array<string | Record<string, McpServerConfig>>`, but its runtime converter
 * rejects inline `McpServerConfig` objects and inherits the parent agent's
 * `mcpServers` instead.
 */
export type CursorAgentDefinition = Omit<AgentDefinition, 'mcpServers'> & {
  mcpServers?: string[];
};

/**
 * JSON-compatible mirror of `@cursor/sdk`'s `RunLimits` so typed values satisfy
 * AI SDK's `providerOptions` (`JSONObject`) constraint directly.
 */
export type CursorRunLimits = {
  maxSteps?: number;
  maxOutputTokens?: number;
};

export interface CursorSettings {
  apiKey?: string;
  agentId?: string;
  agent?: SDKAgent;
  createNewAgentPerCall?: boolean;
  agentName?: string;
  /** Team to attribute requests to (`x-cursor-team-id`). Sent on create and on every resume. */
  teamId?: number;
  mode?: 'agent' | 'plan';
  /** Replace the local harness prompt with a string or extend it with `{ append }`. */
  systemPrompt?: string | { append: string };
  tools?: ToolName[];
  disallowedTools?: ToolName[];
  local?: CursorLocalSettings;
  cloud?: CloudAgentOptions;
  customTools?: Record<string, SDKCustomTool>;
  mcpServers?: Record<string, McpServerConfig>;
  agents?: Record<string, CursorAgentDefinition>;
  promptHistoryMode?: CursorPromptHistoryMode;
  systemMessageMode?: CursorSystemMessageMode;
  modelParams?: ModelParameterValue[];
  /** Local-only, account-gated run caps (`maxSteps` / `maxOutputTokens`). Replaced as a whole per call by `providerOptions.cursor.limits`. */
  limits?: CursorRunLimits;
  experimentalPreliminaryToolResults?: boolean;
  sdkAgentOptions?: Partial<Omit<AgentOptions, 'model' | 'apiKey' | 'agentId' | 'idempotencyKey'>>;
  idempotencyKey?: string;
  logger?: Logger | false;
  verbose?: boolean;
  onDeltaEvent?: (update: InteractionUpdate) => void;
  onRunResult?: (result: RunResult) => void;
  onRunCreated?: (run: Run) => void;
}

export type CursorProviderOptions = {
  agentId?: string;
  mode?: 'agent' | 'plan';
  modelParams?: Array<{ id: string; value: string }>;
  limits?: CursorRunLimits;
  idempotencyKey?: string;
  localForce?: boolean;
};

/**
 * Whether the call targets a cloud agent under `CursorAgentManager.acquire`
 * precedence: explicit resume ignores `settings.cloud` and `settings.agent`
 * (forwarding only `sdkAgentOptions`), injected agents ignore `settings.cloud`,
 * and newly created agents follow the merged `settings`/`sdkAgentOptions` runtime.
 */
export function isCloudAgentTarget(
  settings: Pick<CursorSettings, 'agentId' | 'agent' | 'cloud' | 'sdkAgentOptions'>,
  callAgentId?: string
): boolean {
  const resumeId = callAgentId ?? settings.agentId;
  if (resumeId !== undefined) {
    return resumeId.startsWith('bc-') || Boolean(settings.sdkAgentOptions?.cloud);
  }
  if (settings.agent !== undefined) {
    return settings.agent.agentId.startsWith('bc-');
  }
  const effective = { ...settings, ...settings.sdkAgentOptions };
  return Boolean(effective.cloud);
}

const loggerSchema = z.custom<Logger>(
  (value) =>
    value !== null &&
    typeof value === 'object' &&
    ['debug', 'info', 'warn', 'error'].every(
      (method) => typeof (value as Record<string, unknown>)[method] === 'function'
    ),
  'logger must implement debug, info, warn, and error methods'
);

const sdkAgentSchema = z.custom<SDKAgent>(
  (value) =>
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { agentId?: unknown }).agentId === 'string' &&
    typeof (value as { send?: unknown }).send === 'function' &&
    typeof (value as { close?: unknown }).close === 'function',
  'agent must implement the @cursor/sdk SDKAgent interface'
);

const modelParameterSchema = z.object({ id: z.string(), value: z.string() }).strict();

const customToolSchema = z.custom<SDKCustomTool>(
  (value) =>
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { execute?: unknown }).execute === 'function',
  'custom tool must provide an execute function'
);

const customToolsSchema = z.record(z.string(), customToolSchema);

const mcpSkillsModeSchema = z.enum(['approve', 'auto', 'disabled']);

const mcpServerSchema = z.union([
  z
    .object({
      type: z.literal('stdio').optional(),
      command: z.string(),
      args: z.array(z.string()).optional(),
      env: z.record(z.string(), z.string()).optional(),
      cwd: z.string().optional(),
      skills: mcpSkillsModeSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.enum(['http', 'sse']).optional(),
      url: z.string(),
      headers: z.record(z.string(), z.string()).optional(),
      auth: z
        .object({
          CLIENT_ID: z.string(),
          CLIENT_SECRET: z.string().optional(),
          scopes: z.array(z.string()).optional(),
        })
        .strict()
        .optional(),
      skills: mcpSkillsModeSchema.optional(),
    })
    .strict(),
]);

const agentDefinitionSchema = z
  .object({
    description: z.string(),
    prompt: z.string(),
    model: z
      .union([
        z.literal('inherit'),
        z
          .object({
            id: z.string(),
            params: z.array(modelParameterSchema).optional(),
            maxMode: z.boolean().optional(),
          })
          .strict(),
      ])
      .optional(),
    // SDK custom subagents reject inline McpServerConfig entries at runtime; only string references
    // to parent `mcpServers` entries are supported.
    mcpServers: z.array(z.string()).optional(),
  })
  .strict();

const toolNameSchema = z.custom<ToolName>((value) => typeof value === 'string');
const toolNamesSchema = z.array(toolNameSchema);

const promptText = z
  .string()
  .refine((value) => value.trim().length > 0, 'systemPrompt cannot be blank');
const systemPromptSchema = z.union([promptText, z.object({ append: promptText }).strict()]);
const toolApprovalSchema = z.custom<NonNullable<LocalAgentOptions['onToolApproval']>>(
  (value) => typeof value === 'function',
  'onToolApproval must be a function'
);

const sandboxOptionsSchema = z
  .object({ enabled: z.boolean(), binaryPath: z.string().optional() })
  .strict();

// Both settings layers shallow-replace local objects. With a handler active,
// keep explicit false values too. Omitting sandboxOptions can restore a user's
// ambient sandbox policy and change which operations reach the handler.
function droppedApprovalControl(before?: CursorLocalSettings, after?: CursorLocalSettings) {
  if (!after?.onToolApproval) return undefined;
  if (before?.sandboxOptions !== undefined && after.sandboxOptions === undefined) {
    return 'sandboxOptions';
  }
  if (before?.autoReview !== undefined && after.autoReview === undefined) return 'autoReview';
  return undefined;
}

const localOptionsSchema = z
  .object({
    cwd: z.union([z.string(), z.array(z.string())]).optional(),
    dirs: z.array(z.string()).optional(),
    autoReview: z.boolean().optional(),
    store: z.custom<NonNullable<LocalAgentOptions['store']>>().optional(),
    settingSources: z
      .array(z.enum(['project', 'user', 'team', 'mdm', 'plugins', 'all']))
      .optional(),
    loadParentRules: z.boolean().optional(),
    sandboxOptions: sandboxOptionsSchema.optional(),
    customTools: customToolsSchema.optional(),
    enableAgentRetries: z.boolean().optional(),
    onToolApproval: toolApprovalSchema.optional(),
    onConnectionStateChange: z
      .custom<
        NonNullable<LocalAgentOptions['onConnectionStateChange']>
      >((value) => typeof value === 'function')
      .optional(),
    onMcpElicitation: z
      .custom<
        NonNullable<LocalAgentOptions['onMcpElicitation']>
      >((value) => typeof value === 'function')
      .optional(),
  })
  .strict();

const runLimitsSchema = z
  .object({
    // Match the SDK's `validateRunLimits` bounds: uint32 for maxSteps, safe integer for maxOutputTokens.
    maxSteps: z.number().int().positive().max(4_294_967_295).optional(),
    maxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict()
  .refine(
    (value) => value.maxSteps !== undefined || value.maxOutputTokens !== undefined,
    'limits must set at least one of maxSteps or maxOutputTokens'
  );

const cloudOptionsSchema = z
  .object({
    env: z
      .discriminatedUnion('type', [
        z
          .object({
            type: z.literal('cloud'),
            id: z.string().optional(),
            name: z.string().optional(),
          })
          .strict(),
        z
          .object({
            type: z.literal('pool'),
            name: z.string().optional(),
          })
          .strict(),
        z
          .object({
            type: z.literal('machine'),
            name: z.string().optional(),
          })
          .strict(),
      ])
      .optional(),
    repos: z
      .array(
        z
          .object({
            url: z.string(),
            startingRef: z.string().optional(),
            prUrl: z.string().optional(),
          })
          .strict()
      )
      .optional(),
    workOnCurrentBranch: z.boolean().optional(),
    autoCreatePR: z.boolean().optional(),
    openAsCursorGithubApp: z.boolean().optional(),
    skipReviewerRequest: z.boolean().optional(),
    envVars: z.record(z.string(), z.string()).optional(),
    metadata: z.record(z.string(), z.string()).optional(),
    agentServeAgent: z.string().optional(),
  })
  .strict()
  .superRefine((cloud, context) => {
    if (
      cloud.env?.type === 'cloud' &&
      (cloud.env.id !== undefined || cloud.env.name !== undefined) &&
      cloud.repos !== undefined &&
      cloud.repos.length > 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['repos'],
        message: 'cloud.env.id and cloud.env.name cannot be combined with cloud.repos',
      });
    }
  });

const managedAgentOptionKeys = ['model', 'apiKey', 'agentId', 'idempotencyKey'] as const;

export const cursorSettingsSchema: z.ZodType<CursorSettings> = z
  .object({
    apiKey: z.string().optional(),
    agentId: z.string().optional(),
    agent: sdkAgentSchema.optional(),
    createNewAgentPerCall: z.boolean().optional(),
    agentName: z.string().optional(),
    // The SDK silently drops zero, negative, fractional, and unsafe values; fail fast instead.
    // zod 3's `.int()` accepts unsafe integers, so bound the range explicitly.
    teamId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    mode: z.enum(['agent', 'plan']).optional(),
    systemPrompt: systemPromptSchema.optional(),
    tools: toolNamesSchema.optional(),
    disallowedTools: toolNamesSchema.optional(),
    local: localOptionsSchema.optional(),
    cloud: cloudOptionsSchema.optional(),
    customTools: customToolsSchema.optional(),
    mcpServers: z.record(z.string(), mcpServerSchema).optional(),
    agents: z.record(z.string(), agentDefinitionSchema).optional(),
    promptHistoryMode: z.enum(['reject', 'ignore', 'flatten']).optional(),
    systemMessageMode: z.enum(['reject', 'ignore', 'prefix']).optional(),
    modelParams: z.array(modelParameterSchema).optional(),
    limits: runLimitsSchema.optional(),
    experimentalPreliminaryToolResults: z.boolean().optional(),
    sdkAgentOptions: z
      .looseObject({
        systemPrompt: systemPromptSchema.optional(),
        local: z
          .looseObject({
            onToolApproval: toolApprovalSchema.optional(),
            autoReview: z.boolean().optional(),
            sandboxOptions: sandboxOptionsSchema.optional(),
          })
          .optional(),
        // Send-only. An agent option here would silently leave the reply unconstrained.
        outputSchema: z
          .never('outputSchema is a send option unsupported by this provider')
          .optional(),
        onToolApproval: z.never('Configure onToolApproval under local').optional(),
      })
      .optional(),
    idempotencyKey: z.string().optional(),
    logger: z.union([loggerSchema, z.literal(false)]).optional(),
    verbose: z.boolean().optional(),
    onDeltaEvent: z
      .custom<(update: InteractionUpdate) => void>((value) => typeof value === 'function')
      .optional(),
    onRunResult: z
      .custom<(result: RunResult) => void>((value) => typeof value === 'function')
      .optional(),
    onRunCreated: z.custom<(run: Run) => void>((value) => typeof value === 'function').optional(),
  })
  .strict()
  .superRefine((settings, context) => {
    const identityOptions = [
      settings.agentId !== undefined,
      settings.agent !== undefined,
      settings.createNewAgentPerCall === true,
    ].filter(Boolean).length;
    if (identityOptions > 1) {
      context.addIssue({
        code: 'custom',
        message: 'agentId, agent, and createNewAgentPerCall are mutually exclusive',
      });
    }
    if (settings.agentId !== undefined && settings.agentId.trim().length === 0) {
      context.addIssue({ code: 'custom', path: ['agentId'], message: 'agentId cannot be empty' });
    }
    if (settings.local && settings.cloud) {
      context.addIssue({ code: 'custom', message: 'local and cloud are mutually exclusive' });
    }
    if (settings.cloud && (settings.customTools || settings.local?.customTools)) {
      context.addIssue({
        code: 'custom',
        message: 'customTools are supported only by local Cursor agents',
      });
    }
    if (
      settings.cloud &&
      (settings.tools !== undefined || settings.disallowedTools !== undefined)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'tools and disallowedTools are supported only by local Cursor agents',
      });
    }
    const sdkAgentOptions = settings.sdkAgentOptions;
    // Match the SDK option spread precedence, including explicit undefined overrides.
    const effective = { ...settings, ...sdkAgentOptions };
    if (settings.local?.onToolApproval && !effective.local?.onToolApproval) {
      context.addIssue({
        code: 'custom',
        path: ['sdkAgentOptions', 'local'],
        message: 'sdkAgentOptions.local would discard local.onToolApproval',
      });
    }
    const dropped = droppedApprovalControl(settings.local, effective.local);
    if (dropped) {
      context.addIssue({
        code: 'custom',
        path: ['sdkAgentOptions', 'local', dropped],
        message: `Repeat ${dropped} explicitly when overriding local approval settings`,
      });
    }
    if (effective.local?.onToolApproval && (settings.agent || isCloudAgentTarget(settings))) {
      context.addIssue({
        code: 'custom',
        path: sdkAgentOptions?.local
          ? ['sdkAgentOptions', 'local', 'onToolApproval']
          : ['local', 'onToolApproval'],
        message: 'onToolApproval requires a provider-created or resumed local Cursor agent',
      });
    }
    const systemPrompt = effective.systemPrompt;
    if (systemPrompt !== undefined) {
      const path =
        sdkAgentOptions && 'systemPrompt' in sdkAgentOptions
          ? ['sdkAgentOptions', 'systemPrompt']
          : ['systemPrompt'];
      if (isCloudAgentTarget(settings)) {
        context.addIssue({
          code: 'custom',
          path,
          message: 'systemPrompt is supported only by local Cursor agents',
        });
      }
      if (settings.agent) {
        context.addIssue({
          code: 'custom',
          path,
          message: 'Configure systemPrompt when creating or resuming the injected agent',
        });
      }
    }
    if (settings.limits !== undefined && isCloudAgentTarget(settings)) {
      context.addIssue({
        code: 'custom',
        path: ['limits'],
        message: 'limits is supported only by local Cursor agents',
      });
    }
    for (const key of managedAgentOptionKeys) {
      if (sdkAgentOptions && key in sdkAgentOptions) {
        context.addIssue({
          code: 'custom',
          path: ['sdkAgentOptions', key],
          message: `sdkAgentOptions.${key} is provider-managed and cannot be overridden`,
        });
      }
    }
  });

export const cursorProviderOptionsSchema: z.ZodType<CursorProviderOptions> = z
  .object({
    agentId: z.string().trim().min(1).optional(),
    mode: z.enum(['agent', 'plan']).optional(),
    modelParams: z.array(modelParameterSchema).optional(),
    limits: runLimitsSchema.optional(),
    idempotencyKey: z.string().optional(),
    localForce: z.boolean().optional(),
  })
  .strict();

function effectiveLocal(settings: CursorSettings) {
  // Match the SDK spread, including explicit undefined. Model settings have
  // not passed through Zod yet, so do not use `in` on the raw override.
  return { ...settings, ...settings.sdkAgentOptions }.local;
}

export function mergeCursorSettings(
  defaults: CursorSettings = {},
  overrides: CursorSettings = {}
): CursorSettings {
  const merged = { ...defaults, ...overrides };
  // A shallow merge can drop a default handler or let a default SDK override
  // shadow a more specific model policy. Require the intended handler to survive.
  const before = effectiveLocal(defaults);
  const requested = effectiveLocal(overrides);
  const after = effectiveLocal(merged);
  const expectedHandler = requested?.onToolApproval ?? before?.onToolApproval;
  if (after?.onToolApproval !== expectedHandler) {
    throw new Error(
      'Conflicting approval settings. Include the intended onToolApproval handler in the overriding local options.'
    );
  }
  // An inherited SDK local object can still mask explicit model controls even
  // when the handler matches. Both true and false affect when the SDK asks.
  if (after?.onToolApproval && requested) {
    const sandbox = requested.sandboxOptions;
    if (
      (requested.autoReview !== undefined && requested.autoReview !== after.autoReview) ||
      (sandbox &&
        (sandbox.enabled !== after.sandboxOptions?.enabled ||
          sandbox.binaryPath !== after.sandboxOptions?.binaryPath))
    ) {
      throw new Error(
        'Inherited sdkAgentOptions.local would mask the model approval policy. Override sdkAgentOptions.local on the model.'
      );
    }
  }
  const dropped = droppedApprovalControl(before, after);
  if (dropped) {
    throw new Error(`Repeat ${dropped} explicitly when overriding local approval settings`);
  }
  return merged;
}
