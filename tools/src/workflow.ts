import type { WorkflowAgentConfig, SpecializedAgentConfig, DiscoveryTool, RunOptions } from './types.js';
import { toAnthropicTools } from './tool-client.js';
import { runAgent } from './runner.js';

function orderSteps(workflow: WorkflowAgentConfig): WorkflowAgentConfig['steps'] {
  const stepMap = new Map(workflow.steps.map(s => [s.step_id, s]));
  const referenced = new Set(workflow.steps.map(s => s.next_step_id).filter(Boolean));

  // Find the first step (not referenced as next by any other step)
  let current = workflow.steps.find(s => !referenced.has(s.step_id));
  if (!current) current = workflow.steps[0];

  const ordered = [];
  const visited = new Set<string>();

  while (current && !visited.has(current.step_id)) {
    ordered.push(current);
    visited.add(current.step_id);
    current = current.next_step_id ? stepMap.get(current.next_step_id) : undefined;
  }

  return ordered;
}

export async function runWorkflow(
  workflow: WorkflowAgentConfig,
  agentMap: Map<string, SpecializedAgentConfig>,
  initialParams: Record<string, string>,
  discoveryTools: DiscoveryTool[],
  options: RunOptions,
): Promise<string> {
  const steps = orderSteps(workflow);
  let previousOutput = '';
  let currentParams = { ...initialParams };

  for (const step of steps) {
    const agentConfig = agentMap.get(step.agent_id);
    if (!agentConfig) {
      throw new Error(`Agent "${step.agent_id}" required by step "${step.name}" not found`);
    }

    if (previousOutput) {
      currentParams = { ...currentParams, content: previousOutput };
    }

    const tools = toAnthropicTools(discoveryTools, agentConfig.enabled_tools);

    console.error(`\n--- Step: ${step.name} (${agentConfig.name}) ---\n`);

    previousOutput = await runAgent(agentConfig, currentParams, tools, options);
    console.log(previousOutput);
  }

  return previousOutput;
}
