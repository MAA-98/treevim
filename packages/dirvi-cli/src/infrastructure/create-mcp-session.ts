import { McpServer } from '@modelcontextprotocol/server';

import type { createMcpTools } from './create-mcp-tools.js';

type McpTools = ReturnType<typeof createMcpTools>;

export const createMcpSession = (mcpTools: McpTools): McpServer => {
  const server = new McpServer({ name: 'treevim', version: '0.1.0' });

  server.server.registerCapabilities({
    tools: { listChanged: true },
  });

  server.server.setRequestHandler('tools/list', () => ({
    tools: mcpTools.list(),
  }));

  server.server.setRequestHandler('tools/call', (request, ctx) =>
    mcpTools.call(
      request.params.name,
      request.params.arguments ?? {},
      ctx.mcpReq.signal,
    ),
  );

  return server;
};
