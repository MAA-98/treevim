import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ActiveTools } from '@mak-98/dirvi-app';
import {
  localhostHostValidation,
  localhostOriginValidation,
  NodeStreamableHTTPServerTransport,
} from '@modelcontextprotocol/node';

import { createMcpSession } from './create-mcp-session.js';
import { createMcpTools } from './create-mcp-tools.js';

/**
 * An SDK server and transport belonging to one MCP session.
 *
 * `open` counts responses that have not closed, including SSE responses.
 * `lastActive` is updated when a response closes and is used for idle cleanup.
 */
type Session = {
  server: ReturnType<typeof createMcpSession>;
  transport: NodeStreamableHTTPServerTransport;
  open: number;
  lastActive: number;
};

type Options = {
  port: number;
  token: string;
  onError: (error: unknown) => void;
};

/**
 * Per-process session and request-body limits, plus the idle timeout for
 * sessions with no open responses.
 */
const MAX_SESSIONS = 16;
const MAX_BODY_BYTES = 1024 * 1024;
const IDLE_MS = 30 * 60_000;

/**
 * Produces fixed-length digests for timing-safe authorization comparison.
 * This does not encrypt the bearer token.
 */
const digest = (value: string): Buffer =>
  createHash('sha256').update(value).digest();

/** Sends an HTTP error using a JSON-RPC error envelope. */
const replyError = (
  res: ServerResponse,
  status: number,
  message: string,
): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32000, message },
      id: null,
    }),
  );
};

/**
 * Starts a stateful MCP Streamable HTTP server on IPv4 loopback.
 *
 * Requests must provide the configured bearer token and pass the SDK's
 * localhost Host and Origin checks. Each MCP session gets its own server and
 * transport; sessions share the active-app tool adapter.
 *
 * Changes to the active tool registration trigger tool-list change
 * notifications for connected sessions. Delivery is not persisted for replay.
 *
 * @param activeTools - Source of the current app's tools and guarded invoker.
 * @param options.port - Loopback port, from 1 through 65535.
 * @param options.token - Bearer token as 64 lowercase hexadecimal characters.
 * @param options.onError - Receives asynchronous request and notification errors.
 * @returns A handle for stopping the server and its sessions.
 */
export const createMcpHttpServer = async (
  activeTools: ActiveTools,
  { port, token, onError }: Options,
) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('MCP port must be an integer from 1 to 65535.');
  }

  if (!/^[0-9a-f]{64}$/.test(token)) {
    throw new Error('TREEVIM_MCP_TOKEN must be 64 lowercase hex characters.');
  }

  const expectedAuthorization = digest(`Bearer ${token}`);
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();
  const mcpTools = createMcpTools(activeTools);

  const sessions = new Map<string, Session>();
  // Includes sessions still processing their initial request.
  const allocated = new Set<Session>();
  let stopping = false;

  const trackResponse = (session: Session, res: ServerResponse): void => {
    session.open += 1;
    res.once('close', () => {
      session.open -= 1;
      session.lastActive = Date.now();
    });
  };

  const handleRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    if (stopping) {
      replyError(res, 503, 'Server is stopping.');
      return;
    }

    if (!validateHost(req, res) || !validateOrigin(req, res)) {
      return;
    }

    const actualAuthorization = digest(req.headers.authorization ?? '');
    if (!timingSafeEqual(actualAuthorization, expectedAuthorization)) {
      replyError(res, 401, 'Unauthorized.');
      return;
    }

    if (req.url !== '/mcp') {
      replyError(res, 404, 'Not found.');
      return;
    }

    const sessionId = req.headers['mcp-session-id'];

    if (typeof sessionId === 'string') {
      const session = sessions.get(sessionId);

      if (session === undefined) {
        replyError(res, 404, 'Session not found.');
        return;
      }

      trackResponse(session, res);
      await session.transport.handleRequest(req, res);
      return;
    }

    if (req.method !== 'POST') {
      replyError(res, 400, 'Session ID required.');
      return;
    }

    if (allocated.size >= MAX_SESSIONS) {
      replyError(res, 503, 'Too many MCP sessions.');
      return;
    }

    const server = createMcpSession(mcpTools);
    let session: Session;

    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      maxRequestBodySize: MAX_BODY_BYTES,
      onsessioninitialized: (id) => {
        sessions.set(id, session);
      },
    });

    session = { server, transport, open: 0, lastActive: Date.now() };
    allocated.add(session);

    transport.onclose = () => {
      allocated.delete(session);
      if (transport.sessionId !== undefined) {
        sessions.delete(transport.sessionId);
      }
    };

    trackResponse(session, res);

    try {
      await server.connect(transport);

      if (stopping) {
        replyError(res, 503, 'Server is stopping.');
        return;
      }

      // The SDK reads and size-limits the body and validates initialization.
      await transport.handleRequest(req, res);
    } finally {
      // An invalid initial request did not create a session.
      if (transport.sessionId === undefined || stopping) {
        await server.close();
      }
    }
  };

  const httpServer = createServer((req, res) => {
    void handleRequest(req, res).catch((error: unknown) => {
      onError(error);
      if (!res.headersSent) {
        replyError(res, 500, 'MCP request failed.');
      } else {
        res.destroy();
      }
    });
  });

  const unsubscribe = activeTools.subscribe(() => {
    for (const session of sessions.values()) {
      void session.server.server.sendToolListChanged().catch(onError);
    }
  });

  // An open response, including an SSE stream, prevents idle cleanup. A closed
  // session is removed from the session collections by the transport's onclose.
  const idleTimer = setInterval(() => {
    const cutoff = Date.now() - IDLE_MS;
    for (const session of allocated) {
      if (session.open === 0 && session.lastActive < cutoff) {
        void session.server.close().catch(onError);
      }
    }
  }, 60_000);
  idleTimer.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, '127.0.0.1', () => {
        httpServer.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error: unknown) {
    clearInterval(idleTimer);
    unsubscribe();
    throw error;
  }

  return {
    /**
     * Stops accepting requests, closes allocated MCP sessions, and closes HTTP
     * connections. Individual session-close failures are currently ignored.
     */
    stop: async (): Promise<void> => {
      if (stopping) return;
      stopping = true;
      unsubscribe();
      clearInterval(idleTimer);

      const closed = new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });

      await Promise.allSettled(
        [...allocated].map((session) => session.server.close()),
      );
      httpServer.closeAllConnections();
      await closed;
    },
  };
};
