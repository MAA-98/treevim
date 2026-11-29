import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createConnection, type Socket } from 'node:net';
import { join } from 'node:path';

import * as pty from 'node-pty';
import { expect, test, vi } from 'vitest';

test('invokes fold.list using the advertised revision', async () => {
  const cliEntry = join(process.cwd(), 'packages/dirvi-cli/dist/index.js');
  // Keep the Unix socket path short and isolate the user's configuration.
  const testDir = await mkdtemp('/tmp/treevim-e2e-');
  const socketName = join(testDir, 'sock');
  const workDir = join(testDir, 'work');
  await mkdir(workDir);
  let client: Socket | undefined;

  const terminal = pty.spawn(
    process.execPath,
    [cliEntry, '--socket', socketName],
    {
      cwd: workDir,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: testDir,
        TERM: 'xterm-256color',
      },
      cols: 80,
      rows: 24,
    },
  );

  let output = '';
  terminal.onData((data) => {
    output = (output + data).slice(-20_000);
  });

  let exited = false;
  const exit = new Promise<void>((resolve) => {
    terminal.onExit(() => {
      exited = true;
      resolve();
    });
  });

  try {
    // Retry connection while Treevim starts its socket server.
    await vi.waitFor(
      async () => {
        if (exited) {
          throw new Error(`Treevim exited during startup:\n${output}`);
        }

        const candidate = createConnection(socketName);

        try {
          await once(candidate, 'connect');
          client = candidate;
        } catch (error) {
          candidate.destroy();
          throw error;
        }
      },
      { timeout: 10_000, interval: 25 },
    );

    if (client === undefined) {
      throw new Error('Socket connection was not established.');
    }

    const messages: unknown[] = [];
    let buffer = '';

    client.setEncoding('utf8');
    client.on('data', (chunk: string) => {
      buffer += chunk;

      for (;;) {
        const newline = buffer.indexOf('\n');
        if (newline === -1) {
          return;
        }

        const frame = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        messages.push(JSON.parse(frame));
      }
    });
    
    const revision = await vi.waitFor(
      () => {
        const event = messages.find(
          (message) =>
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'event' &&
            'data' in message &&
            typeof message.data === 'object' &&
            message.data !== null &&
            'type' in message.data &&
            message.data.type === 'tools.available',
        );

        expect(event).toMatchObject({
          type: 'event',
          data: {
            type: 'tools.available',
            revision: expect.any(String),
            tools: expect.arrayContaining([
              expect.objectContaining({
                name: 'fold.list',
                label: 'List fold trees',
                description: expect.any(String),
                inputSchema: expect.objectContaining({ type: 'object' }),
              }),
            ]),
          },
        });

        // The assertion above checked the shape at runtime.
        return (event as { data: { revision: string } }).data.revision;
      },
      { timeout: 10_000 },
    );

    client.write(
      `${JSON.stringify({
        type: 'message',
        id: 'fold-call',
        data: {
          type: 'tool.invoke',
          revision,
          name: 'fold.list',
          input: {},
        },
      })}\n`,
    );

    await vi.waitFor(
      () => {
        expect(messages).toContainEqual({
          type: 'reply',
          id: 'fold-call',
          data: {
            type: 'tool.result',
            ok: true,
            value: expect.any(Array),
          },
        });
      },
      { timeout: 10_000 },
    );
  } catch (error) {
    throw new Error(`Treevim E2E failed.\nTerminal output:\n${output}`, {
      cause: error,
    });
  } finally {
    client?.destroy();

    if (!exited) {
      terminal.kill();
    }

    await exit;
    await rm(testDir, { recursive: true, force: true });
  }
}, 35_000);

test('rejects a tool invocation with a stale revision', async () => {
  const cliEntry = join(process.cwd(), 'packages/dirvi-cli/dist/index.js');
  // Keep the Unix socket path short and isolate the user's configuration.
  const testDir = await mkdtemp('/tmp/treevim-e2e-');
  const socketName = join(testDir, 'sock');
  const workDir = join(testDir, 'work');
  await mkdir(workDir);
  let client: Socket | undefined;

  const terminal = pty.spawn(
    process.execPath,
    [cliEntry, '--socket', socketName],
    {
      cwd: workDir,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: testDir,
        TERM: 'xterm-256color',
      },
      cols: 80,
      rows: 24,
    },
  );

  let output = '';
  terminal.onData((data) => {
    output = (output + data).slice(-20_000);
  });

  let exited = false;
  const exit = new Promise<void>((resolve) => {
    terminal.onExit(() => {
      exited = true;
      resolve();
    });
  });

  try {
    // Retry connection while Treevim starts its socket server.
    await vi.waitFor(
      async () => {
        if (exited) {
          throw new Error(`Treevim exited during startup:\n${output}`);
        }

        const candidate = createConnection(socketName);

        try {
          await once(candidate, 'connect');
          client = candidate;
        } catch (error) {
          candidate.destroy();
          throw error;
        }
      },
      { timeout: 10_000, interval: 25 },
    );

    if (client === undefined) {
      throw new Error('Socket connection was not established.');
    }

    const messages: unknown[] = [];
    let buffer = '';

    client.setEncoding('utf8');
    client.on('data', (chunk: string) => {
      buffer += chunk;

      for (;;) {
        const newline = buffer.indexOf('\n');
        if (newline === -1) {
          return;
        }

        const frame = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        messages.push(JSON.parse(frame));
      }
    });

    client.write(
      `${JSON.stringify({
        type: 'message',
        id: 'stale-call',
        data: {
          type: 'tool.invoke',
          revision: 'not-the-active-revision',
          name: 'fold.list',
          input: {},
        },
      })}\n`,
    );

    await vi.waitFor(
      () => {
        expect(messages).toContainEqual({
          type: 'reply',
          id: 'stale-call',
          data: {
            type: 'tool.result',
            ok: false,
            error: 'The tool registry has changed.',
          },
        });
      },
      { timeout: 10_000 },
    );
  } catch (error) {
    throw new Error(`Treevim E2E failed.\nTerminal output:\n${output}`, {
      cause: error,
    });
  } finally {
    client?.destroy();

    if (!exited) {
      terminal.kill();
    }

    await exit;
    await rm(testDir, { recursive: true, force: true });
  }
}, 30_000);
