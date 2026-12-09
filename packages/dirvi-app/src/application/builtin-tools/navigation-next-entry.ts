import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const navigationNextEntryTool = {
  name: 'navigation.nextEntry',
  label: 'Navigate to next entry',
  description: 'Move the cursor to the next visible entry.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.nextEntry();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
