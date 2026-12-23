# Accessibility

Eloholic should be usable by anyone who wants to review their chess games. It isn't there yet, and this page says where it falls short. It has not been formally audited against WCAG.

## What works today

- **Keyboard**: in a review, ← and → step through the moves, ↑ and ↓ jump to the start and end, `f` flips the board and space plays the engine's best move.
- **Colour**: every move label has its own icon as well as a colour. Text in a label's colour is chosen for at least 4.5:1 contrast in the light and dark themes.
- **Display**: light and dark themes, a choice of boards and piece sets, and board coordinates.
- **Motion**: piece animation can be turned off in Settings.

## Known gaps

- **Screen readers**: the board, eval bar and eval graph have no text description.
- **Moving pieces** needs a mouse or touch. You can't enter a move from the keyboard.
- **Reduced motion**: the system setting isn't followed yet, only the one in Settings.
- **Shortcuts** aren't listed anywhere in the app.

## Tell us about a barrier

[Open an issue](https://github.com/isharghura/eloholic/issues/new/choose) and say what you were trying to do, plus your browser and any assistive technology you use. These issues get the `accessibility` label. Fixes are very welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
