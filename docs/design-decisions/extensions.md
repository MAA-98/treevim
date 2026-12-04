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

## Custom Commands 2

**Requirement:**

1. Given a function/command/tool that does something in an app, we should have a standard 
   and easy way to write inputs for it in the command line, combine results and compose 
   such functions/comands/tools.
2. In the near future we will look to allow coding agents, in particular Pi's, to be 
   able to call registered functions/commands/tools as tools in code mode. This will 
   allow Pi to make use of all the same functions available to a user as a command. 
   The current design of the commandline interpreter should be easily compatible with 
   that future direction.

**Discussion:**

Currently, a normal command is written as `:commandName [inputString]` where 
`inputString` is treated as a whole string to be given and parsed/interpreted by each 
command function.

This has notable disadvantages: each command could have its own parsing rules, and
there is no standard for validation, providing hints to the user or extensions for the
commandline editor.

**_Decision:_**

- Register commands in the same way as tools are registered in Pi. This will allow easy integration later on. 
- Then custom commands are run in JS mode:
```js
!tool.toolName(inputObject0, inputObject1, ...)
```
where the string after the first `!` is treated as pure JS, to run in a sandbox, like
in Pi's code mode.

## Custom Commands 3

The `jo` inspired syntax for tool-derived ex commands.

```
:fold.list
:fold.enable name=work
:fold.enable name="work in progress"
:search query=test limit=20 recursive=true
:search options={"recursive":true,"limit":20}
:select ids=["a","b"]
```
