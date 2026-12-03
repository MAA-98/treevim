import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import type { ActiveToolRegistration, ActiveTools } from '@mak-98/dirvi-app';
import type { CallToolResult, Tool } from '@modelcontextprotocol/server';

type ToolSnapshot = {
  tools: Tool[];
  names: ReadonlyMap<string, string>;
};

const mcpInputSchema = z
  .object({
    type: z.literal('object'),
    properties: z.record(z.string(), z.json()).optional(),
    required: z.array(z.string()).optional(),
  })
  .catchall(z.json());

export const createMcpTools = (activeTools: ActiveTools) => {
  const snapshots = new WeakMap<ActiveToolRegistration, ToolSnapshot>();

  const snapshotFor = (registration: ActiveToolRegistration): ToolSnapshot => {
    const existing = snapshots.get(registration);
    if (existing !== undefined) {
      return existing;
    }

    const generation = randomBytes(12).toString('hex');
    const tools: Tool[] = [];
    const names = new Map<string, string>();

    for (const [name, tool] of registration.tools) {
      const hint = name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 18);
      const mcpName = `t_${generation}_${tools.length.toString(36)}_${hint}`;
      
      const inputSchema = mcpInputSchema.parse(
        z.toJSONSchema(tool.parameters, {
          io: 'input',
          target: 'draft-07',
        }),
      );

      tools.push({
        name: mcpName,
        title: tool.label,
        description: tool.description,
        inputSchema,
      });
      names.set(mcpName, name);
    }

    const snapshot = { tools, names };
    snapshots.set(registration, snapshot);
    return snapshot;
  };

  return {
    list: (): Tool[] => {
      const registration = activeTools.get();
      return registration === undefined
        ? []
        : [...snapshotFor(registration).tools];
    },

    call: async (
      mcpName: string,
      input: unknown,
      signal: AbortSignal,
    ): Promise<CallToolResult> => {
      try {
        const registration = activeTools.get();
        if (registration === undefined) {
          throw new Error('No app is ready.');
        }

        const name = snapshotFor(registration).names.get(mcpName);
        if (name === undefined) {
          throw new Error('Tool not found or registry has changed.');
        }

        // No await between the identity check and invocation.
        if (activeTools.get() !== registration) {
          throw new Error('The tool registry has changed.');
        }

        const value = await registration.invoke(name, input, signal);
        signal.throwIfAborted();

        // JsonValue is a static type; check it at the wire boundary too.
        const jsonValue = z.json().parse(value);
        return {
          content: [{ type: 'text', text: JSON.stringify(jsonValue) }],
        };
      } catch (error: unknown) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : String(error),
            },
          ],
        };
      }
    },
  };
};
