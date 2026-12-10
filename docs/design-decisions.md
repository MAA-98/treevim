# Design Decision Log

This log records treevim's design decisions and their rationale. Later entries
may refine or supersede earlier ones.

## Extensible configuration

### Context and requirements

Treevim should be scriptable like Neovim, allowing users to customize its
behavior and use JavaScript or TypeScript packages. Its configuration should
also be approachable to Neovim users.

### Options considered

- **Static configuration:** Easy to load, but insufficient for arbitrary
  programmatic customization.
- **Initialization script:** Supports programmatic configuration and
  extensions, at the cost of executing user-provided code.

### Decision

Treevim evaluates an ECMAScript module named `init.mjs` during startup, before
entering the terminal UI.

While the module is being evaluated, treevim exposes a narrow configuration
facade as `globalThis.treevim`, also accessible as `treevim`. For example:

```js
treevim.app.initial('fs');
```

The startup lifecycle is:

1. Treevim exposes the configuration facade.
2. Treevim evaluates `init.mjs`, which uses the facade to configure treevim.
3. Treevim removes the global facade and consumes the resolved configuration.
4. Treevim enters the terminal UI.

### Consequences

- Configuration can use ordinary JavaScript modules and packages.
- Configuration is resolved at startup rather than edited through the facade
  during a session.
- The initialization script is executable code, not a sandboxed configuration
  format; users should trust the script and packages it loads.
- Treevim exposes public types for type-checking configuration. The repository
  includes an example of writing a configuration in TypeScript.

## Custom apps

### Context and requirements

Treevim should support different tree structures, such as filesystems, XML,
ASTs, and s-expressions. These structures may have different node values,
loading behavior, presentation, and ordering semantics.

An app author should not need to implement treevim's cursor, navigation,
folding, or terminal UI. Treevim should also be able to run apps without
knowing their concrete identifier and value types.

### Options considered

- **App-owned runtime:** Each app implements its own tree interaction
  behavior. This offers flexibility but duplicates behavior and makes
  controls less consistent.
- **App definition with a shared runtime:** Each app supplies its
  structure-specific behavior; treevim constructs and manages the runtime.

### Decision

An app supplies a definition containing at least:

- A function returning the dependencies for creating the initial root.
- A function returning the dependencies for a branch's direct children.
- Whether sibling order is semantically meaningful.
- A synchronous, side-effect-free function describing a node's presentation.
- A subscription through which the app can request resynchronization.

Treevim constructs the tree and application runtime APIs from this definition.
The app describes node content; treevim owns the surrounding presentation,
including indentation, cursor, selection, and fold styling.

When an app requests resynchronization, treevim performs it through the
shared runtime.

### Consequences

- Apps can use their own identifier and value types, consistently within
  each app, without requiring the host to know those concrete types.
- Tree interaction behavior remains shared across apps.
- Apps declare ordering semantics rather than implementing the corresponding
  navigation and fold presentation themselves.

## Modal editing

### Context and requirements

Treevim's controls should feel familiar to Vim and Neovim users while working
across different tree structures, such as directories, ASTs, and Git trees.

### Decision

Treevim has:

- **Normal mode** for shortcuts that navigate and interact with the tree.
- **Command-line mode** for entering Ex-style commands.

A status bar at the bottom displays the current mode and pending input,
including the command line when applicable.

Treevim does not currently have an insert mode. Unlike a text buffer, a
generic tree does not have an obvious, shared meaning for text insertion.

### Consequences

- Users familiar with Vim have a recognizable starting point.
- Tree-specific editing operations need controls suited to trees rather than
  assuming that text insertion is the primary interaction.

## App order semantics

### Context and requirements

Treevim should preserve structural information that is meaningful to an app,
including whether sibling order matters. It should share behavior where
possible without treating different structures as if they had identical
semantics.

For example, XML sibling order is part of the document. A filesystem app,
on the other hand, may treat siblings as unordered: sorting directory entries
changes their presentation, not the underlying structure.

### Options considered

- **One ordering model for all apps:** Simpler, but either imposes meaningful
  order on unordered structures or loses it in ordered structures.
- **App-declared semantics:** Each app declares whether sibling order matters,
  allowing treevim to adapt its behavior to the structure.

### Decision

An app declares whether sibling order is semantically meaningful.

