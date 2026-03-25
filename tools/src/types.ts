// --- Agent JSON schemas (mirrors agents/*.json structure) ---

export interface AgentParameter {
  name: string;
  type: string;
  default: string | null;
  required: boolean;
  description: string;
}

export interface SpecializedAgentConfig {
  schema_version: string;
  agent_type: 'specialized';
  name: string;
  agent_id: string;
  creativity: number;
  parameters: AgentParameter[];
  prompt_template: string;
  enabled_tools: string[];
  inference_type: string;
  [key: string]: unknown;
}

export interface WorkflowStep {
  step_id: string;
  step_type: string;
  name: string;
  description: string;
  agent_id: string;
  parameters_schema: Record<string, unknown>;
  next_step_id: string | null;
  timeout_seconds: number;
}

export interface WorkflowAgentConfig {
  schema_version: string;
  agent_type: 'workflow';
  name: string;
  agent_id: string;
  steps: WorkflowStep[];
  specialized_agents_required: string[];
  [key: string]: unknown;
}

export type AgentConfig = SpecializedAgentConfig | WorkflowAgentConfig;

// --- Tool service /discovery response ---

export interface DiscoveryToolParameter {
  name: string;
  description: string;
  type: string;
  required: boolean;
}

export interface DiscoveryTool {
  name: string;
  description: string;
  parameters: DiscoveryToolParameter[];
}

export interface DiscoveryResponse {
  schema_version: string;
  tools: DiscoveryTool[];
}

// --- Shared options for agent execution ---

export interface RunOptions {
  model: string;
  serviceUrl: string;
  verbose: boolean;
}
