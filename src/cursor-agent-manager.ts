import { Agent, type AgentOptions, type LocalAgentOptions, type SDKAgent } from '@cursor/sdk';
import type { Logger } from './logger.js';
import type { CursorLocalSettings, CursorProviderOptions, CursorSettings } from './settings.js';

/**
 * `@cursor/sdk` 1.0.24+ accepts only a string `cwd`. Provider settings still
 * allow `string[]` so existing callers keep working; extra entries become
 * additional `dirs` workspace roots.
 */
export function toSdkLocalOptions(local: CursorLocalSettings): LocalAgentOptions {
  const { cwd, dirs, ...rest } = local;
  if (!Array.isArray(cwd)) {
    return {
      ...rest,
      ...(cwd !== undefined ? { cwd } : {}),
      ...(dirs !== undefined ? { dirs } : {}),
    };
  }
  const [primary, ...additional] = cwd;
  // Documented order (docs/configuration.md): the legacy array's extra entries stay adjacent to
  // their `cwd`, and explicit `dirs` merge after them.
  const mergedDirs = [...additional, ...(dirs ?? [])];
  return {
    ...rest,
    ...(primary !== undefined ? { cwd: primary } : {}),
    ...(mergedDirs.length > 0 ? { dirs: mergedDirs } : dirs !== undefined ? { dirs } : {}),
  };
}

export interface AcquireAgentOptions {
  modelScope: object;
  modelId: string;
  apiKey: string;
  settings: CursorSettings;
  callOptions: CursorProviderOptions;
}

export interface CursorAgentCallScope {
  readonly agent: SDKAgent;
  readonly callScoped: boolean;
  invalidate(): void;
  release(): Promise<void>;
}

interface MutexWaiter {
  resolve(): void;
  reject(error: unknown): void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

interface MutexState {
  locked: boolean;
  waiters: MutexWaiter[];
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
}

function canonicalizeToolList(tools: CursorSettings['tools']): string[] | null {
  return tools === undefined ? null : [...tools].sort();
}

function canonicalizeJson(value: unknown): unknown {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map((item) => canonicalizeJson(item));
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const sorted = Object.create(null) as Record<string, unknown>;
    for (const [key, entryValue] of entries) sorted[key] = canonicalizeJson(entryValue);
    return sorted;
  }
  return value;
}

const objectIdentities = new WeakMap<object, number>();
let nextObjectIdentity = 0;

function objectIdentity(value: object | undefined): number | null {
  if (value === undefined) return null;
  let identity = objectIdentities.get(value);
  if (identity === undefined) {
    identity = ++nextObjectIdentity;
    objectIdentities.set(value, identity);
  }
  return identity;
}

// Cursor does not persist the approval policy. Forward the handler together with
// the controls that determine which operations reach it, without replaying cwd,
// custom tools or other creation settings. An explicit SDK local object wins.
function resumeLocalOptions(settings: CursorSettings): LocalAgentOptions | undefined {
  if (settings.sdkAgentOptions && 'local' in settings.sdkAgentOptions) {
    return settings.sdkAgentOptions.local;
  }
  if (!settings.local?.onToolApproval) return undefined;
  const { onToolApproval, autoReview, sandboxOptions } = settings.local;
  return {
    onToolApproval,
    ...(autoReview !== undefined ? { autoReview } : {}),
    ...(sandboxOptions !== undefined ? { sandboxOptions } : {}),
  };
}

/**
 * Resume handles must not be shared across different prompts or tool restrictions.
 * Include effective escape-hatch overrides so the key matches the SDK options.
 * `subagentInherit` decides whether `Task` children receive the tool restrictions and holds
 * live executors, so it is keyed by object identity. `resourceProviderOptions` and `fs` decide
 * where the agent's own tools run and are live objects or factories, keyed the same way.
 * `teamId` is not persisted by the SDK, so a handle resumed for one team must not serve another.
 * `mcpServers` is not persisted by the SDK either and is re-passed on resume, so its canonical
 * effective configuration (including per-server `skills` policy and removals) is included in the
 * key. `hostMcpBridgeUrls` selects which MCP URLs bypass the local admin MCP policy.
 * `onMcpAuthRequest` answers the agent's MCP sign-in requests, `onMcpElicitation` handles MCP URL
 * elicitation challenges, `onToolApproval` decides local operations, and `onConnectionStateChange`
 * is the caller's retry listener. The SDK keeps these on the handle, so they are keyed by
 * function identity. Sandbox and Auto-review settings affect which operations ask for approval.
 * `loadParentRules` controls whether extra workspace `dirs` load ancestor `AGENTS.md` files
 * and is likewise not persisted.
 */
