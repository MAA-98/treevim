import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const navigationLastSiblingTool = {
  name: 'navigation.lastSibling',
  label: 'Navigate to last sibling',
  description: 'Move the cursor to the last sibling of the current entry.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.lastSibling();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
