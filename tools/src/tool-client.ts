import type Anthropic from '@anthropic-ai/sdk';
import type { DiscoveryTool, DiscoveryResponse } from './types.js';

export async function fetchDiscovery(serviceUrl: string): Promise<DiscoveryTool[]> {
  let response: Response;
  try {
    response = await fetch(`${serviceUrl}/discovery`);
  } catch {
    throw new Error(
      `Cannot connect to tool service at ${serviceUrl}.\n` +
      `Start it with: cd tools && npm run dev`,
    );
  }

  if (!response.ok) {
    throw new Error(`Tool service returned ${response.status} from /discovery`);
  }

  const data = (await response.json()) as DiscoveryResponse;
  return data.tools;
}

export function toAnthropicTools(
  discoveryTools: DiscoveryTool[],
  enabledTools: string[],
): Anthropic.Messages.Tool[] {
  return discoveryTools
    .filter(t => enabledTools.includes(t.name))
    .map(t => {
      const properties: Record<string, { type: string; description: string }> = {};
      const required: string[] = [];

      for (const p of t.parameters) {
        properties[p.name] = { type: p.type, description: p.description };
        if (p.required) required.push(p.name);
      }

      return {
        name: t.name,
        description: t.description,
        input_schema: {
          type: 'object' as const,
          properties,
          required,
        },
      };
    });
}

export async function executeToolCall(
  toolName: string,
  input: Record<string, unknown>,
  serviceUrl: string,
): Promise<unknown> {
  const response = await fetch(`${serviceUrl}/tools/${toolName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ parameters: input }),
  });

  if (!response.ok) {
    let msg = `Tool ${toolName} returned ${response.status}`;
    try {
      const body = await response.json() as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      // Non-JSON error response (e.g. HTML error page from Cloudflare)
    }
    throw new Error(msg);
  }

  return await response.json();
}
