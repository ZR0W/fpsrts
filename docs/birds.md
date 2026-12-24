# Giving the birds to the server

Written for whoever makes shooting a bird *count* (the plan: 1 health back per bird). Until then nothing here needs doing.

## How it is now

The server knows nothing of birds. `Flight` in `client/gfx/sky.ts` works out every bird's place from the match's clock (`game.t`, which pages get as `head.T`), with no random state, so all pages agree. Each page then runs `Flight.shoot()` itself on the `shot` events it hears. Two things follow:

- A page must not decide anything that counts, so no reward can hang on this. Never let a page tell the server "I hit a bird".
- A page that is not told of a shot (`hears()` in `sim/view.ts`) keeps showing a bird that others have lost. The switch cures this.

## What to aim for

The server runs the same `Flight`, checks shots against it, gives the reward and tells every page which birds are gone. Pages go on working out where birds *fly*; only who was *hit* moves.

**Don't make birds units** (`Soldier`, `Squad`, `Ent`). Those have a side, are targets for the computer, count as kills, stand on the ground and hide in fog, and each one is sent 20 times a second. Clouds stay as they are: nothing touches them.

## Steps

1. **Move the flight to `shared/birds.ts`:** `dice()`, `BIRDS`, `Bird`, `Route` and `Flight`, unchanged. `sim/` may not import from `client/`, and these need nothing from three.js. `Sky`, feathers and clouds stay in `client/gfx/sky.ts`; it uses `dice()` for clouds too, so export that. Fix the imports in `tests/sky.test.ts`.
2. **Give `Game` a `Flight`**, and call `flight.seek(this.t)` once at the start of each tick, before anybody fires. Don't use `this.rng()` for birds: it would change how every match replays.
3. **Check shots on the server** (`sim/game.ts`):
   - `playerFire()`, where it pushes the `shot` event: `flight.shoot(o, b, when)`. `o` is the eye, `b` where the bullet ended, and `when` the moment the player was seeing, already worked out there for soldiers.
   - `flyProjectile()`, for rockets and tank shells: the stretch flown this tick, without `when`. Copy `q.p` before it moves, because it is changed in place. The projectile's `src` is who fired it.
   - Shots by the computer's soldiers can burst birds today. To keep that, also check where their `shot` event is pushed; they should earn nothing.
4. **Give the reward** in one function that both places call. Heal only a player's own man (`src.ctl`) who is alive, and never past the top: `s.hp = Math.min(s.maxhp, s.hp + n * BIRDS.heal)`. The page needs no change for this, because `SelfInfo.hp` already carries it. Skip it for a vehicle (`s.vehicle`) unless mending a tank with a goose is wanted. Don't touch `ctl.kills` or send a `hit` event: that marker means an enemy.
5. **Add the number to the config.** Balance values belong in `shared/config/rules.ts` and must have an entry in `shared/tuning.ts`, or the host can't edit them. An officer has 220 health, so 1 point is a joke that hardly shows on the bar. Put the reward there (for example `BIRD = { heal: 1 }`) rather than in the flight numbers: changing those during a match would make birds jump.
6. **Add the event** to `GameEvent` in `shared/protocol.ts`: `{ e: 'birds'; no: number; down: number[] }`, with the flock's number, so a late message can't hit the next flock. Raise `PROTOCOL`. In `hears()` return true for it: everybody sees the sky, and it does not say who fired or from where.
7. **Let pages obey** (`client/match.ts`): on `birds`, mark those birds as down in the page's `Flight` if `no` is still its flock, and for each do what `Match.birds()` does now (`sky.burst()`, `fx.poof()`, the squawk). `Flight` needs a small method for this, returning where the birds are now, as the end of `shoot()` does.
8. **Take out what is no longer needed**, or birds will be hit twice: `at` on the `shot` event (`shared/protocol.ts`, `sim/game.ts`), the call in `play()`, the special case for your own `shot` in `snapshot()`, and `Fx.onFly` with its calls.
9. **Docs:** the line on birds in `README.md` ("They do nothing", "It gives nothing"), "Clouds and birds" in `architecture.md`, and this page.

A page that is reloaded while a flock is overhead shows birds that are already gone. That is so today as well. To cure it, send the current flock's number and its missing birds in `SlowInfo`.

## Tests to add

- A player's shot through a bird heals by the set amount, not above full health, and does nothing for a dead man.
- One bird pays once, however many shots go through its place, and one shot through two birds pays twice.
- A player with 0.3 s of delay who aims at the bird on *his* screen hits it (set `viewTime` back).
- A wall in the way stops it, and a rocket works too.
- The other side's page gets the `birds` event even when it can't see the shooter.

`tests/sky.test.ts` already covers the flight itself. Its `over()` helper finds a moment when a flock is over the middle of the map.
