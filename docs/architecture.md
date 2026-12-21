# How it fits together

| Folder | Job | May import |
|---|---|---|
| `shared/` | balance numbers, map, movement, message format | nothing else |
| `sim/` | the game rules, computer commander, what each player may see | `shared` |
| `server/` | network, lobby, reconnecting, timing | `sim`, `shared` |
| `client/` | page, controls, graphics, sound | `shared` |

The server runs the game 30 times a second and sends each player their own view 20 times a second. Browsers send key presses, never positions or hits. Your own movement runs at once in the browser with the same `stepControl()` the server uses, then is corrected from the server's answer. Everything else is drawn 0.1 s in the past so uneven Wi-Fi doesn't show, and the server rewinds targets by up to 0.4 s when you fire.

## Adding things

- **Balance:** every number is in `shared/config/`: `units.ts` (cost, health, speed, what damage gets through), `weapons.ts` (damage, type, range, accuracy, falloff, reload) and `rules.ts` (cover, suppression, healing, economy, airstrike, supply truck) and `setpieces.ts` (mortar pit, tower, dump). `shared/tuning.ts` names each one and gives its limits. A number missing there stops the game from starting, so a new one always reaches the host's stat editor (`client/tune.ts`). The rules read these objects afresh every time, so never copy a value into a constant.
- **Damage types:** a weapon's `kind` is `bullet`, `explosion` or `piercing`; a unit's `takes` says what share of each gets through (`through()` in `sim/game.ts`). For another type, add it to `DamageKind` and TypeScript lists what is missing.
- **A new squad type:** `SquadType` in `shared/defs.ts` and an entry in `shared/config/units.ts`. A new weapon also needs a shape in `client/gfx/units.ts` and `stage.ts`.
- **Rockets and shells:** give a weapon a `speed` and `radius` in `shared/config/weapons.ts` and it flies as a projectile; `av` is its damage multiplier against vehicles.
- **Squads led by a player:** `besideLeader()` in `sim/game.ts`. The distance at which men start to follow is `FOLLOW_R`.
- **Fog of war:** `sightOf()` sets each soldier's sight. The server uses it to decide what a commander is sent, and the page uses it to draw the edge.
- **Ground, houses and walls:** `shared/world.ts` builds them from the map with plain arithmetic, so the server and every browser get the same ones. Heights are absolute everywhere: add `world.ground(x, z)` to anything measured from the ground. Walls have hit points on the server; clients are sent only the list of broken ones (`world.broken`). `world.sight()` decides who sees whom, and `world.reach()` draws the matching fog.
- **Pace:** `world.climb()` says how fast anybody goes at a place in a direction: the slope (`SLOPE`) times the kind of ground (`GROUND`, for men and for vehicles) or the water. Squads, followers, players and vehicles all ask it, on the server and in the page. The kind of ground is one number per square metre, laid in `terrainOf()` in the order `paintGround()` paints it: sand, roads over it, tall grass over both. Change both together. A squad's middle sets the pace; its men may go half as fast again to keep up, and the middle eases off when one trails by more than 4 m.
- **Routes:** `findPath()` looks for the quickest way, not the shortest. `going()` holds what a metre costs men or vehicles in each 2 m cell, and is worked out again when the host changes a `GROUND` value; slopes are added step by step, as they depend on the direction. A straight way is taken at once if nothing could beat it by much; otherwise the search stops where it would cost more than the straight way. `toll()` prices a straight walk, and decides where a route may cut a corner.
- **Airstrikes and cheats:** `STRIKE` in `shared/config/rules.ts` and `airstrike()` in `sim/game.ts`; cheats are the `debug` message in `server/room.ts`, which accepts them only from the host. The stat editor is the `tune` message: the room keeps the changes, puts them in force while cheats are allowed, and sends them to every page.
- **Confirmed targets:** `confirmed()` in `sim/game.ts` lists where a side may call fire down, and `confirmedAt()` is the rule. Anything new that fires from above (artillery, say) should ask it before it shoots. The page checks the same list with `confirms()` from `shared/defs.ts` to color the ground. Numbers: `FIRE` and `SMOKE` in `shared/config/rules.ts`.
- **Set pieces:** `setpieces` in a `MapDef` lists the Axis strongpoints (`PieceKind`). `World.piece()` builds each one from obstacles: sandbag walls, and for a tower or a dump a `body` with the health and `takes` from `shared/config/setpieces.ts`. A broken body travels to the pages in `world.broken` like any wall. Whoever stands over a tower's footprint is up on its platform, so use `world.stand(x, z)`, not `ground`, for the height of a man's feet. The crews are squads with `fixed` set: nobody commands them and they never move (`holdPost()` in `sim/game.ts`). `SlowInfo.pieces` says what a side knows of each one, and `world.unseen` keeps the rest off the commander's view. For another kind, add it to `PieceKind` and TypeScript lists what is missing; its looks go in `client/gfx/setpieces.ts` as one merged shape, so every kind costs one or two draws.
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

A map is one `MapDef` (see `shared/map.ts`) and one line in `MAPS` in `shared/maps.ts`, which puts it in the lobby. `shared/bertas-log.ts` is traced from a picture: places are written in the picture's pixels and converted to metres. The limits: at most 430 m a side, the Allies' base west of the Axis base, and houses square to the map. Men wade `rivers` anywhere, slowly, without cover and easier to hit (`WADE`); vehicles only cross at `bridges` and `fords`. Routes count a metre of water as 3.5 m, so squads take a bridge if one is near. `roads` and `sand` change everybody's pace, so they are more than looks. `woods` hide men and stop vehicles. `supply: 1` gives the Axis a supply truck every few minutes (`SUPPLY`, and `updateSupply` in `sim/game.ts`): it is a squad that no commander sees in their list, and it drives itself. `tests/maps.test.ts` checks every map in the list: each point can be reached from both bases on foot, by jeep and by tank, no house stands in water or on a point, and every crossing ends on dry land.

## Generated maps

`shared/mapgen.ts` turns a seed into a `MapDef`. `generate()` picks a layout (a river from north to south, a river between the two bases, or a dry ridge), then places in this order: bases, river, capture points on three lanes, roads with a bridge or ford wherever one meets the river, hills, set pieces, villages and farms, woods and grass. The villages and farms are the hand-made `Part`s at the top of the file; each is tried in its eight turns and keeps what fits. To add variety, add a part or a layout. `flaw()` then builds the `World` and says what is wrong with the map, if anything: a point that men or tanks can't reach, a house or crossing in the water, no room for a set piece, or more than `LIMITS` allows. `goodSeed()` goes on to the next seed until there is no flaw; about four seeds in five are good.

Only the seed is sent to the pages (`RoomState.seed`), and each builds the map itself. So `generate()` may use only `+ - * /` and `Math.sqrt`, which give the same result in every browser, never `sin`, `cos`, `pow` or `hypot`. Any change to it changes the map behind every seed.

`LIMITS` keeps generated maps lighter than Berta's Log. `npm run bench -- <name> --map generated --seed 5` measures one. The computer calls its airstrike on towers and mortar pits it has found (`strongpoint()` in `sim/ai.ts`); without that, and the Allies' truck, it lost nearly every match as the Allies.
