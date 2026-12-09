import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z
  .object({
    index: z.number().int().nonnegative().default(0),
  })
  .strict();

export const foldAddTool = {
  name: 'fold.add',
  label: 'Add to fold tree',
  description: 'Add the entry at the cursor to a fold tree by index.',
  parameters,
  createExecute:
    (api) =>
    ({ index }) => {
      const result = api.app.folds.addToFoldTree({ index });
      
      if (result.kind === 'rejected') {
        throw new Error(result.message);
      }

      return { kind: result.kind };
    },
} satisfies ToolDefinition<typeof parameters>;
