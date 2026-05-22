# Architecture

This is a desktop app.  It provides a new way to consume websites.  There are 
no tabs.  Only 1 main view.  That view can be split again and again, providing a
way to view multiple websites side by side.

## Panes

The boundaries between panes can be dynamically resized, via draggable boundaries
or the hotkeys:

- `alt` + `up` If there is a pane above, move the boundary up
- `alt` + `down` If there is a pane below, move the boundary down
- `alt` + `left` If there is a pane to the left, move the boundary left
- `alt` + `right` If there is a pane to the right, move the boundary right

There are two ways to move between panes:

1. Click

Clicking within a pane moves the focus to that pane.

2. Hot Keys

- `alt` + `shift` + `up` If there is a pane above, make it the active pane
- `alt` + `shift` + `down` If there is a pane below, make it the active pane
- `alt` + `shift` + `left` If there is a pane to the left, make it the active pane
- `alt` + `shift` + `right` If there is a pane to the right, make it the active pane

Each pane contains a webview.  In the top left corner there is a close button.

When new panes are open they automatically split the largest currently open pane,
along the middle of its longest dimension (either height or width).  If the height
and width are equal we split vertically.  If there is a draw for the largest pane
the tie-breaker priority:

1. Split the active pane, if it is one of the largest
2. Split the most recently created pane within the candidates

### Initial State

On launch the pane view contains zero panes and shows the background colour.  The
first pane opened occupies 100% of the pane view.

### Closing a Pane

When a pane is closed its freed space is collapsed into a neighbouring pane.  The
chosen neighbour is the smallest by area.  Tie-breaking order is unspecified.

## Link Behaviour

Clicking links with this app should open the link in the active pane.  Clicking a 
link while pressing `alt` should open the link in a new pane.  Clicking a link
while pressing `ctrl` should open the link in the default web browser.

## Navigation

Each pane maintains its own independent navigation history.  Edge cases (e.g.
behaviour when panes are split or closed) are deferred until there is an early
release to test against.

## Tech Stack

1. Desktop Electron App

## Layout

The main window has 3 sections:

1. Title bar
Runs along the top of the app.  At the far right are the standard minimise, 
maximise/restore and close buttons.  These should expose the native OS experience.

In the middle is our search bar.  It acts as both a search and URL bar.

Two triggers are supported:

- `shift` + `enter` — always opens the result in a new pane.
- `enter` — opens in the active pane only when both the pane's current URL and
  the new input resolve to an `http` URL (i.e. both are navigation, not search).
  In every other case — search query on either side, or no active pane — the
  result is opened in a new pane.

If there are no panes open when either trigger fires, a new pane is always created.

When focused, the bar reveals the raw URL of the active pane for editing.  When
there is no active pane it is empty.

When unfocused, the bar shows the full URL of the active pane.  When there is no
active pane it displays the placeholder text `search...`.

Opening a new pane via the search bar is the primary way to create a pane directly.
Support may be added to the menu bar at a later stage.

2. Menu bar
A thin strip down the left hand side.  Currently blank.  We will add functionality 
here at later stage.

3. Pane view
Occupies the vast majority of our app.  Panes are drawn here.  The space is split
and resplit as required.  When no panes are open the view shows an off-black
background colour.
