Pi can currently load the `/plugins/treevim-pi/src/treevim.ts` 
which gives it a flag for loading a socket by filepath, and registers 
the tool `treevim_fold_list`, which provides Pi the list of folds live 
in the current Treevim app. 

We need to develop on this idea by having Treevim host an MCP server 
for Pi to connect to.

## Goal

Run Treevim and Pi independently:

```text
Pi TUI                                      Treevim TUI
  │                                            │
  │  MCP over Streamable HTTP                  │
  └───────────────────────────────────────────►│
                                               ▼
                                      active app's tools
                                      + guarded invoker
```

Treevim hosts the MCP server in its own process. Pi connects as an MCP client; neither process starts the other.

## 1. Choose a compatible MCP baseline

For the first implementation, I’d target **MCP 2025-11-25 with Streamable HTTP**, using a compatible version of the official TypeScript SDK. Current Pi MCP client documentation lists support for that protocol version and older ones; we still need to check your installed Pi version. ([github.com](https://github.com/earendil-works/pi/blob/main/packages/mcp/README.md?utm_source=openai))

For this version, use the SDK’s **stateful HTTP session** support so connected clients can receive tool-list change notifications. Let the SDK handle MCP framing, initialization, sessions, and HTTP transport rather than recreating them. ([ts.sdk.modelcontextprotocol.io](https://ts.sdk.modelcontextprotocol.io/server?utm_source=openai))

## 2. Keep the architectural boundary

The MCP server should not depend on React, and `App` should not depend on MCP.

```text
CLI infrastructure
  └─ MCP server
       └─ active-app tool capability
            ▲
            │ publishes registration
           App
```

The **active-app capability** is an in-process object created by the CLI and passed down to `App`, like your transport was. Its responsibilities are limited to:

- Publish an active app’s **merged tool registry and guarded invoker together**.
- Let the MCP server read the current registration and observe changes.
- Remove only the registration owned by a particular cleanup.
- Report that no app is ready when nothing is registered.

This resembles the earlier bridge, but now its purpose is clearer: it joins a long-lived server to a changing React-owned app. It does not implement a wire protocol.

I’d define the capability’s types in `dirvi-app`’s domain and its implementation in application; keep the MCP SDK and HTTP server in CLI infrastructure.

## 3. Expose tools through MCP

For each tool in the active merged registry, publish:

- Its name, label, and description.
- Its **input** JSON Schema.
- A handler that delegates to the registered `toolInvoker`.

Custom overrides must appear exactly as they do in Treevim’s active registry. On an app change, update the MCP tool list and notify connected clients. MCP’s TypeScript SDK supports tool-list change notifications; Pi’s current documentation says it updates its available tools when it receives one. ([github.com](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/servers/notifications.md?utm_source=openai))

Keep Treevim’s Zod validation authoritative. In particular, check how the chosen SDK validates inputs so that transforms and defaults are not inadvertently applied twice.

Initially return JSON results as MCP text content and report failures using MCP’s tool-error result. We can introduce structured outputs if `ToolDefinition` later gains an output contract.

## 4. Preserve safety across app switches

This needs an explicit decision before enabling arbitrary mutating tools:

- An MCP call identifies a tool by **name and arguments**; it doesn’t automatically include your registry revision.
- A client might call a tool it saw in app A after Treevim has switched to app B, where a different tool has the same name.

My preferred policy is **revision-qualified MCP tool names**. Each active registration gets a fresh generation; the adapter advertises names associated with that generation and rejects names from old generations. We’d retain the original Treevim name separately for invocation.

There’s a trade-off: names change when an app reloads, so they’re less tidy in Pi. We should test Pi’s name mapping and MCP’s name constraints before settling the exact encoding.

For calls already running during a switch, cancellation can be requested but side effects cannot be undone. Also, your present `toolExecution` ref is owned by each `App`: if we require **one execution across app switches**, the gate must outlive individual `App` instances and be shared by MCP, Ex, and code mode.

## 5. CLI lifecycle and security

Start the server only when explicitly requested, for example with a future `--mcp-port <port>` option:

- Bind to `127.0.0.1`, not all interfaces.
- Keep the server alive across app switches; stop it when Treevim exits.
- Validate HTTP Host and Origin as appropriate.
- Require an access credential before exposing powerful tools. Loopback alone is not authentication.
- Limit request sizes and active sessions; report startup failures without corrupting the Ink screen.

The precise credential setup needs a decision that works well with Pi’s configuration and doesn’t expose secrets unnecessarily. Pi’s current MCP configuration supports HTTP authorization headers. ([github.com](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md?utm_source=openai))

## 6. Implementation and test sequence

1. **Active-app capability:** test registration, replacement, cleanup ownership, and no-ready-app behavior without MCP.
2. **MCP server:** opt-in HTTP endpoint with a controlled test registry. Test connection, discovery, invocation, errors, and shutdown.
3. **Connect `App`:** publish its actual merged registry and guarded invoker. Test `fold.list` end to end with an MCP client.
4. **App switching:** test list-change notification, reload of the same app, stale-name rejection, and an in-flight call during a switch.
5. **Pi:** configure the endpoint, inspect it with `/mcp`, and test both `fold.list` and a custom tool with an argument.
6. **Retire the prototype:** remove the custom socket transport and Pi plugin only after the MCP path passes those tests.

One correction to my earlier phrasing: **we don’t know what your installed Pi supports yet**. The current Pi repository documents built-in MCP support, but that is not evidence about your local version. Before choosing SDK versions and Pi configuration, please run:

```zsh
pi --version
```