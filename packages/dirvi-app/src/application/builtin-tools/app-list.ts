import { z } from 'zod';
import type { ToolDefinition } from 'dirvi-apis';

const parameters = z.object({}).strict();

export const appListTool = {
  name: 'app.list',
  label: 'List apps',
  description: 'List the available apps.',
  parameters,
  createExecute: (api) => () => [...api.shell.listApps()],
} satisfies ToolDefinition<typeof parameters>;
