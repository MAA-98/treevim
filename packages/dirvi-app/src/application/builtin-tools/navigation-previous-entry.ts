import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const navigationPreviousEntryTool = {
  name: 'navigation.previousEntry',
  label: 'Navigate to previous entry',
  description: 'Move the cursor to the previous visible entry.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.prevEntry();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
