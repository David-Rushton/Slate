# Dr. Tiling Browser

A tiling web browser built with Electron. Browse multiple pages side by side in resizable panes that split and recombine automatically.

## Prerequisites

- [Node.js](https://nodejs.org/) (LTS recommended)
- npm (bundled with Node.js)

## Install

```bash
npm install
```

## Run (development)

```bash
npm start
```

## Build (distributable)

```bash
npm run build
```

Packages are written to the `dist/` directory — an NSIS installer on Windows and a DMG on macOS.

## Usage

### Search / navigation

| Action | Result |
|--------|--------|
| Type in the search bar and press **Enter** | Navigate the active pane (or open a new one if the bar is empty) |
| **Shift+Enter** | Always open a new pane |
| Type a URL (e.g. `github.com`) | Navigates directly |
| Type anything else | DuckDuckGo search |

### Pane management

| Action | Result |
|--------|--------|
| **Enter** (first search) | Opens the first pane |
| Click the **×** button (hover to reveal) | Close that pane |
| New pane | Splits the largest existing pane along its longest axis |

### Link behaviour

| Action | Result |
|--------|--------|
| Plain click | Navigate within the current pane |
| **Alt+click** | Open link in a new pane |
| **Ctrl+click** | Open link in the system default browser |
| `target="_blank"` / `window.open()` | Opens in a new pane (Ctrl overrides to browser) |

### Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| **Ctrl+L** | Focus the search bar (select all, ready to type) |
| **Alt+←/→/↑/↓** | Move focus to the nearest pane in that direction |
| **Alt+Shift+←/→/↑/↓** | Grow the active pane in that direction (resize) |

### Mouse

Drag any boundary line between panes to resize them freely.
