import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z
  .object({
    index: z.number().int().nonnegative().default(0),
  })
  .strict();

export const foldRemoveTool = {
  name: 'fold.remove',
  label: 'Remove from fold tree',
  description: 'Remove the entry at the cursor from a fold tree by index.',
  parameters,
  createExecute:
    (api) =>
    ({ index }) => {
      const result = api.app.folds.removeFromFoldTree({ index });

      if (result.kind === 'rejected') {
        throw new Error(result.message);
      }

      return { kind: result.kind };
    },
} satisfies ToolDefinition<typeof parameters>;
