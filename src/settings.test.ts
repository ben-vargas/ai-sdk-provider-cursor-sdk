import type { CursorLocalSettings, CursorSettings } from './settings.js';
import {
  cursorProviderOptionsSchema,
  cursorSettingsSchema,
  mergeCursorSettings,
} from './settings.js';

const fakeAgent = {
  agentId: 'agent-injected',
  send: vi.fn(),
  close: vi.fn(),
};

const logger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

const settingsCoverage = {
  apiKey: 'key',
  agentId: 'agent-1',
  agent: fakeAgent,
  createNewAgentPerCall: true,
  agentName: 'test agent',
  teamId: 42,
  mode: 'plan',
  systemPrompt: 'You are a coding assistant with access to tools.',
  tools: ['shell', 'read'],
  disallowedTools: ['delete'],
  local: { cwd: '/repo', dirs: ['/other'] },
  cloud: {
    repos: [{ url: 'https://example.test/repo' }],
    metadata: { team: 'platform' },
    openAsCursorGithubApp: true,
    agentServeAgent: 'reviewer',
  },
  customTools: { lookup: { execute: async () => 'ok' } },
  mcpServers: { docs: { type: 'http', url: 'https://example.test/mcp' } },
  agents: { reviewer: { description: 'reviews', prompt: 'Review changes' } },
  promptHistoryMode: 'flatten',
  systemMessageMode: 'prefix',
  modelParams: [{ id: 'fast', value: 'true' }],
  limits: { maxSteps: 5, maxOutputTokens: 4096 },
  experimentalPreliminaryToolResults: true,
  sdkAgentOptions: { name: 'sdk name' },
  idempotencyKey: 'idempotency-1',
  logger,
  verbose: true,
  onDeltaEvent: vi.fn(),
  onRunResult: vi.fn(),
  onRunCreated: vi.fn(),
} satisfies Record<keyof Required<CursorSettings>, unknown>;

