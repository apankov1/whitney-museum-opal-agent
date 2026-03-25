import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AgentConfig, SpecializedAgentConfig, WorkflowAgentConfig } from './types.js';

export function loadAgentConfig(filePath: string): AgentConfig {
  const raw = readFileSync(resolve(filePath), 'utf-8');
  const config = JSON.parse(raw) as AgentConfig;

  if (!config.agent_type || !config.agent_id) {
    throw new Error(`Invalid agent config: missing agent_type or agent_id in ${filePath}`);
  }

  return config;
}

export function resolveWorkflowAgents(
  workflow: WorkflowAgentConfig,
  agentsDir: string,
): Map<string, SpecializedAgentConfig> {
  const dir = resolve(agentsDir);
  const files = readdirSync(dir).filter(f => f.endsWith('.json'));
  const agentMap = new Map<string, SpecializedAgentConfig>();

  for (const file of files) {
    const config = loadAgentConfig(join(dir, file));
    if (config.agent_type === 'specialized') {
      agentMap.set(config.agent_id, config);
    }
  }

  for (const requiredId of workflow.specialized_agents_required) {
    if (!agentMap.has(requiredId)) {
      throw new Error(
        `Workflow requires agent "${requiredId}" but it was not found in ${dir}`,
      );
    }
  }

  return agentMap;
}

export function listAgents(agentsDir: string): AgentConfig[] {
  const dir = resolve(agentsDir);
  const files = readdirSync(dir).filter(f => f.endsWith('.json'));
  return files.map(f => loadAgentConfig(join(dir, f)));
}
