import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z
  .object({
    name: z.string().min(1),
  })
  .strict();

export const foldCreateTool = {
  name: 'fold.create',
  label: 'Create fold tree',
  description: 'Create a fold tree in the current view.',
  parameters,
  createExecute:
    (api) =>
    ({ name }) => {
      const result = api.app.folds.createFoldTree(name);

      if (result.kind === 'rejected') {
        throw new Error(result.message);
      }

      return { kind: result.kind };
    },
} satisfies ToolDefinition<typeof parameters>;