describe('cursorSettingsSchema', () => {
  for (const [name, value] of Object.entries(settingsCoverage)) {
    it(`validates ${name} independently`, () => {
      expect(cursorSettingsSchema.safeParse({ [name]: value }).success).toBe(true);
    });
  }

  it('accepts both stdio and HTTP MCP server shapes, including skills mode', () => {
    expect(
      cursorSettingsSchema.safeParse({
        mcpServers: {
          local: {
            command: 'node',
            args: ['server.mjs'],
            env: { TOKEN: 'secret' },
            cwd: '/repo',
            skills: 'approve',
          },
          remote: {
            type: 'sse',
            url: 'https://example.test/mcp',
            headers: { Authorization: 'Bearer token' },
            auth: { CLIENT_ID: 'client', CLIENT_SECRET: 'secret', scopes: ['read'] },
            skills: 'auto',
          },
          disabled: {
            type: 'http',
            url: 'https://example.test/other',
            skills: 'disabled',
          },
        },
      }).success
    ).toBe(true);
    expect(
      cursorSettingsSchema.safeParse({
        mcpServers: { bad: { command: 'node', skills: 'always' } },
      }).success
    ).toBe(false);
    expect(
      cursorSettingsSchema.safeParse({
        mcpServers: { bad: { url: 'https://example.test/mcp', skills: 'always' } },
      }).success
    ).toBe(false);
  });

  it.each([
    { agentId: 'agent', agent: fakeAgent },
    { agentId: 'agent', createNewAgentPerCall: true },
    { agent: fakeAgent, createNewAgentPerCall: true },
  ])('rejects mutually exclusive identity settings %#', (value) => {
    expect(cursorSettingsSchema.safeParse(value).success).toBe(false);
  });

  it('rejects empty agent IDs', () => {
    const result = cursorSettingsSchema.safeParse({ agentId: '   ' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toMatch(/cannot be empty/);
  });

  it('accepts agentId with createNewAgentPerCall explicitly false', () => {
    expect(
      cursorSettingsSchema.safeParse({
        agentId: 'agent-1',
        createNewAgentPerCall: false,
      }).success
    ).toBe(true);
  });

  it('rejects local and cloud together', () => {
    expect(cursorSettingsSchema.safeParse({ local: {}, cloud: {} }).success).toBe(false);
  });

  it('rejects custom tools on cloud through either setting path', () => {
    const customTools = { tool: { execute: () => 'ok' } };
    expect(cursorSettingsSchema.safeParse({ cloud: {}, customTools }).success).toBe(false);
    expect(cursorSettingsSchema.safeParse({ cloud: {}, local: { customTools } }).success).toBe(
      false
    );
  });

  it('rejects tools and disallowedTools when cloud is set', () => {
    expect(cursorSettingsSchema.safeParse({ cloud: {}, tools: ['shell'] }).success).toBe(false);
    expect(cursorSettingsSchema.safeParse({ cloud: {}, disallowedTools: ['delete'] }).success).toBe(
      false
    );
    expect(cursorSettingsSchema.safeParse({ cloud: {}, tools: [] }).success).toBe(false);
  });

  it('accepts a legacy cwd array and first-class tool allow/deny lists', () => {
    expect(
      cursorSettingsSchema.safeParse({
        local: { cwd: ['/repo', '/other'], dirs: ['/extra'] },
        tools: [],
        disallowedTools: ['mcp'],
      }).success
    ).toBe(true);
  });

  it.each(['model', 'apiKey', 'agentId', 'idempotencyKey'] as const)(
    'blocklists provider-managed sdkAgentOptions.%s',
    (key) => {
      const result = cursorSettingsSchema.safeParse({ sdkAgentOptions: { [key]: 'bad' } });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.message).toContain('provider-managed');
    }
  );

  it('strictly rejects unknown settings and nested option keys', () => {
    expect(cursorSettingsSchema.safeParse({ unknown: true }).success).toBe(false);
    expect(cursorSettingsSchema.safeParse({ local: { unknown: true } }).success).toBe(false);
    expect(cursorSettingsSchema.safeParse({ cloud: { unknown: true } }).success).toBe(false);
  });

  it('keeps subagentInherit out of the typed and validated local settings', () => {
    // @ts-expect-error subagentInherit is reachable only through sdkAgentOptions.local.
    const local: CursorLocalSettings = { subagentInherit: {} };
    expect(cursorSettingsSchema.safeParse({ local }).success).toBe(false);
  });

  it('keeps the SDK 1.4.0 executor, file-system, and bridge options out of local settings', () => {
    const excluded = [
      // @ts-expect-error resourceProviderOptions is reachable only through sdkAgentOptions.local.
      { resourceProviderOptions: {} },
      // @ts-expect-error reportedWorkspacePath is reachable only through sdkAgentOptions.local.
      { reportedWorkspacePath: '/' },
      // @ts-expect-error fs is reachable only through sdkAgentOptions.local.
      { fs: () => ({}) },
      // @ts-expect-error hostMcpBridgeUrls is reachable only through sdkAgentOptions.local.
      { hostMcpBridgeUrls: ['http://127.0.0.1:1'] },
    ] satisfies CursorLocalSettings[];
    for (const local of excluded) {
      expect(cursorSettingsSchema.safeParse({ local }).success).toBe(false);
    }
  });

  it('keeps the SDK-internal onMcpAuthRequest out of the typed and validated local settings', () => {
    // @ts-expect-error onMcpAuthRequest is reachable only through sdkAgentOptions.local.
    const local: CursorLocalSettings = { onMcpAuthRequest: async () => undefined };
    expect(cursorSettingsSchema.safeParse({ local }).success).toBe(false);
  });

  it('accepts a local connection-state listener and rejects a non-function', () => {
    const local: CursorLocalSettings = { onConnectionStateChange: () => undefined };
    expect(cursorSettingsSchema.parse({ local }).local).toEqual(local);
    expect(
      cursorSettingsSchema.safeParse({ local: { onConnectionStateChange: 'log' } }).success
    ).toBe(false);
  });

  it('checks approval callbacks on both paths and rejects ignored policies', () => {
    const local: CursorLocalSettings = {
      onToolApproval: async () => ({ kind: 'rejected', reason: 'Denied' }),
    };
    expect(cursorSettingsSchema.parse({ local }).local).toEqual(local);
    for (const invalid of [
      { local: { onToolApproval: true } },
      { sdkAgentOptions: { local: { onToolApproval: 'yes' } } },
      { sdkAgentOptions: { onToolApproval: local.onToolApproval } },
      { local, sdkAgentOptions: { local: { cwd: '/repo' } } },
      { local, sdkAgentOptions: { local: undefined } },
      { local, agentId: 'bc-cloud' },
      { agentId: 'bc-cloud', sdkAgentOptions: { local } },
      { agent: fakeAgent, local },
      { local, sdkAgentOptions: { cloud: {} } },
      { agent: fakeAgent, sdkAgentOptions: { local } },
      { cloud: {}, sdkAgentOptions: { local } },
    ]) {
      expect(cursorSettingsSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('rejects send-only outputSchema and non-string credentials', () => {
    const outputSchema = { type: 'object' };
    expect(cursorSettingsSchema.safeParse({ outputSchema }).success).toBe(false);
    expect(() => cursorSettingsSchema.parse({ sdkAgentOptions: { outputSchema } })).toThrow(
      /send option/
    );
    expect(() =>
      cursorSettingsSchema.parse({ sdkAgentOptions: { onToolApproval: vi.fn() } })
    ).toThrow(/under local/);
    expect(
      cursorSettingsSchema.safeParse({ apiKey: async () => ({ token: 'test' }) }).success
    ).toBe(false);
  });

  it('accepts local.loadParentRules and local.onMcpElicitation and rejects invalid values', () => {
    const onMcpElicitation = async () => ({ action: 'decline' as const });
    const local: CursorLocalSettings = { loadParentRules: false, onMcpElicitation };
    expect(cursorSettingsSchema.parse({ local }).local).toEqual(local);
    expect(cursorSettingsSchema.safeParse({ local: { loadParentRules: 'no' } }).success).toBe(
      false
    );
    expect(cursorSettingsSchema.safeParse({ local: { onMcpElicitation: true } }).success).toBe(
      false
    );
  });

  it('accepts cloud.env.id only for type cloud and rejects saved cloud envs combined with repos', () => {
    expect(
      cursorSettingsSchema.parse({ cloud: { env: { type: 'cloud', id: 'env-123' } } }).cloud?.env
    ).toEqual({ type: 'cloud', id: 'env-123' });
    expect(
      cursorSettingsSchema.parse({
        cloud: { env: { type: 'cloud', id: 'env-123', name: 'staging' } },
      }).cloud?.env
    ).toEqual({ type: 'cloud', id: 'env-123', name: 'staging' });
    expect(
      cursorSettingsSchema.safeParse({
        cloud: { env: { type: 'cloud' }, repos: [{ url: 'https://example.test/repo' }] },
      }).success
    ).toBe(true);
    expect(
      cursorSettingsSchema.safeParse({
        cloud: {
          env: { type: 'pool', name: 'workers' },
          repos: [{ url: 'https://example.test/repo' }],
        },
      }).success
    ).toBe(true);
    expect(
      cursorSettingsSchema.safeParse({ cloud: { env: { type: 'machine', name: 'devbox' } } })
        .success
    ).toBe(true);
    for (const cloud of [
      { env: { type: 'pool', id: 'env-123' } },
      { env: { type: 'machine', id: 'env-123' } },
      { env: { type: 'cloud', id: 123 } },
      { env: { type: 'cloud', id: 'env-123' }, repos: [{ url: 'https://example.test/repo' }] },
      { env: { type: 'cloud', name: 'staging' }, repos: [{ url: 'https://example.test/repo' }] },
    ]) {
      expect(cursorSettingsSchema.safeParse({ cloud }).success).toBe(false);
    }
  });

  it('validates local-only run limits on settings and rejects invalid bounds or cloud combos', () => {
    for (const limits of [
      { maxSteps: 1 },
      { maxOutputTokens: 100 },
      { maxSteps: 4_294_967_295, maxOutputTokens: Number.MAX_SAFE_INTEGER },
    ]) {
      expect(cursorSettingsSchema.parse({ limits }).limits).toEqual(limits);
    }
    expect(
      cursorSettingsSchema.safeParse({ agent: fakeAgent, limits: { maxSteps: 2 } }).success
    ).toBe(true);
    // Inherited cloud defaults are ignored when a model explicitly targets a local resume ID or
    // injected local agent, matching CursorAgentManager.acquire precedence.
    expect(
      cursorSettingsSchema.safeParse({
        cloud: {},
        agentId: 'local-id',
        limits: { maxSteps: 1 },
      }).success
    ).toBe(true);
    expect(
      cursorSettingsSchema.safeParse({
        cloud: {},
        agent: fakeAgent,
        limits: { maxSteps: 1 },
      }).success
    ).toBe(true);
    for (const invalid of [
      { limits: {} },
      { limits: { maxSteps: 0 } },
      { limits: { maxSteps: -1 } },
      { limits: { maxSteps: 1.5 } },
      { limits: { maxSteps: 4_294_967_296 } },
      { limits: { maxOutputTokens: 0 } },
      { limits: { maxOutputTokens: -10 } },
      { limits: { maxOutputTokens: Number.MAX_SAFE_INTEGER + 1 } },
      { limits: { maxSteps: 1, extra: 2 } },
      { cloud: {}, limits: { maxSteps: 2 } },
      { sdkAgentOptions: { cloud: {} }, limits: { maxSteps: 2 } },
      { sdkAgentOptions: { cloud: {} }, agentId: 'local-id', limits: { maxSteps: 2 } },
      { agentId: 'bc-cloud', limits: { maxSteps: 2 } },
      { agent: { ...fakeAgent, agentId: 'bc-cloud' }, limits: { maxSteps: 2 } },
    ]) {
      expect(cursorSettingsSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('accepts a trusted sandbox helper path and still rejects unknown sandbox keys', () => {
    const local: CursorLocalSettings = {
      sandboxOptions: { enabled: true, binaryPath: '/opt/cursor/cursorsandbox' },
    };
    expect(cursorSettingsSchema.parse({ local }).local).toEqual(local);
    // The helper path stays optional: the sandbox is usually enabled without one.
    const enabledOnly: CursorLocalSettings = { sandboxOptions: { enabled: true } };
    expect(cursorSettingsSchema.parse({ local: enabledOnly }).local).toEqual(enabledOnly);
    for (const sandboxOptions of [
      { enabled: true, binaryPath: 1 },
      { enabled: true, helperPath: '/opt/cursor/cursorsandbox' },
      { binaryPath: '/opt/cursor/cursorsandbox' },
    ]) {
      expect(cursorSettingsSchema.safeParse({ local: { sandboxOptions } }).success).toBe(false);
    }
  });

  it('accepts string MCP server references on subagents and rejects inline MCP records', () => {
    const validAgents: CursorSettings['agents'] = {
      reviewer: { description: 'review', prompt: 'Review', mcpServers: ['docs'] },
    };
    expect(cursorSettingsSchema.safeParse({ agents: validAgents }).success).toBe(true);
    const invalidAgents: CursorSettings['agents'] = {
      reviewer: {
        description: 'review',
        prompt: 'Review',
        // @ts-expect-error SDK custom subagents reject inline McpServerConfig entries at runtime.
        mcpServers: [{ docs: { command: 'node', skills: 'disabled' } }],
      },
    };
    expect(cursorSettingsSchema.safeParse({ agents: invalidAgents }).success).toBe(false);
  });

  it('accepts the SDK ModelSelection shape, including maxMode, for a subagent model', () => {
    const agents: CursorSettings['agents'] = {
      reviewer: {
        description: 'review',
        prompt: 'Review',
        model: { id: 'composer-2.5', params: [{ id: 'fast', value: 'true' }], maxMode: true },
      },
    };
    expect(cursorSettingsSchema.safeParse({ agents }).success).toBe(true);
    expect(
      cursorSettingsSchema.safeParse({
        agents: { reviewer: { ...agents.reviewer, model: { id: 'composer-2.5', maxMode: 'yes' } } },
      }).success
    ).toBe(false);
  });

  it('accepts only positive safe-integer team IDs', () => {
    expect(cursorSettingsSchema.safeParse({ teamId: 1 }).success).toBe(true);
    for (const teamId of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, '42']) {
      expect(cursorSettingsSchema.safeParse({ teamId }).success).toBe(false);
    }
  });
});

describe('cursorProviderOptionsSchema', () => {
  it('accepts every supported per-call override', () => {
    expect(
      cursorProviderOptionsSchema.parse({
        agentId: 'agent-call',
        mode: 'plan',
        modelParams: [{ id: 'fast', value: 'true' }],
        limits: { maxSteps: 3, maxOutputTokens: 2048 },
        idempotencyKey: 'send-1',
        localForce: true,
      })
    ).toEqual({
      agentId: 'agent-call',
      mode: 'plan',
      modelParams: [{ id: 'fast', value: 'true' }],
      limits: { maxSteps: 3, maxOutputTokens: 2048 },
      idempotencyKey: 'send-1',
      localForce: true,
    });
  });

  it.each([
    { agentId: '' },
    { mode: 'ask' },
    { modelParams: [{ id: 'fast', value: 1 }] },
    { limits: {} },
    { limits: { maxSteps: 0 } },
    { limits: { maxOutputTokens: 1.5 } },
    { localForce: 'yes' },
    { outputSchema: { type: 'object' } },
    { onToolApproval: true },
    { local: { onToolApproval: true } },
    { extra: true },
  ])('rejects invalid per-call options %#', (value) => {
    expect(cursorProviderOptionsSchema.safeParse(value).success).toBe(false);
  });
});

describe('mergeCursorSettings', () => {
  it('does not silently lose a default approval callback when replacing local options', () => {
    const local = { onToolApproval: async () => ({ kind: 'approved' as const }) };
    expect(() => mergeCursorSettings({ local }, { local: { cwd: '/other' } })).toThrow(
      /onToolApproval/
    );
    expect(() =>
      mergeCursorSettings({ sdkAgentOptions: { local } }, { sdkAgentOptions: {} })
    ).toThrow(/onToolApproval/);
    expect(
      mergeCursorSettings({ local }, { local: { ...local, cwd: '/other' } }).local?.onToolApproval
    ).toBe(local.onToolApproval);
  });

  it.each([true, false])(
    'requires explicit approval controls when replacing local settings (%s)',
    (enabled) => {
      const local = {
        onToolApproval: async () => ({ kind: 'rejected' as const, reason: 'Denied' }),
      };
      for (const [control, field] of [
        [{ sandboxOptions: { enabled } }, /sandboxOptions/],
        [{ autoReview: enabled }, /autoReview/],
      ] as const) {
        const policy = { ...local, ...control };
        expect(() => mergeCursorSettings({ local: policy }, { local })).toThrow(field);
        expect(() =>
          mergeCursorSettings(
            { sdkAgentOptions: { local: policy } },
            { sdkAgentOptions: { local } }
          )
        ).toThrow(field);
        expect(() =>
          cursorSettingsSchema.parse({ local: policy, sdkAgentOptions: { local } })
        ).toThrow(field);
        expect(
          cursorSettingsSchema.safeParse({ local: policy, sdkAgentOptions: { local: policy } })
            .success
        ).toBe(true);
      }
    }
  );

  it('uses model settings over defaults and shallow-replaces nested objects', () => {
    const defaults: CursorSettings = {
      mode: 'agent',
      local: { cwd: '/default', autoReview: true },
      mcpServers: { one: { command: 'one' } },
      customTools: { one: { execute: () => 'one' } },
    };
    const overrides: CursorSettings = {
      mode: 'plan',
      local: { cwd: '/override' },
      mcpServers: { two: { command: 'two' } },
      customTools: { two: { execute: () => 'two' } },
    };
    expect(mergeCursorSettings(defaults, overrides)).toEqual({
      mode: 'plan',
      local: { cwd: '/override' },
      mcpServers: { two: { command: 'two' } },
      customTools: { two: overrides.customTools?.two },
    });
  });
});