export function resumeCacheKey(agentId: string, settings: CursorSettings): string {
  const effective = { ...settings, ...settings.sdkAgentOptions };
  const local = resumeLocalOptions(settings);
  return JSON.stringify({
    agentId,
    systemPrompt: effective.systemPrompt ?? null,
    tools: canonicalizeToolList(effective.tools),
    disallowedTools: canonicalizeToolList(effective.disallowedTools),
    teamId: effective.teamId ?? null,
    mcpServers: canonicalizeJson(effective.mcpServers),
    loadParentRules: local?.loadParentRules ?? null,
    subagentInherit: objectIdentity(local?.subagentInherit),
    resourceProviderOptions: objectIdentity(local?.resourceProviderOptions),
    fs: objectIdentity(local?.fs),
    reportedWorkspacePath: local?.reportedWorkspacePath ?? null,
    hostMcpBridgeUrls: local?.hostMcpBridgeUrls ? [...local.hostMcpBridgeUrls].sort() : null,
    onMcpAuthRequest: objectIdentity(local?.onMcpAuthRequest),
    onMcpElicitation: objectIdentity(local?.onMcpElicitation),
    onToolApproval: objectIdentity(local?.onToolApproval),
    autoReview: local?.autoReview ?? null,
    sandboxOptions: canonicalizeJson(local?.sandboxOptions),
    onConnectionStateChange: objectIdentity(local?.onConnectionStateChange),
  });
}

export class CursorAgentManager {
  private resumedAgents = new Map<string, Promise<SDKAgent>>();
  private modelAgents = new WeakMap<object, Promise<SDKAgent>>();
  private readonly ownedAgents = new Set<SDKAgent>();
  private readonly pendingAgents = new Set<Promise<SDKAgent>>();
  private readonly mutexes = new Map<string, MutexState>();

  constructor(private readonly logger: Logger) {}

  hasCachedModelAgent(modelScope: object): boolean {
    return this.modelAgents.has(modelScope);
  }

  async acquire(options: AcquireAgentOptions): Promise<CursorAgentCallScope> {
    const resumeId = options.callOptions.agentId ?? options.settings.agentId;
    if (resumeId) {
      const effective = { ...options.settings, ...options.settings.sdkAgentOptions };
      if (resumeId.startsWith('bc-') && effective.systemPrompt !== undefined) {
        throw new Error('systemPrompt is supported only by local Cursor agents');
      }
      if (resumeId.startsWith('bc-') && effective.local?.onToolApproval) {
        throw new Error('onToolApproval is supported only by local Cursor agents');
      }
      const cacheKey = resumeCacheKey(resumeId, options.settings);
      const agentPromise = this.resumeAgent(resumeId, options);
      const agent = await agentPromise;
      return this.scope(agent, false, () => {
        if (this.resumedAgents.get(cacheKey) === agentPromise) {
          this.resumedAgents.delete(cacheKey);
        }
      });
    }
    if (options.settings.agent) return this.scope(options.settings.agent, false);
    if (options.settings.createNewAgentPerCall) {
      const agent = await this.createAgent(options);
      return this.scope(agent, true);
    }

    let agentPromise = this.modelAgents.get(options.modelScope);
    if (!agentPromise) {
      agentPromise = this.createAgent(options);
      this.modelAgents.set(options.modelScope, agentPromise);
      void agentPromise.catch(() => {
        if (this.modelAgents.get(options.modelScope) === agentPromise) {
          this.modelAgents.delete(options.modelScope);
        }
      });
    }
    const agent = await agentPromise;
    return this.scope(agent, false, () => {
      if (this.modelAgents.get(options.modelScope) === agentPromise) {
        this.modelAgents.delete(options.modelScope);
      }
    });
  }

  async serialize<T>(
    agent: SDKAgent,
    signal: AbortSignal | undefined,
    task: () => Promise<T>
  ): Promise<T> {
    const release = await this.acquireMutex(agent, signal);
    try {
      if (signal?.aborted) throw abortReason(signal);
      return await task();
    } finally {
      release();
    }
  }

  async close(): Promise<void> {
    const pending = [...this.pendingAgents];
    if (pending.length > 0) await Promise.allSettled(pending);
    const agents = [...this.ownedAgents];
    this.ownedAgents.clear();
    this.resumedAgents.clear();
    this.modelAgents = new WeakMap();
    for (const agent of agents) this.closeAgent(agent);
  }

  private resumeAgent(agentId: string, options: AcquireAgentOptions): Promise<SDKAgent> {
    const cacheKey = resumeCacheKey(agentId, options.settings);
    let agentPromise = this.resumedAgents.get(cacheKey);
    if (!agentPromise) {
      const resumeOptions = this.resumeOptions(agentId, options);
      agentPromise = this.track(
        Agent.resume(agentId, resumeOptions).then((agent) => this.own(agent))
      );
      this.resumedAgents.set(cacheKey, agentPromise);
      void agentPromise.catch(() => {
        if (this.resumedAgents.get(cacheKey) === agentPromise) {
          this.resumedAgents.delete(cacheKey);
        }
      });
    }
    return agentPromise;
  }

