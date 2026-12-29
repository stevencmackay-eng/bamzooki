# Zook Arena

Build a creature against the clock, then watch it compete against someone else's, online. Nobody steers: each Zook heads for its task by itself, so the design decides who wins.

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
| `public/contest.js` | The contests, their rules and recordings. Used by the server and by practice runs |
| `public/designs.js` | Starter Zooks and the parts you can add |
| `public/edit.js` | Changes to a design, and `clean()`, which checks designs from other people |
| `public/pictures.js` | Checks and limits for pictures on parts |
| `public/look.js` | How parts are drawn, and reading picture files |
| `public/cube.js` | The view cube |
| `public/main.js` | The builder, the practice floor and the match arena |
| `public/match.js` | Joining matches, the lobby, the timer and the scores |
| `server.js` | Serves the site and runs matches over WebSockets |
| `server-pictures.js` | Keeps players' pictures while their match lasts |
| `sim-worker.js` | Works out each contest away from the main thread |

The server runs each contest once and sends both players the same recording, so they always see the same result. Matches are kept in memory, so restarting the server ends them. That includes every push to `main`, which Render puts live by itself: check that `/status` shows no matches first.

To add a contest, add it to `EVENTS` and `ORDER` in `public/contest.js`, and to `stageUp` in `public/main.js` if it needs scenery.

To add a body frame, add it to `FRAMES` in `public/zook.js`. A design can have 100 parts, of which 24 can move: moving parts are what the physics spends its time on.
