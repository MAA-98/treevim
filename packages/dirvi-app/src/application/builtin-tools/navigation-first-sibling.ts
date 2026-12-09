import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const navigationFirstSiblingTool = {
  name: 'navigation.firstSibling',
  label: 'Navigate to first sibling',
  description: 'Move the cursor to the first sibling of the current entry.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.firstSibling();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
