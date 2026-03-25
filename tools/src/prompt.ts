import type { AgentParameter } from './types.js';

export function renderPrompt(template: string, params: Record<string, string>): string {
  return template.replace(/\[\[(\w+)\]\]/g, (_match, name: string) => {
    return params[name] ?? '';
  });
}

export function validateParams(
  agentParams: AgentParameter[],
  provided: Record<string, string>,
): void {
  const missing = agentParams
    .filter(p => p.required && !(p.name in provided))
    .map(p => p.name);

  if (missing.length > 0) {
    throw new Error(`Missing required parameters: ${missing.join(', ')}`);
  }
}
