# Design Choices: Vim-like Folding in Trees

This is a record of design decisions and their justifications. Previous design
choices influence the next, so this is to be interpreted chronologically.

## Fold commands

**Requirement:**

1. Being able to see which entries are folded without unfolding.
2. Unfold a select few children, rather than in the current design (0.8.x) of `zo` over a branch with folds unfolding
   all its children.

**Implications:**

Like in the design of Vim's folds, there should be a way to toggle a "fold" between active and inactive states. This
allows "peeking" the hidden entries without having to delete all children at a branch from the fold tree.

Since there's nothing special about the active fold tree, it makes sense to be able to have multiple fold trees
active/inactive and refer to them by name.

An entry is hidden when at least one active fold tree contains it. Removing it from one fold tree does not expose it
while another active fold tree contains it.

**_Decision:_**

Have a dictionary of fold trees, instead of just one. Toggle whether a fold tree is active using:

```
:fold enable [foldTreeName]   # tree contributes to hiding entries
:fold disable [foldTreeName]  # tree no longer contributes to hiding entries

:fold close [foldTreeName]    # alias for :fold enable
:fold open [foldTreeName]     # alias for :fold disable

:fold toggle [foldTreeName]
```

in command mode. When `foldTreeName` is omitted, it refers to
the fold tree named `default`.

In normal mode `[index]zc` enables the fold tree (hides its entries from UI), `[index]zo` disables the fold tree:
reveals its entries if no other active tree hides them, and `[index]za` toggles.

Similarly `[index]zf` adds the current entry to the fold tree at `[index]` and `[index]zd` removes the current entry
from the fold tree at `[index]`.

Enabling or disabling a fold tree changes whether its whole definition contributes to visibility. Adding or removing an
entry changes the definition of one fold tree. These are separate operations.

Controls for managing fold trees should also be added:

```
:fold list
:fold create foldTreeName
:fold delete foldTreeName
```

A fresh view will start with an empty fold tree named `default` and index `0`. Fold commands with no index or name
default to that one.

A fresh view starts with an empty, non-deletable fold tree at index `0`, named
`default`. Its name may be changed. Fold commands without an index or name
target the fold tree at index `0`.

Indexes identify fold trees within the current view. When a fold tree is
deleted, its index may be reused by a newly created fold tree. Names are the
durable user-facing references to fold trees.

TODO Later: Add command `:fold rename oldName newName` and `:fold copy oldName newName`
