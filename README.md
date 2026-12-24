# Morning Wave

A solo puzzle game about planning an airport's morning departures. You give each flight a stand, a gate and check-in desks, decide which flights take a delay, then start the shift. Things go wrong while it runs, as they do at a real airport: late aircraft, stands out of use, extra passengers, ATC slots, crews short of hours. You re-plan against the clock, and get a debrief at the end. Each shift you clear unlocks a harder one, and the airport grows as you go: from a regional field with 5 stands to a hub with three piers and nearly 30 flights. There is also a daily shift, new each day.

It is one web page. There is nothing to install and no account to make.

## Play it in three steps

1. On this page, press the green **Code** button, then **Download ZIP**.
2. Open the downloaded ZIP file to unpack it.
3. Open the unpacked folder and double-click **morning-wave.html**. The game opens in your web browser.

If any step is unclear, the [installation guide](docs/wiki/02-Installing.md) walks through each one with what you should see on screen, for Windows and for Mac.

## Guides

| Guide | What it covers |
| --- | --- |
| [Home](docs/wiki/01-Home.md) | What the game is and where to start |
| [Installing](docs/wiki/02-Installing.md) | Getting the game onto your laptop, step by step |
| [How to play](docs/wiki/03-How-to-play.md) | Your first shift, button by button |
| [Rules and scoring](docs/wiki/04-Rules-and-scoring.md) | Every rule and how points are worked out |
| [The shift ladder](docs/wiki/05-Shift-ladder.md) | What each shift adds and how medals work |
| [Updating](docs/wiki/06-Updating.md) | Getting a newer version without losing progress |
| [Troubleshooting](docs/wiki/07-Troubleshooting.md) | What to do when something looks wrong |
| [For developers](docs/wiki/08-For-developers.md) | How the code is laid out, how to build and test |
| [Real operations](docs/wiki/09-Real-operations.md) | Where each rule comes from in real airport operations |

## What is in this folder

| Item | What it is |
| --- | --- |
| `morning-wave.html` | The game. This is the only file you need to play |
| `docs/wiki/` | The guides listed above |
| `src/` | The source code the game is built from |
| `tools/` | Scripts for building the game and checking its difficulty |

The airline codes, airports and flights are fictional. The training day uses the data from the original planning exercise; every other shift is generated.