  private async createAgent(options: AcquireAgentOptions): Promise<SDKAgent> {
    return this.track(Agent.create(this.createOptions(options)).then((agent) => this.own(agent)));
  }

  private createOptions(options: AcquireAgentOptions): AgentOptions {
    const { settings, callOptions } = options;
    let local = settings.local ? toSdkLocalOptions(settings.local) : undefined;
    if (settings.customTools) local = { ...local, customTools: settings.customTools };
    const runtime = settings.cloud
      ? { cloud: settings.cloud }
      : { local: local ?? ({} as NonNullable<AgentOptions['local']>) };
    return {
      model: {
        id: options.modelId,
        params: callOptions.modelParams ?? settings.modelParams,
      },
      apiKey: options.apiKey,
      ...(settings.agentName ? { name: settings.agentName } : {}),
      ...(settings.teamId !== undefined ? { teamId: settings.teamId } : {}),
      mode: callOptions.mode ?? settings.mode ?? 'agent',
      ...runtime,
      ...(settings.mcpServers ? { mcpServers: settings.mcpServers } : {}),
      ...(settings.agents ? { agents: settings.agents } : {}),
      ...(settings.systemPrompt !== undefined ? { systemPrompt: settings.systemPrompt } : {}),
      ...(settings.tools !== undefined ? { tools: settings.tools } : {}),
      ...(settings.disallowedTools !== undefined
        ? { disallowedTools: settings.disallowedTools }
        : {}),
      ...(settings.sdkAgentOptions ?? {}),
    };
  }

  private resumeOptions(agentId: string, options: AcquireAgentOptions): Partial<AgentOptions> {
    const { settings } = options;
    const local = resumeLocalOptions(settings);
    return {
      apiKey: options.apiKey,
      ...(local ? { local } : {}),
      ...(settings.teamId !== undefined ? { teamId: settings.teamId } : {}),
      ...(settings.mcpServers ? { mcpServers: settings.mcpServers } : {}),
      ...(settings.agents ? { agents: settings.agents } : {}),
      ...(settings.systemPrompt !== undefined ? { systemPrompt: settings.systemPrompt } : {}),
      ...(settings.tools !== undefined ? { tools: settings.tools } : {}),
      ...(settings.disallowedTools !== undefined
        ? { disallowedTools: settings.disallowedTools }
        : {}),
      ...(settings.sdkAgentOptions ?? {}),
    };
  }

  private own(agent: SDKAgent): SDKAgent {
    this.ownedAgents.add(agent);
    return agent;
  }

  private track(promise: Promise<SDKAgent>): Promise<SDKAgent> {
    this.pendingAgents.add(promise);
    void promise.finally(() => this.pendingAgents.delete(promise)).catch(() => undefined);
    return promise;
  }

  private scope(
    agent: SDKAgent,
    callScoped: boolean,
    invalidate: () => void = () => undefined
  ): CursorAgentCallScope {
    let released = false;
    return {
      agent,
      callScoped,
      invalidate,
      release: async () => {
        if (released) return;
        released = true;
        if (callScoped) {
          this.ownedAgents.delete(agent);
          this.closeAgent(agent);
        }
      },
    };
  }

  private closeAgent(agent: SDKAgent): void {
    try {
      agent.close();
    } catch (error) {
      this.logger.warn('Failed to close a Cursor SDK agent.', error);
    }
  }

  private async acquireMutex(agent: SDKAgent, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw abortReason(signal);
    const agentId = agent.agentId;
    let state = this.mutexes.get(agentId);
    if (!state) {
      state = { locked: false, waiters: [] };
      this.mutexes.set(agentId, state);
    }
    if (!state.locked) {
      state.locked = true;
      return () => this.releaseMutex(agentId, state);
    }

    await new Promise<void>((resolve, reject) => {
      const waiter: MutexWaiter = { resolve, reject, signal };
      if (signal) {
        waiter.onAbort = () => {
          const index = state.waiters.indexOf(waiter);
          if (index >= 0) state.waiters.splice(index, 1);
          reject(abortReason(signal));
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      state.waiters.push(waiter);
    });
    return () => this.releaseMutex(agentId, state);
  }

  private releaseMutex(agentId: string, state: MutexState): void {
    while (state.waiters.length > 0) {
      const waiter = state.waiters.shift();
      if (!waiter) break;
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener('abort', waiter.onAbort);
      }
      if (waiter.signal?.aborted) {
        waiter.reject(abortReason(waiter.signal));
        continue;
      }
      waiter.resolve();
      return;
    }
    state.locked = false;
    this.mutexes.delete(agentId);
  }
}
