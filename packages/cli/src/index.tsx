#!/usr/bin/env node
import { join } from 'node:path';
import { Command } from 'commander';
import { render } from 'ink';

import type { InitialAppOptions } from '@mak-98/dirvi-app';
import { createActiveTools } from '@mak-98/dirvi-app';

import { createInitialization } from './infrastructure/create-initialization.js';
import { getXdgConfigHome } from './infrastructure/get-xdg-paths.js';
import { createClipboard } from './infrastructure/create-clipboard.js';
import { InkAppScreen } from './ui/InkAppScreen.js';
import { InkLoadingScreen } from './ui/InkLoadingScreen.js';
import { InkShell } from './ui/InkShell.js';
import { createMcpHttpServer } from './infrastructure/create-mcp-http-server.js';

const program = new Command();

// =============================================================================
// Terminal Screen
// =============================================================================
const uiOutput = process.stderr;
const enterAltScreenEscSeq = '\u001b[?1049h\u001b[2J\u001b[H\u001b[?25l';
const leaveAltScreenEscSeq = '\u001b[?25h\u001b[?1049l';

// Idempotent terminal restoration
// Can't assume leaving alt screen is idempotent in all terminals.
// Restore the terminal away from alternate screen during normal cleanup and as
// a last-resort fallback when Node is exiting.
let enteredAltScreen = false;
const restoreTerminal = () => {
  if (!enteredAltScreen) {
    return;
  }

  uiOutput.write(leaveAltScreenEscSeq);
  enteredAltScreen = false;
};
process.on('exit', restoreTerminal);

// =============================================================================
// Resolving Paths
// =============================================================================
/**
 * The base directory for user-maintained treevim configuration.
 *
 * Prefer the XDG override when supplied, otherwise keep configuration in the
 * conventional dot-config location:
 *
 *   ~/.config/treevim/init.mjs
 *
 * This is intentionally separate from application data such as saved views.
 */
const treevimConfigDirectory = join(getXdgConfigHome(), 'treevim');
/** Executable ESM startup script evaluated during treevim initialization. */
const initPath = join(treevimConfigDirectory, 'init.mjs');

// =============================================================================
// Commander
// =============================================================================
program
  .name('treevim')
  .description('View and edit tree structures.')
  .version('0.1.0-beta.11')
  .helpOption('--help')
  .option('-a, --app <id>', 'Name of app to open at startup.')
  .option('-i, --input <value>', 'Input for the app at startup.')
  .option('--mcp-port <port>', 'Enable MCP on a loopback TCP port.')
  .action(async () => {
    const options = program.opts<
      InitialAppOptions & { mcpPort?: string }
    >();
    const initialAppOptions: InitialAppOptions = {
      ...(options.app === undefined ? {} : { app: options.app }),
      ...(options.input === undefined ? {} : { input: options.input }),
    };
    const initResult = await createInitialization(initPath);

    const useAlternateScreen = uiOutput.isTTY;
    const stdoutIsInteractive = process.stdout.isTTY;
    if (useAlternateScreen) {
      uiOutput.write(enterAltScreenEscSeq);
      enteredAltScreen = true;
    }
    const stdoutWrite = process.stdout.write.bind(process.stdout);
    const clipboard = createClipboard();
    
    let mcpHttpServer:
      | Awaited<ReturnType<typeof createMcpHttpServer>>
      | undefined;
    
    const activeToolsListenerErrors: unknown[] = [];
    const activeTools = createActiveTools((error) => {
      activeToolsListenerErrors.push(error);
    });

    try {
      if (options.mcpPort !== undefined) {
        if (!/^\d+$/.test(options.mcpPort)) {
          throw new Error('MCP port must be an integer from 1 to 65535.');
        }

        mcpHttpServer = await createMcpHttpServer(activeTools, {
          port: Number(options.mcpPort),
          token: process.env.TREEVIM_MCP_TOKEN ?? '',
          onError: (error) => activeToolsListenerErrors.push(error),
        });
      }
      
      const app = render(
        <InkShell
          loadingScreenRenderer={InkLoadingScreen}
          appScreenRenderer={InkAppScreen}
          initialAppOptions={initialAppOptions}
          initResult={initResult}
          activeTools={activeTools}
          {...(stdoutIsInteractive ? {} : { stdout: stdoutWrite })}
          {...(clipboard === undefined ? {} : { clipboard })}
        />,
        {
          stdout: uiOutput,
          incrementalRendering: true,
        },
      );

      // Errors thrown while leaving this await still execute the finally block.
      await app.waitUntilExit();
    } finally {
      try {
        await mcpHttpServer?.stop();
      } finally {
        restoreTerminal();
        for (const error of activeToolsListenerErrors) {
          const message = error instanceof Error ? error.message : String(error);
          process.stderr.write(`treevim active-tools error: ${message}\n`);
      }
      }
    }
  });

// =============================================================================
// Program Start
// =============================================================================
try {
  await program.parseAsync(process.argv);
} catch (error: unknown) {
  const message =
    error instanceof Error
      ? process.env.TREEVIM_DEBUG === '1'
        ? (error.stack ?? error.message)
        : error.message
      : String(error);

  process.stderr.write(`treevim error: ${message}\n`);
  process.exitCode = 1;
}
