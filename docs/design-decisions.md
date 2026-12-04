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

## Remappable navigation

### Context and requirements

Navigation should be fast and work consistently across different tree
structures. Vim-inspired defaults provide a familiar starting point, but
tree navigation does not have to follow a single text-editing metaphor.

Users should be able to choose mappings that suit their workflow.

### Options considered

- **Fixed mappings:** Simple to document, but force all users to adopt the
  same interpretation of Vim motions for trees.
- **Remappable motions:** Define behaviors independently of their default
  keys and let users configure mappings at startup.

### Decision

Define navigation motions by their behavior. Provide reasonably familiar
default mappings and plan to let users remap them through the configuration
facade in `init.mjs`.

Navigation should include:

- Moving to the previous or next visible navigable entry.
- Moving to the parent.
- Moving to the first or last navigable sibling.
- Moving to the previous or next navigable sibling, skipping descendants.
- Moving to the root-level entry containing the cursor.
- Moving to the start of the current root section, the previous root section,
  or the next root section.
- Moving backward or forward to an entry at the same depth, after crossing
  at least one entry at a different depth, as in vim-indentwise.

These include both existing and planned behaviors. Navigation operates on
visible, loaded entries; it does not load or unfold entries to find a
destination. Where no destination exists, the cursor stays in place.

In ordered trees, navigable inline fold markers participate as entries at
their displayed depth. At the root level, they also act as section
boundaries.

Current defaults include arrow keys for directional navigation, `0` and `$`
for the first and last sibling, and `{` and `}` for root-section navigation.
Defaults for new motions and the meaning of `h`, `j`, `k`, and `l` can be
decided separately.

### Consequences

- Motion behavior can be designed and documented independently of key choice.
- Defaults need only be close enough to feel familiar, not exact copies of
  Vim's text motions.
- Users will be able to adapt the controls without changing the motions once
  remapping is implemented.
- Navigation accounts for inline fold markers in ordered trees.

## Commands and key mappings

### Context and requirements

Users and extensions should be able to add commands that control treevim,
invoke them from the command line, and bind them to normal-mode keys. Users
should also be able to change the default mappings for built-in behaviors.

Configuration is resolved at startup through `init.mjs`; command execution
happens later, while treevim is running.

### Options considered

- **Separate APIs for built-in mappings and custom commands:** Allows each
  feature to evolve independently, but makes it harder to bind custom
  behavior in the same way as built-in behavior.
- **Commands with configurable bindings:** Expose built-in and custom
  behaviors as commands, then associate normal-mode key sequences with them.

### Decision

Built-in and custom commands are available to the key-mapping system.
Custom commands are registered through the configuration facade in `init.mjs`.
Their handlers receive a runtime API for controlling treevim when invoked,
rather than retaining the startup configuration facade.

Normal-mode mappings associate a key sequence with a command. The same
command may have multiple mappings. Adding a mapping does not automatically
remove other mappings for that command; users can explicitly remove them.

For example, the following illustrates the intended shape, not finalized API
names or currently implemented functionality:

```js
import { revealCurrent } from './commands.mjs';

// Register a custom command.
treevim.commands.register('reveal-current', revealCurrent);

// Bind commands in normal mode.
treevim.keymap.set('normal', 'j', 'navigation.next');
treevim.keymap.set('normal', 'gr', 'reveal-current');

// Remove an existing binding without removing its command.
treevim.keymap.remove('normal', 'Down');
```

Custom commands can also be registered for command-line invocation. Until a
shared structured input format is decided, command-line input can be passed
to a command for it to interpret.

For an exact command-name or key-sequence conflict, a custom registration
overrides a built-in one, and a later custom registration overrides an
earlier one. Mapping a key to a command invokes that command directly; it
does not recursively expand another key mapping.

Multi-key mappings must coexist with existing commands such as `zf` and
indexed fold commands such as `2zf`. Prefix ambiguity, numeric input,
special-key notation, and command arguments for mappings need explicit
rules before the API is finalized.

### Consequences

- Navigation, fold operations, and custom behavior can share a mapping
  mechanism without coupling their behavior to particular keys.
- Users can add, replace, and remove normal-mode bindings at startup.
- Command handlers need a public runtime API distinct from the startup
  configuration facade.
- The command-line input format and possible agent/tool integration remain
  separate decisions.