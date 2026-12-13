# Connecting Pi to Treevim with MCP

Treevim can expose the active app's tools through an opt-in MCP server.
Pi connects independently over Streamable HTTP; neither application starts
the other.

This setup was tested with Pi 1.7.0 and a local Treevim development build.

## Requirements

- Treevim built from this repository
- Pi with built-in MCP support
- Node.js, pnpm, and OpenSSL
- A free local TCP port; this guide uses `8765`

The server listens on `127.0.0.1` and requires a bearer token. The token is
separate from Treevim's `init.mjs` configuration.

## One-time setup

### Build Treevim

```zsh
cd ~/dev/treevim
pnpm build
```

Rebuild after making changes to Treevim.

### Create a token

Store the token outside `~/.config/treevim`. These commands leave an existing
token unchanged:

```zsh
mkdir -p ~/.local/state/treevim-mcp
chmod 700 ~/.local/state/treevim-mcp

if [[ -e ~/.local/state/treevim-mcp/token ]]; then
  print -u2 "Token already exists; leaving it unchanged."
else
  (umask 077; openssl rand -hex 32 > ~/.local/state/treevim-mcp/token)
fi

chmod 600 ~/.local/state/treevim-mcp/token
```

Keep this file private. Anyone with the token who can reach the endpoint can
invoke the tools exposed by the active Treevim app.

### Configure Pi

This adds a **global** Pi MCP server named `treevim`. `pi mcp add` replaces
an existing server with the same name, so check your Pi configuration first if
you already use that name.

```zsh
pi mcp add treevim \
  --url http://127.0.0.1:8765/mcp \
  --bearer-token-env-var TREEVIM_MCP_TOKEN \
  --exposure direct
```

Pi stores the environment-variable reference, not the token value. The
`direct` exposure makes the app's tools directly available to Pi's model.

## Start the connection

Run Treevim and Pi in separate terminals.

### Terminal 1: Treevim

```zsh
cd ~/dev/treevim
export TREEVIM_MCP_TOKEN="$(<~/.local/state/treevim-mcp/token)"

node packages/treevim-cli/dist/index.js --mcp-port 8765
```

Leave Treevim running. Without `--mcp-port`, it does not start the MCP server.

### Terminal 2: Pi

```zsh
export TREEVIM_MCP_TOKEN="$(<~/.local/state/treevim-mcp/token)"

pi mcp list
pi
```

`pi mcp list` checks all enabled servers, so an unrelated server may also
report an error.

In Pi, open `/mcp` to inspect the Treevim server and its tools. For a first
test, ask Pi:

> Use the Treevim fold-list tool and show me the current folds.

The tools come from the active Treevim app. When you switch apps, Treevim
publishes a new tool list. Advertised tool names include a generation and
therefore change on an app switch or reload.

## Stopping

Quit Pi with `/quit` or Ctrl-D on an empty prompt. Quit Treevim with `:q`.
The MCP server stops with Treevim.

The token file and Pi configuration remain in place for next time. To remove
the Pi configuration and token permanently:

```zsh
pi mcp remove treevim
rm -f ~/.local/state/treevim-mcp/token
rmdir ~/.local/state/treevim-mcp
```

To clear the token from a shell that exported it:

```zsh
unset TREEVIM_MCP_TOKEN
```

## Troubleshooting

- **Treevim reports an invalid token:** Ensure the token file contains 64
  lowercase hexadecimal characters and export it in the Treevim terminal.
- **Pi reports unauthorized:** Export the same token in the Pi terminal before
  starting Pi or running `pi mcp list`.
- **Connection refused:** Start Treevim with `--mcp-port 8765` and check for
  startup errors. Ensure both configurations use the same port.
- **Port already in use:** Choose another port for both Treevim and the Pi
  server URL. On macOS, inspect the port with:

  ```zsh
  lsof -nP -iTCP:8765 -sTCP:LISTEN
  ```

- **Tools don't appear after a switch:** Check `/mcp` and reconnect the server
  if needed. Tool-list notifications may be missed during a disconnected
  stream.
- **An old tool name fails:** This is expected after an app switch or reload;
  use the newly advertised tool.

## Security and limitations

The endpoint is intended for local use, not exposure to the network. Loopback
binding alone is not authentication; keep the bearer token private and do not
paste it into Pi prompts or commit it to a repository.

Only expose tools you are comfortable allowing Pi to invoke. App tools can
perform actions beyond reading Treevim state.

Cancellation cannot undo a tool that has already started. The current
execution guard is scoped to an individual app instance, so it does not
guarantee that executions cannot overlap across app switches.
