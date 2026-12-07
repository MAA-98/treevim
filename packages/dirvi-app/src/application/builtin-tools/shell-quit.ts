import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const quitTool = {
  name: 'quit',
  label: 'Quit',
  description: 'Quit treevim.',
  parameters,
  createExecute: (api) => () => {
    api.shell.quit('');
    return null;
  },
} satisfies ToolDefinition<typeof parameters>;
