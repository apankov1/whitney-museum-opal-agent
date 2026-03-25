import Anthropic from '@anthropic-ai/sdk';
import type { SpecializedAgentConfig, RunOptions } from './types.js';
import { renderPrompt, validateParams } from './prompt.js';
import { executeToolCall } from './tool-client.js';

const MAX_TOOL_TURNS = 20;

export async function runAgent(
  config: SpecializedAgentConfig,
  paramValues: Record<string, string>,
  tools: Anthropic.Messages.Tool[],
  options: RunOptions,
): Promise<string> {
  validateParams(config.parameters, paramValues);

  const client = new Anthropic();
  const prompt = renderPrompt(config.prompt_template, paramValues);

  const messages: Anthropic.Messages.MessageParam[] = [
    { role: 'user', content: prompt },
  ];

  let totalInput = 0;
  let totalOutput = 0;

  for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
    const response = await client.messages.create({
      model: options.model,
      max_tokens: 4096,
      temperature: config.creativity,
      tools: tools.length > 0 ? tools : undefined,
      messages,
    });

    totalInput += response.usage.input_tokens;
    totalOutput += response.usage.output_tokens;

    const toolUseBlocks = response.content.filter(
      (b): b is Anthropic.Messages.ToolUseBlock => b.type === 'tool_use',
    );

    if (toolUseBlocks.length === 0 || response.stop_reason === 'end_turn') {
      const textBlocks = response.content.filter(
        (b): b is Anthropic.Messages.TextBlock => b.type === 'text',
      );
      const result = textBlocks.map(b => b.text).join('\n');

      if (options.verbose) {
        console.error(`\n[tokens] input: ${totalInput}, output: ${totalOutput}`);
      }

      if (response.stop_reason === 'max_tokens') {
        console.error('[warn] Response truncated — max_tokens reached');
      }

      return result;
    }

    messages.push({ role: 'assistant', content: response.content });

    // Execute tool calls in parallel
    const toolResults = await Promise.all(
      toolUseBlocks.map(async (toolUse): Promise<Anthropic.Messages.ToolResultBlockParam> => {
        if (options.verbose) {
          console.error(`[tool] ${toolUse.name}(${JSON.stringify(toolUse.input)})`);
        }

        try {
          const result = await executeToolCall(
            toolUse.name,
            toolUse.input as Record<string, unknown>,
            options.serviceUrl,
          );

          if (options.verbose) {
            const json = JSON.stringify(result);
            console.error(`[tool] ${toolUse.name} → ${json.slice(0, 200)}${json.length > 200 ? '...' : ''}`);
          }

          return {
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: JSON.stringify(result),
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`[tool] ${toolUse.name} error: ${msg}`);
          return {
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: `Error: ${msg}`,
            is_error: true,
          };
        }
      }),
    );

    messages.push({ role: 'user', content: toolResults });
  }

  console.error(`[warn] Reached max tool turns (${MAX_TOOL_TURNS})`);
  return '';
}
