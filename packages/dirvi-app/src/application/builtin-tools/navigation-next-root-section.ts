import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const nextRootSectionTool = {
  name: 'navigation.nextRootSection',
  label: 'Next root section',
  description: 'Navigate to the next root section.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.nextRootSection();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
