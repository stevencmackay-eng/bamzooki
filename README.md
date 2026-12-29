# Zook Arena

Build a creature against the clock, then watch it compete online against up to seven others. Nobody steers: each Zook heads for its task by itself, so the design decides who wins.

A personal fan project inspired by the CBBC show *Bamzooki*. It is not connected to the BBC or Gameware Development, and contains none of the original software.

## Run it

```
npm ci
npm start      # http://localhost:3000
npm test
```

`SPEED=20 npm start` shortens the build timer and the gaps between contests while you work on the server.

## How it fits together

| File | What it does |
| --- | --- |
| `public/zook.js` | Physics for any design: joints, foot paths and steering |
| `public/contest.js` | The contests, their rules, scores and recordings. Used by matches and by practice runs |
| `public/arena.js` | Scenery for the contests, and playing back a match |
| `public/heat-worker.js` | Works out heats of a match in a player's browser |
| `public/designs.js` | Starter Zooks and the parts you can add |
| `public/edit.js` | Changes to a design, and `clean()`, which checks designs from other people |
| `public/pictures.js` | Checks and limits for pictures on parts |
| `public/look.js` | How parts are drawn, and reading picture files |
| `public/cube.js` | The view cube |
| `public/main.js` | The builder, the practice floor |
| `public/match.js` | Joining matches, the lobby, the timer and the scores |
| `server.js` | Serves the site and runs matches over WebSockets |
| `server-pictures.js` | Keeps players' pictures while their match lasts |
| `heats.js` | Hands heats out to players' browsers and checks what comes back |
| `sim-worker.js` | Works out a heat on the server when no browser can |

Sprint and hurdles are laid out like spokes that meet in the middle, one Zook to a spoke, and the whole body has to cross the line. The block push has lanes side by side: whoever pushes furthest in ten seconds wins. A Zook that breaks the physics is out of the contest on the spot. An even number of players adds one-on-one sumo and tug of war. A contest is made of heats: one Zook by itself in a race, or a pair in sumo and tug of war. The free server is slow, so each heat goes to one player's browser, not its own builder's where possible, and everyone watches the recording it sends back. If a browser takes too long the heat goes to another, and then to the server.

Matches are kept in memory, so restarting the server ends them. That includes every push to `main`, which Render puts live by itself: check that `/status` shows no matches first.

To add a contest, add it to `EVENTS` and `ORDER` in `public/contest.js`, and to `stage` in `public/arena.js` if it needs scenery.

To add a body frame, add it to `FRAMES` in `public/zook.js`. A design can have 100 parts, of which 24 can move: moving parts are what the physics spends its time on.
