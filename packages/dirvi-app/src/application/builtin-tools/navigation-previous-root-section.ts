import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const previousRootSectionTool = {
  name: 'navigation.previousRootSection',
  label: 'Previous root section',
  description: 'Navigate to the previous root section.',
  parameters,
  createExecute: (api) => () => {
    const result = api.app.navigation.previousRootSection();

    if (result.kind === 'rejected') {
      throw new Error(result.message);
    }

    return { kind: result.kind };
  },
} satisfies ToolDefinition<typeof parameters>;
