# Open Pit Simulator (game)

Three mining mini-games (haul truck, dragline, excavator loading) on the team's open-pit coal mine, and a two-player
split-screen haul race (menu item 4: each player presses A on their own controller, or 1 / 2 on the keyboard).

- Play: https://ganbat-unursaikhan.github.io/open-pit-nfc/game/
- PS5 browser check: https://ganbat-unursaikhan.github.io/open-pit-nfc/game/ps5-check.html

Student project of the Open Pit Project team; not affiliated with or endorsed by Caterpillar Inc. (CAT model names only
describe the machines).

`index.html` is a generated single file (all code, the 3D model and the config are inside it). It is built from the
game's source project (`open-pit-game`, `npm run build`); edit the source there, not this file.

## On a PS5

The PS5 has no browser app. The usual way in: send yourself the link above in a PlayStation message (or a Discord
message on a linked account) and select it on the console, which opens the built-in browser. Open `ps5-check.html`
first: it shows whether that browser runs WebGL 2 (needed for 3D), whether the controller is visible to web pages,
and which keys the buttons send. A USB keyboard plugged into the PS5 always works (see the controls in the game).
