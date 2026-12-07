import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z
  .object({
    appId: z.string().min(1),
    input: z.string().optional(),
  })
  .strict();

export const appSwitchTool = {
  name: 'app.switch',
  label: 'Switch app',
  description: 'Load and switch to an app.',
  parameters,
  createExecute:
    (api) =>
    async ({ appId, input }) => {
      const result = await api.shell.loadApp(appId, input);

      if (result.kind !== 'loaded') {
        throw new Error(result.message);
      }

      return null;
    },
} satisfies ToolDefinition<typeof parameters>;
