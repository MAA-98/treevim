# Design Choices: Config and Plugins

This is a record of design decisions and their justifications. Previous design
choices influence the next, so this is to be interpreted chronologically.

## Feedback

**Requirement:**

1. Displaying feedback or error messages from commands or internals.

**_Decision:_**

Have a section above the status bar for displaying messages. We'll call it the _feedback bar_. It should take a
section of the UI, meaning it is not overlaying the tree but taking a portion of the screen, as the status bar.

A new message clears previous one. We will add more functionality and configs later on.


## Theme

**Requirement:**

1. A theme per app, for defining UI components.
2. Design close enough to easily copy themes from Neovim or, less importantly, VSCode.

**_Decision:_**

- The app registrations have a highlight resolver, which maps "highlight tokens" to
  styling. This was necessary because for the filesystem app to include nerd fonts for file
  types we needed to include both the font and the styling. So it was done separately
  by presentNode defining the content presented, and the styling through highlight
  resolvers. Content and styling are handled at different layers, so this was natural.
- Since the highlight tokens and resolvers are already there, instead of having a separate
  config for UI colors, the UI is also styled by highlight resolvers. Treevim exposes
  `uiHighlightTokens` for the status bar, tree, and feedback bar; applications
  resolve these alongside their content tokens.

