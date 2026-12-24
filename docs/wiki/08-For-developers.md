# For developers

The game is plain HTML, CSS and JavaScript with no framework and no dependencies. `morning-wave.html` is a built file; edit the files in `src/` and rebuild.

## Layout

| Path | What it holds |
| --- | --- |
| `src/core.js` | The rules: airports, the shift generator, disruptions, scoring, the house controller and the solver that sets medal targets. No browser code, so it runs in Node too |
| `src/waves.json` | The checked list of waves, disruption sets and their medal targets. Made by `tools/waves.js`; do not edit it by hand |
| `src/page.html` | The screen: layout, styles and interface code. `/*CORE*/` marks where `core.js` is inserted |
| `src/test.js` | Rule checks |
| `tools/build.py` | Joins `core.js` and `waves.json` into `page.html` and writes `morning-wave.html` |
| `tools/waves.js` | Searches for waves that can be solved and are fairly hard, and writes `src/waves.json` |
| `tools/calibrate.js` | Prints the house, silver and gold targets in the list for every shift |

## Requirements

- [Node.js](https://nodejs.org) 18 or newer, for the tests and the calibration script.
- Python 3.8 or newer, for the build script.

## Commands

Run the rule checks:

```bash
node src/test.js
```

Rebuild the game after editing `src/`:

```bash
python3 tools/build.py
```

This writes `morning-wave.html` as a complete page. To also write the page without its `<html>` wrapper, for a host that adds its own, pass `--fragment` and a path:

```bash
python3 tools/build.py --fragment build/fragment.html
```

Search for new waves after any change to the rules, the airports or the disruptions (about 10 minutes on 4 cores). Give shift numbers to redo only those:

```bash
node tools/waves.js
node tools/waves.js 7,8,9
```

See the difficulty of every shift:

```bash
node tools/calibrate.js
```

## How a wave gets on the list

`tools/waves.js` deals a wave, draws a set of disruptions and has the reference player play it live. It keeps the set only if:

- every flight gets away;
- gold is 8% to 32% above the house controller;
- at least half of the disruptions would break the reference player's plan if it did nothing.

Each shift has 6 waves with 5 sets each. A wave and set always come out the same from their numbers, so the list stores only the numbers and the targets.

## Balance numbers

Scoring and timing values are in `RULES` at the top of `src/core.js`, and the airports are in `AIRPORTS`. The list is only right for the rules it was made with, so run `tools/waves.js`, then the tests, then the build after changing either.
