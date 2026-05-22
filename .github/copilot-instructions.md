# Dr. Slate — Copilot Instructions

## What This App Is

A desktop Electron app that provides a new way to consume websites. There are no tabs — only a single main view that can be split repeatedly to show multiple websites side by side.

## Tech Stack

- Electron (desktop app)

## Layout

Three sections:

1. **Title bar** — runs along the top. Native OS minimise/maximise/close buttons at the far right. A combined search/URL bar in the middle. If the input contains a space or lacks a recognised TLD, treat it as a search query and open `https://google.com/search?q=<encoded input>`. Otherwise treat it as a URL, prepending `https://` if no scheme is present.
2. **Menu bar** — thin strip down the left side. Currently blank.
3. **Pane view** — occupies the vast majority of the window. Panes are drawn and split here.

## Panes

- New panes split the largest currently open pane along the middle of its longest dimension (height or width). Equal dimensions → split vertically.
- Tie-breaking when multiple panes share the largest size: prefer the active pane, then the most recently created.
- On launch there are zero panes; the first pane opened fills 100% of the pane view.
- When a pane is closed, its space is absorbed by the smallest adjacent pane (i.e. a pane sharing a border with it, measured by area). Tie-breaking order is unspecified.
- Each pane contains a webview with a close button in its top-left corner.

### Resizing (keyboard)

- `alt` + arrow key — move the active pane's boundary on the side indicated by the arrow key, shifting it toward the neighbouring pane.

### Focus / navigation between panes

- Click a pane to focus it.
- `alt` + `shift` + arrow key — move focus to the pane in that direction.

## Search Bar Behaviour

- Unfocused: shows the full URL of the active pane, or `search...` if none.
- Focused: reveals the raw URL of the active pane for editing, or is empty if none.
- `enter` — opens in the active pane if both the current pane URL and the new input are `http` or `https` URLs; otherwise opens in a new pane.
- `shift` + `enter` — always opens in a new pane.
- If no panes are open, any trigger always creates a new pane.

## Link Behaviour

- Normal click — opens in the active pane.
- `alt` + click — opens in a new pane.
- `ctrl` + click — opens in the default system browser.

## Navigation

Each pane has its own independent navigation history. Edge cases (e.g. when panes are split or closed) are deferred.