- In an **unordered** app, sibling order is a presentation choice.
- In an **ordered** app, sibling order comes from the underlying structure
  and must be preserved by the view.

This is structural information supplied by the app, not merely a cosmetic
user preference.

### Consequences

- Treevim can adapt presentation and navigation to the app's ordering
  semantics.
- The app declares semantics rather than choosing or implementing a
  navigation system.
- Ordered and unordered apps can share tree and fold-state APIs even where
  their navigation projections differ.

## Fold presentation

### Context and requirements

Users should be able to hide individual children of a node rather than
having to show or hide all of them together. The UI should indicate that
children are hidden and how many there are.

The appropriate presentation depends on the app's order semantics. For
unordered siblings, their relative positions carry no structural meaning.
For ordered siblings, those positions must be preserved.

### Options considered

- **Parent-row summary:** Show the number of hidden children alongside the
  parent. This conserves vertical space but loses their positions.
- **Inline fold markers:** Show hidden children in separate rows among
  their siblings. This preserves positions and provides navigation targets,
  but uses vertical space.

### Decision

For unordered children, collect hidden children in a summary on the parent
row:

```text
directory/ … 1
  file0
  file1
```

For ordered children, represent each contiguous block of hidden children
with an inline fold marker:

```text
directory/
  file0
  … 2
  file3
```

Treevim selects the corresponding navigation projection based on the app's
declared order semantics.

### Consequences

- Unordered fold summaries conserve vertical space but are not separate
  navigation positions.
- Ordered fold markers preserve the positions of hidden blocks and are
  navigable.
- The navigation projections differ, but the underlying tree and fold-state
  APIs remain shared.

## Tools as the central unit of action

### Context and requirements

Users and extensions need a consistent way to define actions and make them
available through normal-mode keys, the command line, and MCP. Navigation,
folding, and app or shell operations should not need separate implementations
for each entry point.

Actions also need descriptions and input schemas so their inputs can be
validated and their capabilities can be discovered by users and agents.

### Options considered

- **Separate commands and tools:** Define normal commands, command-line
  commands, and MCP tools independently as calls to the app API with 
  possible inputs. This allows each interface to evolve separately, but 
  risks duplicating behavior and input validation.
- **Tools as shared action definitions:** Define actions as MCP-like tools and
  let different entry points invoke them. This shares descriptions, schemas,
  and handlers while keeping input handling distinct from tool execution.

### Decision

Treevim uses MCP-like tools as the central unit for actions that can be
invoked by users and agents. A tool has a name, a description, an input
schema, and a handler. Built-in and custom tools use the runtime API to
interact with treevim.

#### MCP

MCP invokes tools directly rather than simulating input. The set of tools
exposed through MCP may be distinguished from the full tool registry
in the future.

#### Command-mode

The command line can invoke tools with structured arguments using `jo` inspired 
syntax. For example:

```text
:fold.list
:fold.enable name=work
:fold.enable name="work in progress"
:search options={"recursive":true,"limit":20}
:select ids=["a","b"]
```

The command line also supports a `!`-prefixed JavaScript execution mode that
can use tools.

#### Normal-mode

Normal-mode commands are key sequences associated with tool names. For now,
a normal-mode command invokes its tool with an empty input object. A tool
used this way must accept empty input, for example by supplying schema
defaults. Fold commands therefore operate on the default fold for now.

Users configure normal-mode bindings in `init.mjs`. A binding currently names
a tool; defining a tool directly in a command definition is a possible future
extension. Normal-mode command composition and operands such as numeric
counts are not yet supported, but the tool structure allows for interesting
improvements over a "baked-in" Vim style normal mode.

Input handling remains separate from tool invocation. Not every internal
effect or state change is a tool: special keys like `:`, `!` and arrow keys 
use their own input-handling path.

For now, tool invocations initiated through normal mode or the command line
show their output. Concurrent tool or code executions are blocked. These
policies can be revisited independently of the tool definitions.

### Consequences

- Built-in and custom actions can share schemas, validation, and handlers
  across invocation paths.
- Key bindings remain separate from the behavior they invoke, allowing
  navigation and other actions to be remapped.
- Tool handlers depend on runtime capabilities, not the startup configuration
  facade.
- A tool used by a normal-mode binding must currently accept empty input;
  supplying arguments through bindings is a future design decision.
- Tool exposure through MCP, normal-mode operands and composition, and
  execution policies remain open to refinement.