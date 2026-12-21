# How it fits together

| Folder | Job | May import |
|---|---|---|
| `shared/` | balance numbers, map, movement, message format | nothing else |
| `sim/` | the game rules, computer commander, what each player may see | `shared` |
| `server/` | network, lobby, reconnecting, timing | `sim`, `shared` |
| `client/` | page, controls, graphics, sound | `shared` |

The server runs the game 30 times a second and sends each player their own view 20 times a second. Browsers send key presses, never positions or hits. Your own movement runs at once in the browser with the same `stepControl()` the server uses, then is corrected from the server's answer. Everything else is drawn 0.1 s in the past so uneven Wi-Fi doesn't show, and the server rewinds targets by up to 0.4 s when you fire.

## Adding things

- **Balance:** every number is in `shared/config/`: `units.ts` (cost, health, speed, what damage gets through), `weapons.ts` (damage, type, range, accuracy, falloff, reload) and `rules.ts` (cover, suppression, healing, economy, airstrike, supply truck). `shared/tuning.ts` names each one and gives its limits. A number missing there stops the game from starting, so a new one always reaches the host's stat editor (`client/tune.ts`). The rules read these objects afresh every time, so never copy a value into a constant.
- **Damage types:** a weapon's `kind` is `bullet`, `explosion` or `piercing`; a unit's `takes` says what share of each gets through (`through()` in `sim/game.ts`). For another type, add it to `DamageKind` and TypeScript lists what is missing.
- **A new squad type:** `SquadType` in `shared/defs.ts` and an entry in `shared/config/units.ts`. A new weapon also needs a shape in `client/gfx/units.ts` and `stage.ts`.
- **Rockets and shells:** give a weapon a `speed` and `radius` in `shared/config/weapons.ts` and it flies as a projectile; `av` is its damage multiplier against vehicles.
- **Squads led by a player:** `besideLeader()` in `sim/game.ts`. The distance at which men start to follow is `FOLLOW_R`.
- **Fog of war:** `sightOf()` sets each soldier's sight. The server uses it to decide what a commander is sent, and the page uses it to draw the edge.
- **Ground, houses and walls:** `shared/world.ts` builds them from the map with plain arithmetic, so the server and every browser get the same ones. Heights are absolute everywhere: add `world.ground(x, z)` to anything measured from the ground. Walls have hit points on the server; clients are sent only the list of broken ones (`world.broken`). `world.sight()` decides who sees whom, and `world.reach()` draws the matching fog.
- **Airstrikes and cheats:** `STRIKE` in `shared/config/rules.ts` and `airstrike()` in `sim/game.ts`; cheats are the `debug` message in `server/room.ts`, which accepts them only from the host. The stat editor is the `tune` message: the room keeps the changes, puts them in force while cheats are allowed, and sends them to every page.
- **Confirmed targets:** `confirmed()` in `sim/game.ts` lists where a side may call fire down, and `confirmedAt()` is the rule. Anything new that fires from above (artillery, say) should ask it before it shoots. The page checks the same list with `confirms()` from `shared/defs.ts` to color the ground. Numbers: `FIRE` and `SMOKE` in `shared/config/rules.ts`.
- **Map:** see "Adding a map" below
- **Computer commander:** `sim/ai.ts` gives orders through the same calls as a person. Each kind of squad has its own routine, and `STYLE` holds the personalities as numbers: to add one, add a row there and a name to `AI_STYLES` in `shared/defs.ts`. For heavy planning, run it in a `worker_threads` worker and apply its orders when they arrive, so the 30-a-second loop never waits.
- **Models, textures, sounds:** put files in `client/public/` and list each one in `docs/assets.md`; the page finds them with `fileUrl()` from `client/files.ts`, and browsers keep them until the next build that changes anything. Load models with three.js's `GLTFLoader` (`three/addons/loaders/GLTFLoader.js`) inside `Stage.warmUp()`, which finishes before the match starts, and return them from `man()` and `jeep()` in `client/gfx/units.ts`.
- **Drawing many things:** units are never in the scene themselves. `Crowd` in `client/gfx/units.ts` collects their parts each frame and draws every copy of a shape at once, so reuse shapes from `GEO`: each different geometry is one more draw (two with its shadow). Smoke, dust, flashes and flames go through `Puffs` in `client/gfx/fx.ts`; don't add a sprite or mesh per effect.
- **Sound:** `client/audio.ts` holds every sound, its loudness and how far it carries; `snd()` plays one at a place. `client/foley.ts` adds footsteps, engines and bullet impacts from what is on screen, so they can't reveal anything the server has not sent.
- **Ground detail:** `paintKinds()` in `client/gfx/scenery.ts` says where there is grass, dirt or mud; the four surfaces' grain is packed into one texture, so a fifth surface needs a second one.
- **Message format:** change `shared/protocol.ts` and raise `PROTOCOL`, so an old open tab is told to reload.

## Measuring

`shared/probe.ts` is a stopwatch that the server and the page share. `sim/` never reads a clock: the server hands its probe to the game, and `step()` calls `lap('name')` after each part. To measure something new, add a `lap` or `add` call; new server parts show up in the report by themselves, and new page parts also need a name in `PERF_PARTS`.

`server/perf.ts` writes one line of JSON every 5 seconds to `logs/`, plus a line for each tick over 20 ms with what it was made of. Pages send their own numbers in `perf` and `loadinfo` messages, checked like any other message. `server/report.ts` turns the lines into tables and findings; its limits for "fine" and "at its limit" are at each `findings.push`.

`npm run bench -- <name>` draws the same five scenes in one window, with up to 24 squads, and saves pictures of every unit. Add `--against <older name>` to compare with an earlier run, or `--screen` to keep to the screen's refresh rate, as players see it. Close other programs first.

There is no bundler: `scripts/build.ts` strips the types and copies files. The browser may import only `three`, `three/addons/...` and our own files; anything else fails the build.

## Adding a map

A map is one `MapDef` (see `shared/map.ts`) and one line in `shared/maps.ts`, which puts it in the lobby. `shared/bertas-log.ts` is traced from a picture: places are written in the picture's pixels and converted to metres. The limits: at most 430 m a side, the Allies' base west of the Axis base, and houses square to the map. Men wade `rivers` anywhere, slowly, without cover and easier to hit (`WADE`); vehicles only cross at `bridges` and `fords`. Routes count a metre of water as 3.5 m, so squads take a bridge if one is near. `woods` hide men and stop vehicles. `supply: 1` gives the Axis a supply truck every few minutes (`SUPPLY`, and `updateSupply` in `sim/game.ts`): it is a squad that no commander sees in their list, and it drives itself. `tests/maps.test.ts` checks every map in the list: each point can be reached from both bases on foot, by jeep and by tank, no house stands in water or on a point, and every crossing ends on dry land.
