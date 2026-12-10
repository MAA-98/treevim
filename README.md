<p align="center">
  <img src="assets/treevim-cropped.jpg" alt="treevim" width="1000">
</p>

A TUI for navigating and live editing of
[tree data structures](<https://en.wikipedia.org/wiki/Tree_(abstract_data_type)>).
Build extensions in TypeScript/JS to work with different kinds of trees.

Treevim supports ordered and unordered trees and provides a TypeScript API for
building apps and tools. Built-in actions are tools too: invoke them from the
command line, bind them to normal-mode keys, or call them through MCP.

> Current Status:
> In beta, breaking API changes can happen.

## Goals

- Modal editing for any abstract trees, ordered and unordered.
- Extensible: `init.mjs` **config file runs on startup, allowing you to use any JS/TS package for
  commands/apps/themes/control, etc.** Basic security: initialization is fixed after startup.
- MCP server for exposing tools to control treevim.
- Good clean code. Good documentation for users and plugin authors.
- Two examples of `treevim` apps: file system editor and XML editor.

## Installation

Install `treevim` globally with npm:

```sh
npm install -g @mak-98/treevim@latest
```

Requirements:

- Node.js 24.0.0 or later
- npm

## Usage

Start treevim with:

```sh
treevim
```

If no `init.mjs` is found, treevim starts the file system app.

Use `:quit` to quit. See [Controls](#controls) for more commands.

To customize treevim and use other apps, add an `init.mjs` at:

- `~/.config/treevim/init.mjs` by default, or
- `$XDG_CONFIG_HOME/treevim/init.mjs` if `XDG_CONFIG_HOME` is set.

`XDG_CONFIG_HOME` must be an absolute path. See `examples/` for writing configurations in TS.

For command-line options:

```sh
treevim --help
```

## Controls

`treevim` has two modes:

- **Normal mode** is used for navigating and interacting with the directory tree.
- **Command-line mode** is used to enter commands beginning with `:`.

The current mode and pending input are shown in the status bar at the bottom of the terminal.

### Normal mode

Normal mode is the default mode when treevim starts. Arrow keys navigate the
tree, `:` enters command-line mode, and `Esc` clears pending input.

Normal-mode key sequences can be configured in `init.mjs` to invoke tools.
For now, a binding names one tool and invokes it with empty input. The tool
must accept empty input, for example by providing defaults. Fold bindings
therefore operate on the `default` fold tree.

Numeric operands and command composition are not currently supported in
normal mode.

### Command-line mode

Press `:` in normal mode to enter command-line mode. The status bar displays
the command line.

| Key         | Action                                |
| ----------- | ------------------------------------- |
| Characters  | Append characters to the command line |
| `Backspace` | Remove the last character             |
| `Enter`     | Execute the command                   |
| `Esc`       | Cancel and return to normal mode      |

Tools are invoked by name using `jo`-style arguments:

```text
:fold.list
:fold.enable name=work
:fold.enable name="work in progress"
:search options={"recursive":true,"limit":20}
:select ids=["a","b"]
```

The last two examples illustrate structured arguments; the available tools
depend on the active app and its configuration. Each tool validates its input
against its schema.

Built-in tools cover:

- Quitting, listing apps, and switching apps.
- Listing, creating, deleting, enabling, disabling, and toggling fold trees.
- Adding entries to and removing entries from fold trees.
- Navigating to the next or previous entry, the first or last sibling, and
  the next or previous root section.

Tools can also be invoked from `!`-prefixed JavaScript in command-line mode.
For now, normal-mode and command-line tool invocations show their output, and
concurrent tool or code executions are blocked.

## Loading/Unloading Parents

Loading and unloading affect the materialized tree in the TUI:

- Loading a parent creates its child entries in the buffer.
- Unloading a parent removes its descendants from the buffer.
- Loading a parent does not automatically load its child descendants.

> WARNING: Folding is a separate mechanism. It controls the visibility of entries while
> they are loaded. Unloading does not automatically fold or unfold the descendants.

## Folding

Folding is separate from (un)loading directories. A active app has a collection of
named **fold trees**. A fold tree contains entries that it should hide if active,
and each fold tree can be independently made active or inactive.

An entry is hidden when it belongs to at least one active fold tree. Disabling
one fold tree reveals its entries only when no other enabled fold tree also
contains them.

For unordered trees, folded children are represented on their parent branch,
conserving vertical space. A branch with folded children shows a folded-entry
count, for example:

```text
directory/ … 1
  file0
  file1
```

For ordered trees, folded children are displayed inline in a contiguous block,
closer to how Vim/Neovim displays folded lines.

```text
directory/
  file0
  … 2
  file3
```

### Default fold tree

A fresh view contains an empty fold tree:

- Its name is `default`.
- Its index is `0`.
- Normal-mode fold bindings invoke tools with empty input and target it by
  default.
- Command-line fold commands without a name target it.

Indexes identify fold trees within the current view. If a fold tree is deleted,
its index may later be reused. Names are the durable, user-facing way to refer
to fold trees from command-line commands.

### Managing fold membership

The fold-add and fold-remove tools change which entries belong to a fold tree;
they do not enable or disable it.

The fold-enable, fold-disable, and fold-toggle tools change whether a fold tree
contributes to entry visibility; they do not alter its membership. Tools can
be invoked by name from the command line or bound to normal-mode keys.

### Relationship to directory opening

Folding a parent with loaded children does not unload it. Its descendants
retain their own load and fold state.

Fold state is independent of the materialized directory buffer:

- Unloading a node does not remove fold-tree membership.
- Reloading a parent reloads its children and reapplies active fold trees.

## FAQ

- What is the use case?

I use the directory app for navigating project files, with tree folds now becoming
the indispensable way for me to quickly view files relevant to a specific part
of a project. I use the XML editor for editing LLM context.

- How is it different from Neovim's `neo-tree` plugin?

`neo-tree` only really supports unordered tree semantics (like directories)
but not ordered trees, whereas `treevim` supports both with slightly different UI
but common controls. This allows using `treevim` for things like XML, ASTs, s-expressions,
etc. In addition, `treevim` has new concepts like fold trees which add to developer
ergonomics.

- Why make it a separate app instead of a Vim/Neovim plugin?

1. `neo-tree` already exists, if you only want a directory editor and it works for you,
   then keep it.
2. I like to keep my tools independent of each other, keeping Neovim as a focused
   text editor.
3. Making the init script and APIs in TypeScript has increased the ease with which
   I make and use extensions.

By making it standalone, I do believe it's a better tool in the end than a plugin.

- Why write it using TypeScript/React/Ink?

It was the easiest way for me to get started, given I'm not familiar with Lua. It has
the consequence of making plugins and scripting very approachable. I plan to make future
incremental rewrites in Rust.

- What is your AI use policy?

LLMs are used to assist writing function implementations given a natural language
specification. It is never used to design the overall architecture, although suggestions
from LLMs may be taken into account. Unit tests may be written by LLMs without exposure
to implementations, property tests are usually handmade with LLM assistance. Contributions
are expected to use a similar workflow.

## License

treevim is licensed under the GNU General Public License, version 3 or, at your
option, any later version (`GPL-3.0-or-later`). See [LICENSE](LICENSE).

Third-party dependencies retain their respective licenses.
