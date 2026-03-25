import 'dotenv/config';
import { Command } from 'commander';
import { loadAgentConfig, resolveWorkflowAgents, listAgents } from './config.js';
import { fetchDiscovery, toAnthropicTools } from './tool-client.js';
import { runAgent } from './runner.js';
import { runWorkflow } from './workflow.js';
import type { SpecializedAgentConfig, WorkflowAgentConfig } from './types.js';

const DEFAULT_SERVICE_URL = process.env.TOOL_SERVICE_URL ?? 'http://localhost:8787';
const DEFAULT_MODEL = process.env.CLAUDE_MODEL ?? 'claude-sonnet-4-6';

function collectParams(value: string, previous: Record<string, string>): Record<string, string> {
  const eq = value.indexOf('=');
  if (eq === -1) throw new Error(`Invalid param format: "${value}". Use --param key=value`);
  previous[value.slice(0, eq)] = value.slice(eq + 1);
  return previous;
}

const program = new Command();

program
  .name('whitney-harness')
  .description('Local test harness for Whitney Museum Opal agents')
  .version('0.1.0');

program
  .command('run')
  .description('Run an agent or workflow')
  .argument('<agent-json>', 'Path to agent JSON config file')
  .option('-p, --param <key=value>', 'Agent parameter (repeatable)', collectParams, {})
  .option('--service-url <url>', 'Tool service URL', DEFAULT_SERVICE_URL)
  .option('--model <model>', 'Claude model ID', DEFAULT_MODEL)
  .option('--agents-dir <path>', 'Directory containing agent JSON files', '../agents')
  .option('-v, --verbose', 'Show tool calls and token usage')
  .action(async (agentJson: string, options) => {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.error('ANTHROPIC_API_KEY not set. Add it to tools/.env or export it.');
      process.exit(1);
    }

    const config = loadAgentConfig(agentJson);
    const runOpts = {
      model: options.model as string,
      serviceUrl: options.serviceUrl as string,
      verbose: !!options.verbose,
    };

    if (config.agent_type === 'workflow') {
      const agentMap = resolveWorkflowAgents(config as WorkflowAgentConfig, options.agentsDir as string);
      const needsTools = (config as WorkflowAgentConfig).specialized_agents_required.some(
        id => (agentMap.get(id)?.enabled_tools.length ?? 0) > 0,
      );
      const discoveryTools = needsTools ? await fetchDiscovery(runOpts.serviceUrl) : [];

      await runWorkflow(
        config as WorkflowAgentConfig,
        agentMap,
        options.param as Record<string, string>,
        discoveryTools,
        runOpts,
      );
    } else {
      const specialized = config as SpecializedAgentConfig;
      let tools: ReturnType<typeof toAnthropicTools> = [];

      if (specialized.enabled_tools.length > 0) {
        const discoveryTools = await fetchDiscovery(runOpts.serviceUrl);
        tools = toAnthropicTools(discoveryTools, specialized.enabled_tools);
      }

      const result = await runAgent(specialized, options.param as Record<string, string>, tools, runOpts);
      console.log(result);
    }
  });

program
  .command('list')
  .description('List available agents')
  .option('--agents-dir <path>', 'Directory containing agent JSON files', '../agents')
  .action((options) => {
    const agents = listAgents(options.agentsDir as string);
    for (const a of agents) {
      const type = a.agent_type.padEnd(12);
      const tools = a.agent_type === 'specialized'
        ? (a as SpecializedAgentConfig).enabled_tools.join(', ') || 'none'
        : (a as WorkflowAgentConfig).steps.map(s => s.name).join(' → ');
      const params = a.agent_type === 'specialized'
        ? (a as SpecializedAgentConfig).parameters
            .filter(p => p.required)
            .map(p => p.name)
            .join(', ')
        : '';

      console.log(`${type} ${a.name}`);
      console.log(`           id: ${a.agent_id}`);
      if (tools) console.log(`           tools/steps: ${tools}`);
      if (params) console.log(`           required params: ${params}`);
      console.log();
    }
  });

program
  .command('discover')
  .description('Show tools from the tool service')
  .option('--service-url <url>', 'Tool service URL', DEFAULT_SERVICE_URL)
  .action(async (options) => {
    const tools = await fetchDiscovery(options.serviceUrl as string);
    for (const t of tools) {
      console.log(`${t.name}`);
      console.log(`  ${t.description}`);
      for (const p of t.parameters) {
        const req = p.required ? '(required)' : '(optional)';
        console.log(`  --${p.name} ${req}: ${p.description}`);
      }
      console.log();
    }
  });

program.parse();
