# Combat report: squad penalties, suppression, damage, and what an officer could improve

**Out of date since the combat overhaul of December 2026:** suppression, ranges, sight, falloff, the officer's gun, crews' rifles, leading a squad, satchels and tank guns have changed since. See `superpowers/specs/2026-12-23-combat-overhaul-design.md` and `shared/config/`.

This page describes the game's rules before that. It began as a report on the game before the supply truck's medics (commit be026f7). Since then:

- every weapon has three damage numbers (bullet, explosion, anti-armor) in place of one with a type;
- how a target stands, lies or runs decides what share of a bullet's damage it receives, and the chance to hit is up to the shooter;
- officers join a squad as an extra man with their own health, and give riflemen, HMG, mortar, sniper and bazooka teams a bonus;
- mortar crews start wide and range in, and an officer's shells land exactly where he aims.

**Still from the old game:** the table marked "Before" in section 3, the tests behind section 6, fights and times to kill with a mortar crew, and the line numbers behind `game:`.

**How to read the numbers.** **[R]** = read from the code. **[W]** = worked out from those numbers. **[M]** = measured by running the real game rules without graphics, with the number of runs. All tests used flat, open ground. *Computer's men* means everybody whom no player controls, on both sides. *Escorts* are the computer's men in a squad led by a player. File names stand in brackets: `game` is `sim/game.ts`, `control` is `shared/control.ts`, `rules`, `weapons`, `units` and `setpieces` are in `shared/config/`. Ranges and sight are in [unit-ranges.md](unit-ranges.md) and are not repeated here.

## 1. Short answer

- **When this was measured, an officer gave a squad no bonus.** What he added was his own aim, the computer hits him 30% less often, and he can crouch and lie down. What he took away: the squad can't retreat, takes no orders, and he gave up his own 220-health body. He now keeps his body, and gives a bonus (section 3).
- **His own aim is worth a lot.** A computer's rifle does 10 damage a second to a standing man at half range, a player's up to 17. One rifle squad against its equal at 30 m won 55% unled and 76% with an average scripted player in it [M, 250 runs, old rules].
- **But next to riflemen he was worth more than as their leader** (no longer so). The same player beside the unled squad, with his own 220 health and submachine gun, won 100%. Snipers gain nothing from an average leader either. An HMG, a tank and a mortar do gain from being led.
- **The computer's men miss because of a dice roll; a player's bullets are real.** So accuracy bonuses only help escorts. Suppression costs a computer's man five sixths of his hits and a player with a rifle or sniper rifle almost none.
- **Only the heavy MG pins**, in 1.3 s. Mortar and tank shells suppress for a second or two at a time. Three rifle squads firing at one squad together never even suppress it.
- **Suppression protects only because men lie down.** They receive half the bullet damage of a standing man, the same as a player who lies down. Before, it was a quarter.
- **Damage is simple:** each of a weapon's three damage numbers × what the target's type lets through × distance. A bullet's part is then multiplied by how the target stands (60% standing still, 50% moving, 45% crouching, 30% lying or retreating) and by his cover. Bullets do 3% to a tank, 35% to a jeep.

## 2. Squad penalties

### Two ways of shooting

- **The computer's men roll against a hit chance** for each bullet (`aiFire`, game:370). If the roll succeeds, the bullet hits, whatever is in between by then. The chance is up to the shooter; how the target stands and his cover change the damage instead (section 5). The penalties below are multiplied together.
- **A player's bullet is a straight line** with a small random spread (`playerFire`, game:437). It hits what it meets. No hit chance and no dice. A wall that is really in the way stops it, and a man who lies down is really lower. What a hit does follows the same table as the computer's.
- **Rockets, tank shells and mortar shells** fly for real for both. The penalty is how far off they land.

So an officer's bonus must be done twice if it should count for both: on the hit chance (escorts) and on spread, scatter or reload (his own weapon).

### Accuracy of the computer's men

Close-up hit chance: rifle 79%, submachine gun 72%, heavy MG 54%, jeep's MG 50%, sniper 95%. It falls evenly to 55% of that at full range (`acc`, `accFar` in weapons) [R]. Then:

| Factor | × | Who | Config name |
|---|---|---|---|
| **Shooter is suppressed** | **0.17** | bullets, also the jeep's gun | `PINNED.aim` |
| Shooter is a moving vehicle | 0.75 | jeep | `COMBAT.fromMovingVehicle` |
| Shooter stands on a tower | 0.7 | tower crew | `TOWER.aim` |
| Target is a player (on foot or driving) | 0.7 | bullets | `PLAYER.hit` |
| Target is in a squad an officer leads on foot (added since) | 0.75 | bullets | `LEAD.hit`, kept in the squad's `mods.hit` |
| Target is a vehicle | 1.25 | bullets (easier to hit) | `COMBAT.atVehicle` |
| No shot hits more often than | 95% | bullets | `COMBAT.most` |

**Whether the target stands, moves, lies or is in cover makes no difference to the hit chance.** All of that is in the damage he receives.

**Men on foot shoot as well walking as standing.** There is no penalty for it, only for a moving jeep.

Real chance to hit for each shot of the computer's men, and what one shot does on average to a man, misses counted as 0 [W; the hit chances of a rifle at 20 m checked with 4000 shots each, all within 3 points]:

| Weapon | Distance | Hits | **Shooter suppressed** | A player | Vehicle | Damage a shot: standing | Moving | Standing, behind a wall | Standing, in a house | Lying or retreating |
|---|---|---|---|---|---|---|---|---|---|---|
| Rifle | 10 m | 70% | 12% | 49% | 87% | 16.7 | 13.9 | 8.4 | 6.7 | 8.4 |
| Rifle | 20 m | 60% | 10% | 42% | 75% | 14.5 | 12.1 | 7.2 | 5.8 | 7.2 |
| Rifle | 38 m | 43% | 7% | 30% | 54% | 10.4 | 8.7 | 5.2 | 4.2 | 5.2 |
| Submachine gun | 10 m | 56% | 9% | 39% | 70% | 4.7 | 3.9 | 2.3 | 1.9 | 2.3 |
| Submachine gun | 20 m | 40% | 7% | 28% | 50% | 3.3 | 2.8 | 1.7 | 1.3 | 1.7 |
| Heavy MG | 10 m | 49% | 8% | 34% | 61% | 4.7 | 3.9 | 2.3 | 1.9 | 2.3 |
| Heavy MG | 30 m | 39% | 7% | 27% | 49% | 3.7 | 3.1 | 1.9 | 1.5 | 1.9 |
| Heavy MG | 48 m | 30% | 5% | 21% | 37% | 2.9 | 2.4 | 1.4 | 1.1 | 1.4 |
| Mounted MG | 10 m | 43% | 7% | 30% | 54% | 2.6 | 2.2 | 1.3 | 1.0 | 1.3 |
| Mounted MG | 20 m | 37% | 6% | 26% | 46% | 2.2 | 1.8 | 1.1 | 0.9 | 1.1 |
| Mounted MG | 34 m | 28% | 5% | 19% | 34% | 1.7 | 1.4 | 0.8 | 0.7 | 0.8 |
| Sniper rifle | 20 m | 84% | 14% | 59% | 95% | 85.3 | 71.1 | 42.6 | 34.1 | 42.6 |
| Sniper rifle | 48 m | 68% | 11% | 47% | 85% | 69.0 | 57.5 | 34.5 | 27.6 | 34.5 |
| Sniper rifle | 75 m | 52% | 9% | 37% | 65% | 53.3 | 44.4 | 26.6 | 21.3 | 26.6 |

### A player's own aim

| Penalty | Value | Config name | Where |
|---|---|---|---|
| Aiming down the sight | spread × 0.3, sniper × 0.01; walking speed × 0.55 | `adsSpread`, `PLAYER.aimSpeed` | control:116, :44 |
| Moving | spread × 1.8 | `PLAYER.moveSpread` | control:116 |
| Suppressed or pinned | spread × 1.6 | `PLAYER.suppSpread` | control:116 |
| Recoil | the sight is back before the next shot with every weapon, so it changes nothing | `kick` | control:71 |
| Crouching, or getting up from it | 0.2 s without firing | `CROUCH.time` | control:43 |
| Lying down / getting up | 0.8 s / 1 s without firing | `PRONE.down`, `PRONE.up` | `shared/stance.ts` |
| Changing weapon | 0.35 s without firing | fixed in the code | control:52 |

With a perfect aim at the chest, a player hits a standing man this often [M, 20,000 bullets each]:

| Weapon | 20 m | 30 m | 50 m | 75 m | 50 m, moving **and** suppressed |
|---|---|---|---|---|---|
| Rifle, aimed | 100% | 100% | 100% | 100% | 100% |
| Submachine gun, from the hip | 63% | 43% | 16% | 7% | 2% |
| Submachine gun, aimed | 100% | 100% | 84% | 57% | 21% |
| Heavy MG, set up | 100% | 100% | 63% | 42% | 39% (suppressed only) |
| Sniper rifle, scope | 100% | 100% | 100% | 100% | 100% |

For a rifle or sniper rifle a player's penalties are too small to notice. **Lowering their spread would be a bonus nobody feels.**

### Shells, rockets, rate of fire and set-up

| Penalty | Computer's crew | Player | Config name, where |
|---|---|---|---|
| Mortar scatter: furthest off (average is half) | 12 m for the first shell on a place, then 8.4, 5.9, 4.1, 2.9 and 2 m, at any distance | none | `MORTAR` in rules, `sim/mortar.ts` |
| Mortar shell's flight | 1.3 s + 1 s for each 28 m: 3.1 s at 50 m | same | fixed in the code, game:385 |
| Mortar crews don't aim ahead of walking men | always | he can | game:586 |
| Rocket scatter | up to 0.3 m + 2.5% to either side: 1.05 m at 30 m | tiny; his aim | game:366 |
| Tank shell scatter (changed since) | up to 0.5 m + 6% to either side: 2.3 m at 30 m; × 3 on the move | 0.012 rad: 0.36 m at 30 m; × 3 while driving or turning the hull | `miss`, `missPer`, `spread`, `moveMiss` |
| Suppressed or pinned: mortar scatter | × 2.5 | none | `PINNED.wild` |
| Suppressed or pinned: rocket scatter | × 2.5 | spread × 1.6 | same |
| Suppressed: reload of mortar and bazooka | half speed | **no penalty** | `PINNED.reload`, game:578, :593 |
| Time between mortar shells | 5.5 s | 3.3 s | `crewGap`, `rof` |
| Set-up: HMG / mortar / bazooka | 2.2 / 2 / 1.2 s | **1.4 s for all three** | `setup`; the player's is fixed in the code, control:38 |
| Pack-up before moving | none | 1.4 s | control:38 |
| HMG arc | 24° to either side | same | `HMG.arc` |
| HMG turning to a flank, first shot after | 4.6 s [M, 60 runs] | 3.4 s [M, 60 runs, half a second to notice] | `HMG.wait`, `HMG.pack`, game:344 |
| Uneven rhythm | 15% faster to 30% slower, bullets | none | game:380 |
| Bazooka and tank reload | up to 25% longer | none | game:368 |
| Looking for a new target | every 0.35 to 0.6 s | his own eyes | game:595 |
| Tank turret | 69° a second | same | game:600, control:88 |

Seconds from standing still to the first shot of the main weapon, target already in range [M, 60 runs each]: riflemen 0.3, bazooka 1.2, sniper 1.1, mortar 2.0, HMG 2.2, tank 2.8 (reaching the spot includes turning).

What scatter and movement do to a mortar crew's shell on a rifle squad: average of the first 10 shells, all five men in the open and none dying [M, 40 runs each]:

| Distance | Squad stands: damage a shell | Squad walks: damage a shell | Crew suppressed, squad stands |
|---|---|---|---|
| 30 m | 219 | 32 | 145 |
| 50 m | 201 | 16 | 135 |
| 70 m | 196 | 9 | 133 |

Against a standing squad the first shell does about 100, the third 180 to 200, and from the sixth on 230 to 260. Walking makes a computer's mortar 7 to 20 times less harmful, because it always shells the place where the men were. A crew bazooka hits a still tank nearly always (99% at 45 m), a driving jeep at 40 m 56% of the time, and drops to 55% against a tank at 45 m when suppressed [M, 12 runs each].

### Target choice

- The computer's men take the **nearest** enemy they can see (game:351). They don't prefer weak men, men in the open or men who are easier to hit.
- Bazookas shoot at men only while there is no vehicle in sight and range, however near the men are and whatever they were ordered to attack. Among vehicles the nearest comes first. The rifles beside them choose for themselves. Riflemen and MGs ignore tanks unless ordered to attack one. Mortar crews ignore tanks **and supply trucks** (game:581).
- An HMG crew counts pinned squads as further away, and beyond 27.7 m ignores them (see section 7).
- Each metre of tall grass or wood in between counts as 4 m for seeing, except for 1.5 s after the target has fired or been hurt, and never within 6 m (game:334).
- A target that slips behind a wall can still be shot until the next look, up to 0.6 s later. Only a player ducking is checked at each shot (game:601).

### Moving

| Penalty | × | Who | Config name, where |
|---|---|---|---|
| Suppressed | 0.8 squad, 0.7 player | men, and vehicles the computer drives | `PINNED.move`, `.walk` |
| Pinned | 0 squad; a player is on the ground and crawls at 0.25 | men only | the lower of `STUCK.crawl` and `PRONE.speed` |
| Uphill | loses 1.8% for each 1% of slope, never below 0.35 | everybody | `SLOPE` |
| Tall grass and woods / sand | 0.8 / 0.65 men; 0.6 / 0.5 vehicles | everybody | `GROUND` |
| Road | 1.15 men, 1.3 vehicles (a bonus) | everybody | `GROUND` |
| Water | 0.4 to 0.6 by depth | men | `shared/world.ts`:262 |
| A man trails by more than 4 m / 9 m | the squad slows down / waits up to 6 s | unled | game:492–494 |
| Crouching | 0.5 | player | `CROUCH.speed` |
| Lying down | 0.25 | player | `PRONE.speed` |
| Retreating | 1.5 (a bonus) | unled only | `SQUAD.retreat` |

### Keeping together

- **Unled:** men stand in a line 2.3 m apart, 4.8 m between two riflemen on average. The last man trails by about 2 m.
- **Led:** escorts stay where they are until the leader is more than **14 m** away (`FOLLOW_R`), then run to a ring 4.5 to 7 m around where he is. So they trail 14 m when he walks, and up to 20 m behind a sprinting HMG leader [M].
- After following, they stand 7.7 m apart. One mortar shell then does **about half the damage**: 94 instead of 186 for riflemen, 92 instead of 172 for an HMG team [M, 300 shells each]. This is a real, hidden advantage of leading.

### Which penalties really hurt which squad

| Squad | Hurts most | How much |
|---|---|---|
| Riflemen (5 × 100 health) | Being pinned: no shot, no step. Then low accuracy at range | Pinned 90% of the time under one HMG at 30 m. 43% to hit at 38 m, 7% when suppressed |
| HMG (3 × 85) | The narrow arc and the slow turn | 4.6 s without fire when flanked |
| Mortar (3 × 85) | Flight time against moving men; blind without a spotter beyond 45 m | 10 times less damage to walkers |
| Jeep (260) | Its gun is weak and worse on the move; bullets still hurt it | 37% to hit at 20 m, 28% driving, 6% when suppressed |
| Sniper (2 × 75) | Two fragile men. One gun, 2 s between shots | A sniper bullet kills either man at once, unless he is in cover or on the ground |
| Bazooka (3 × 90) | 5.5 s reload with 4 rockets needed for a tank | 17 s on one tank |
| Tank (1200) | One shell every 5 s; slow repair | 400 health takes 37 s to mend, of which 8 s waiting |

## 3. What an officer changes today

**Joining (E, within 4.5 m, `sim/lead.ts`).** He is **one man more**, standing where he is, with **his own body and health** (220 at most). He takes the special weapon with its rounds, reload and set-up; the soldier who had it carries a rifle. With riflemen he has a rifle and his submachine gun. The rest of his own gear waits until he leaves. A gun more than 3 m away has to be set up again. A second officer is one more rifleman, without a bonus. A retreating squad can't be joined.

| | Led by a player | Unled |
|---|---|---|
| Orders | none; the commander can't move it, even to safety | all |
| Retreat (1.5 × speed, half damage: bullets 30% instead of 60%) | **impossible**, also when pinned. He must leave first | yes |
| Main weapon | the player's real aim | dice |
| Being hit by the computer's bullets | leader × 0.7, **with snipers × 0.45**, escorts as usual. A jeep or tank he drives also × 0.7 | as usual |
| Escorts' accuracy, damage, health, reload | the same, but **suppressed riflemen hit × 0.4** | the same, suppressed × 0.2 |
| Escorts' targets | they choose their own, nearest first | same |
| Do escorts shoot while walking? | Yes, as often and as well as standing: 21 shots in 8 s both ways [M, 40 runs] | yes |
| Cover | **escorts step into cover** within about 6 m once in a fight (game:562) | never look for it in a fight; only the computer commander picks spots in cover for support teams |
| Spread out | 7.7 m after following | 2.4 to 4.8 m |
| Speed | leader 3.2 m/s, sprint 4.3; HMG and mortar teams gain most | 2.7 (HMG, mortar), 3.0 (bazooka), 3.2 |
| Suppression | shared by the whole squad, leader too. Same limits, same fading | same |
| Pinned | escorts lie still and silent, but **riflemen keep firing**; the leader is thrown to the ground, crawls and can still fire | nobody moves or fires |
| Set-up / turning an HMG | **0.8 s** / 2.2 s [W] | 2.2 s / 4.6 s |
| Arc of an HMG | **32°** to either side | 24° |
| Bazooka reload | **3.9 s** | 5.5 s |
| Mortar | no scatter, 1.6 × the shells, can aim ahead; but only sees what he sees himself | shoots at what anybody on the side sees |
| Points and healing at HQ | same | same |
| Healing elsewhere | the officer alone: 3 health a second after 8 quiet seconds | none, but for the supply truck |
| Driving under fire | suppression does not slow a jeep or tank he drives | slows to 0.8 |

**If he dies,** the squad keeps all its soldiers, one of them picks up the special weapon, and the next player in it leads. Otherwise the squad stops and is the commander's again. The player is back at HQ after 6 s with 220 health, for nothing (game:304).
**If he leaves,** he steps out with the health he has, the weapon goes back to a soldier, and he is no longer suppressed. That also works as an escape from a pinned squad.
**If all the soldiers die,** the squad lives on through him, and can be filled up at HQ to its usual number of soldiers. If he leaves it then, it is gone.

### Is a led squad stronger? [M]

**Now,** compared with leading as it was, both under the present rules for hits and damage. The scripted "average" player described below, 200 runs each (random error up to ±7 points):

| Fight | Unled | Led, old way | Led now | Beside the squad | Leader killed, old way → now |
|---|---|---|---|---|---|
| Riflemen v riflemen, 30 m | 56% | 78% | 100% | 100% | 73% → 4% |
| Two rifle squads, one led, v HMG + riflemen, 32 m | 0% | 27% | 100% | 1% | 90% → 0% |
| Sniper v rifle squad from 72 m | 53% | 40% | 100% | 77% | 84% → 6% |
| Sniper v sniper, 65 m | 41% | 42% | 95% | 48% | 91% → 35% |
| HMG v rifle squad from the side, 32 m | – | 57% | 100% | – | 60% → 0% |
| HMG v rifle squad from 35° to the side, 45 m | – | 54% | 93% | – | 7% → 0% |

Most of this comes from the extra man and his 220 health, not from the bonuses: without its bonus the sniper leader still wins 96% and 90%. Even a leader who does nothing wins 98% with riflemen, where it was 46%.

**Before,** as measured for this report:

**These are fights under the old rules** (see the top of this page). A scripted player is not a human. "Average" needs 0.6 s for a new target and has an aim that wobbles by about 40 cm at 30 m; "good" 0.35 s and 18 cm. He stands still, uses the squad's weapon and never uses cover, so real players will differ. 100 runs each (random error up to ±10 points).

| Fight | Unled | Led, player does nothing | Led, average | Led, good | Average officer **beside** the unled squad |
|---|---|---|---|---|---|
| Riflemen v riflemen, 30 m | 50% | 44% | 74% | 88% | 100% |
| Riflemen v set-up HMG, 30 m | 4% | 2% | 96% | 98% | 100% |
| HMG v 1 rifle squad attacking | 0% (no result in 90 s) | 0% | 100% | 100% | 99% |
| HMG v 2 rifle squads attacking | 0% (no result) | 0% | 86% | 100% | 0% |
| Mortar v rifle squad from 70 m | 51% | 47% | 95% | 95% | 90% |
| Sniper v rifle squad from 72 m | 71% | 1% | 51% | 80% | 82% |
| Sniper v sniper, 65 m | 46% | 24% | 48% | 65% | 57% |
| Tank v tank, 45 m | 61% | 0% | 98% | 99% | 52% |

Shown: how often the squad won. What to take from it:

- An unled HMG holds an attack but hardly ever kills it, because the crew lets go of pinned men beyond 27.7 m. A player doesn't.
- **A sniper team needed a good shot**: an average player made it worse than the computer does.
- A leader who did nothing made any squad worse: one gun was silent.
- **The officer's own body is the strongest thing he brings.** Over 250 runs, riflemen v riflemen: led 76%; led with the submachine gun instead of the rifle 90%; led, if he kept his 220 health, 96%; beside the squad 100%. An average officer alone beat a full rifle squad at 25 m in 30 of 100 runs.

A jeep is not in the table: its gunner always fires by himself, and the script didn't drive.

## 4. Suppression and pinning

**The meter.** Each squad has one number for all its men, starting at 0. Above **1** the squad is *suppressed*, above **2.5** *pinned*. It sinks by 0.4 a second, always, also under fire. The most is **4.5** (`PINNED`, `STUCK`, rules:11–14) [R].

### What raises it

| Source | Adds | Highest it can bring the meter |
|---|---|---|
| Rifle, computer's | 0.04 a shot, hit or miss | 2.5 |
| Submachine gun, computer's | 0.03 a shot | 2.5 |
| Jeep's MG | 0.09 a shot | 2.5 |
| Sniper rifle, computer's | 0.5 a shot | 2.5 |
| **Heavy MG** | **0.3 a round**, hit or miss, for every enemy squad with a man within **8 m** of where it lands | **4.5** |
| Player's bullet that hits | twice the weapon's number (HMG 0.6) | 2.5, HMG 4.5 |
| Player's bullet that misses | the single number, if it *lands* within 3 m of a man (HMG 8 m). A bullet that flies past his ear and lands far behind him adds nothing | same |
| Any explosion that reaches a man, or a rocket that hits him | up to **1 for each man it reaches**, so a shell among three men adds 3. A rocket that misses adds nothing | 2.5 |

- Bullets shake a vehicle only as far as they get through its armor: a jeep feels 35%, a tank 3%. A mortar shell, or a tank shell beside it, adds 0.1 to a tank; a direct hit by a rocket or tank shell adds 1.
- Being hurt adds nothing by itself. HQ guns never suppress.
- "Cannot raise it past 2.5" means: blasts and other bullets can suppress a squad, but **only a heavy MG can pin it**.
- An HQ zone sets its own side's meter to 0 at once.

### How fast, really

A squad of five that can't be killed, in the open, 60 s of fire [M, 60 runs each; middle value for the first two columns]:

| Fire on the squad | From | Suppressed after | Pinned after | Share of time suppressed | Share of time pinned | Highest | Up again after it stops | Free after |
|---|---|---|---|---|---|---|---|---|
| 1 rifle squad | 30 m | never | never | 0% | 0% | 0.1 | – | – |
| 3 rifle squads | 30 m | never | never | 0% | 0% | 0.5 | – | – |
| 1 HMG crew | 30 m | 0.5 s | 1.3 s | 99% | 90% | 3.8 | 1.1 s | 4.9 s |
| 2 HMG crews | 30 m | 0.3 s | 0.7 s | 100% | 94% | 3.8 | 1.2 s | 5.0 s |
| 1 HMG crew | 25 m | 0.5 s | 1.3 s | 99% | 98% | 4.5 | 5.0 s | 8.7 s |
| 1 sniper team | 60 m | never | never | 0% | 0% | 0.5 | – | – |
| 2 sniper teams | 60 m | 2.4 s | never | 67% | 0% | 2.2 | – | 1.4 s |
| 1 mortar crew | 45 m | 2.9 s | never | 65% | 0% | 2.5 | – | 1.9 s |
| Jeep | 30 m | 7.2 s | never | 46% | 0% | 1.8 | – | 1.6 s |
| Tank | 40 m | 0.6 s | never | 67% | 0% | 2.5 | – | 1.2 s |
| Bazooka team | 30 m | never | never | 0% | 0% | 1.0 | – | – |
| A player with a rifle, alone | 30 m | never | never | 0% | 0% | 0.1 | – | – |
| A player with an HMG, alone | 30 m | 0.1 s | 0.5 s | 100% | 99% | 4.5 | 4.7 s | 8.5 s |
| A player with a sniper rifle, alone | 60 m | 2.0 s | never | 33% | 0% | 1.9 | – | 0.0 s |
| 1 HMG crew, at a jeep | 30 m | 2.5 s | can’t be | 96% | – | 4.5 | – | 8.7 s |

- **Rifles never suppress anybody.** Five rifles add 0.13 a second and 0.4 fades away [W]. It would take about 16 rifles on one squad.
- One sniper hit adds exactly what is needed, not more. Two teams together suppress.
- From the top (4.5): up again after 5.0 s, free after 8.8 s [W]. An HMG reloads in 4.5 s, so its reload lets nobody up.
- At 30 m an HMG crew leaves pinned men alone, so its victims get up sooner: 1.1 s after it stops, instead of 5.0 s for men at 25 m.

### What it does

| | Suppressed (above 1) | Pinned (above 2.5) |
|---|---|---|
| The computer's men | lie down | lie down |
| So bullets, from anybody, do | **30%** of their damage instead of 60% (standing) or 50% (moving); cover counts as well | the same |
| The computer's chance to hit them | no change | no change |
| A player's bullets | must be aimed at a man on the ground, up to 55 cm high; a low wall in between stops them | the same |
| Blasts, rockets | full, but a rocket aimed at a man on the ground flies past him more easily | the same |
| Computer's men shoot | hits × 0.17; mortar and bazooka scatter × 2.5, reload at half speed | not at all; no reloading, no new targets, an HMG can't turn. Set-up time does go on |
| Computer's squad moves | × 0.8, crawling | stays where it is |
| Retreat | allowed, full 1.5 × speed, on their feet, and also at 30% | the same |
| The leader | **stays on his feet if he likes**, and is hit accordingly; pace × 0.7, spread × 1.6 | thrown to the ground (not at a set-up weapon), crawls at × 0.25, still fires and reloads. He has to get up himself afterwards |
| His escorts | as the computer's men | as the computer's men; they don't follow him |
| Orders | all | accepted, carried out once it lifts; retreat at once |
| Points | captures as usual | captures as usual |
| Healing at HQ | the HQ clears the meter | same |
| Jeep | gunner's hits × 0.17; × 0.8 speed if the computer drives | never pinned; same as suppressed |
| Tank | × 0.8 speed if the computer drives; its gun doesn't care | never pinned. Only repeated blasts get it past 1 |
| On screen | commander: SUPPRESSED under the squad (both sides) and on its card. Officer: SUPPRESSED, darker edges, men lie down | PINNED, darker still, men lie with their faces down and their hands on their helmets |

**Retreating and lying still are equally safe from bullets.** A rifle squad at 20 m did 272 damage in 5 s to men who stood still, 136 to retreating men and 136 to suppressed men [M, 100 runs]. Retreat saves the squad because it gets away, and it also halves blasts.

How long a pinned squad of five riflemen lives in the open at 25 m [M, 120 runs]: under one HMG crew the first man falls after 5.6 s and the last after 26 s; under an HMG crew and a rifle squad 4.3 s and 12 s.

### Gaps

- **An officer without a squad can't be suppressed or pinned at all**, by anything: the meter belongs to squads. One HMG at 25 m kills him in 11 s if he stands, 17 s if he crouches and 25 s if he lies down [M, 40 runs].
- Nobody can lie down in water, so men there keep the penalties of suppression, and bullets do 1.5 times the damage.
- The computer still sees and shoots at suppressed men behind a low wall, at half of the 30%. A player's bullets are stopped by the wall. If the computer lost sight of them too, suppressing a squad behind a wall would make it safe.
- The settings "Suppression from each shot" of the mortar, grenade, bazooka, tank gun and satchel charge do nothing. Blasts add the largest share that gets through of any of their damage that reaches the man or vehicle instead (`explode`).
- The comment in the rules file says bazooka and mortar crews reload at half speed. That is so only for the computer's; a suppressed player reloads as usual.

## 5. How damage is calculated

### From the trigger to the health bar

1. **Does it hit?** Computer: the dice of section 2. Player: his real line of fire. Shells and rockets: where they land.
2. **Base damage** of the weapon: three numbers, bullet, explosion and anti-armor, in any mix. **Bullet and anti-armor damage hurt only what is hit directly; explosion damage hurts everything in the radius.** A direct hit gets all three, and counts as the middle of the explosion.
   - Bullets, rockets and tank shells hit what they stop at.
   - Mortar shells, grenades, satchel charges and bombs just land. They hit whoever stands on that very spot, and vehicles whose hull is within the weapon's `reach` (satchel 3.5 m, bomb 3.3 m).
3. **Guns: distance.** Full damage up to a line, then at once 60% (not for an explosion in the mix). The computer's men never fire that far.
4. **Computer's guns: luck**, between 80% and 120% (`COMBAT.vary`). A player's bullet always does the same. There are no head shots.
5. **Bullets: how the target stands, and his cover** (the table below), whoever fired.
6. **Explosion: distance from the middle.** 100% in the middle, falling evenly to `edge` (15 or 20%) at the rim. For vehicles 1.2 m is taken off the distance.
7. **Explosion: cover** × 0.75, house × 0.6 (men only). Rockets, tank shells, grenades and satchels do nothing to somebody behind a high wall; mortar shells and bombs ignore walls.
8. **Each kind of damage** × the share of it the target lets through (`takes`), added up.
9. **Retreating × 0.5** on explosion and anti-armor damage. For bullets it is in the table.
10. Off the health. At 0 he is dead. There is no armor value and no wounded state.

> hit directly: (bullet × takes × damage received × cover + anti-armor × takes × (0.5 retreating)) × distance (1 or 0.6) × luck (0.8 to 1.2)
>
> plus, for everybody in the radius: explosion × takes × (1 − (1 − edge) × distance ÷ radius) × cover × (0.5 retreating)

**Damage received from bullets** (`RECEIVED` in rules, `received()` in `sim/stance.ts`) [R, and measured for every pair, with computer's and players' bullets]:

| The target | In the open | Low wall, sandbags, wood, beside a friendly vehicle × 0.5 | House with a roof × 0.4 | Tall grass × 0.65 |
|---|---|---|---|---|
| Standing still | **60%** | 30% | 24% | 39% |
| Moving | **50%** | 25% | 20% | 33% |
| Crouching, also on the move (players) | **45%** | 23% | 18% | 29% |
| Lying: a player's own choice, or suppressed | **30%** | 15% | 12% | 20% |
| Retreating | **30%** | 15% | 12% | 20% |

- A low wall or a row of sandbags counts only if it is **between the gun and the man**, not when he is shot at from behind, from the side or from high above. The other kinds of cover count from every side. The cover sign on an officer's screen doesn't know this: it shows a wall that is near.
- In water there is no cover and no lying down, and the share is × 1.5.
- Vehicles receive 60% standing, 50% moving, 30% retreating, on top of what their armor lets through. They get no cover.
- While a player is on his way down or up he counts as crouching. At a set-up HMG, mortar or bazooka he counts as standing.

Where: `shared/damage.ts` (the sums), and `aiFire`, `playerFire`, `impact`, `explode` and `damage` in game. How the target stands and his cover change a bullet's **damage**, never the hit chance. A supply truck makes men fire and reload 1.35 × as fast within 25 m; it doesn't change damage. Since this report its medics also give men in that circle 5 health a second, once their squad has been out of combat for 6 s. **There is no friendly fire**, except that a satchel charge and a dump hurt both sides.

### Weapons

Rates include reloading [M]. "Damage a second" is what a man standing still in the open receives: at half range for the computer, and with every shot hitting for the player.

| Weapon | Damage | Kind | Shots a second in a burst | Magazine | Reload, s | Computer fires at, m | Computer hits, close / full range | Computer: shots a second | Computer: damage a second | Player: shots a second | Player: damage a second |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Rifle | 40 | Bullet | 0.8 | 5 | 2.2 | 38 | 79% / 43% | 0.65 | 9.6 | 0.69 | 16.6 |
| Submachine gun | 14 | Bullet | 10 | 30 | 2 | 20 | 72% / 40% | 5.50 | 25.8 | 5.56 | 46.7 |
| Heavy MG | 16 | Bullet | 9 | 100 | 4.5 | 48 | 54% / 30% | 5.66 | 22.7 | 6.25 | 60.0 |
| Mounted MG | 10 | Bullet | 7 | 60 | 3 | 34 | 50% / 28% | 4.60 | 10.7 | – | – |
| Sniper rifle | 170 | Bullet | 0.5 | 5 | 3.2 | 75 | 95% / 52% | 0.43 | 32.3 | 0.44 | 44.9 |
| Mortar | 95 | Explosion | 0.3 | 1 | 3 | 14–75 | scatter | 0.18 | – | 0.30 | 28.5 |
| Bazooka | 360 | Anti-armor | 1 | 1 | 5.5 | 45 | scatter | 0.16 | – | 0.18 | 65.5 |
| Tank gun | 350 + 140 | Anti-armor + Explosion | 1 | 1 | 5 | 55 | scatter | 0.18 | – | 0.20 | 98.0 |
| Grenades | 80 | Explosion | 1.2 | 2 carried | 12 for each | – | scatter | – | – | 0.09 | 6.8 |
| Satchel charge | 1360 + 400 | Anti-armor + Explosion | – | 1 | 45 | – | scatter | – | – | – | – |

Explosions hurt everybody in reach. The damage to a man in the open who is not hit directly [W]:

| Weapon | Radius, m | In the middle | Half-way out | At the rim |
|---|---|---|---|---|
| Mortar | 5.5 | 95 | 57 | 19 |
| Grenades | 4.5 | 80 | 48 | 16 |
| Tank gun | 7 | 140 | 84 | 28 |
| Satchel charge | 7 | 400 | 230 | 60 |

A rocket has no explosion: a near miss hurts nobody. Its flash is only for show.

Airstrike: 12 bombs, each 170 explosion damage over 7.5 m and 391 anti-armor damage to vehicles whose hull is within 3.3 m. HQ guns: 46.7 bullet damage, so 28 to a man standing still, 75% to hit, every 0.45 s.

### Health and what gets through

| Unit | Men | Health each | Bullet | Explosion | Anti-armor |
|---|---|---|---|---|---|
| Riflemen | 5 | 100 | 100% | 100% | 100% |
| HMG Team | 3 | 85 | 100% | 100% | 100% |
| Mortar Team | 3 | 85 | 100% | 100% | 100% |
| Sniper Team | 2 | 75 | 100% | 100% | 100% |
| Bazooka Team | 3 | 90 | 100% | 100% | 100% |
| Jeep | 1 | 260 | 35% | 100% | 100% |
| Tank | 1 | 1200 | 3% | 10% | 100% |
| Supply truck | 1 | 700 | 30% | 80% | 100% |
| Officer without a squad | 1 | 220 | 100% | 100% | 100% |
| Lookout tower | – | 320 | 0% | 100% | 25% |
| Fuel and ammo dump | – | 220 | 30% | 100% | 22% |
| Walls, sandbags, window sills | – | 100 to 150 | 0% | 150% | 37.5% |

The two set pieces have their own shares, and so have walls: see below.

### Hits to kill

Guns: hits needed for a man standing still in the open / moving / lying, suppressed or retreating / standing behind a wall / lying behind a wall; for a vehicle standing / moving [W]:

| Weapon | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle | 5 / 5 / 9 / 9 / 17 | 4 / 5 / 8 / 8 / 15 | 4 / 4 / 7 / 7 / 13 | 4 / 5 / 8 / 8 / 15 | 10 / 11 / 19 / 19 / 37 | 31 / 38 | 1667 / 2000 | 98 / 117 |
| Submachine gun | 12 / 15 / 24 / 24 / 48 | 11 / 13 / 21 / 21 / 41 | 9 / 11 / 18 / 18 / 36 | 11 / 13 / 22 / 22 / 43 | 27 / 32 / 53 / 53 / 105 | 89 / 107 | 4762 / 5715 | 278 / 334 |
| Heavy MG | 11 / 13 / 21 / 21 / 42 | 9 / 11 / 18 / 18 / 36 | 8 / 10 / 16 / 16 / 32 | 10 / 12 / 19 / 19 / 38 | 23 / 28 / 46 / 46 / 92 | 78 / 93 | 4167 / 5000 | 244 / 292 |
| Mounted MG | 17 / 20 / 34 / 34 / 67 | 15 / 17 / 29 / 29 / 57 | 13 / 15 / 25 / 25 / 50 | 15 / 18 / 30 / 30 / 60 | 37 / 44 / 74 / 74 / 147 | 124 / 149 | 6667 / 8000 | 389 / 467 |
| Sniper rifle | 1 / 2 / 2 / 2 / 4 | 1 / 1 / 2 / 2 / 4 | 1 / 1 / 2 / 2 / 3 | 1 / 2 / 2 / 2 / 4 | 3 / 3 / 5 / 5 / 9 | 8 / 9 | 393 / 471 | 23 / 28 |

Everything else: damage of one direct hit, then the hits needed, however the target stands [W]:

| Weapon | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Mortar | 95 → 2 | 95 → 1 | 95 → 1 | 95 → 1 | 95 → 3 | 95 → 3 | 9.5 → 127 | 76 → 10 |
| Bazooka | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 4 | 360 → 2 |
| Tank gun, direct | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 364 → 4 | 462 → 2 |
| Tank gun, right beside | 140 → 1 | 140 → 1 | 140 → 1 | 140 → 1 | 140 → 2 | 140 → 2 | 14 → 86 | 112 → 7 |
| Grenades | 80 → 2 | 80 → 2 | 80 → 1 | 80 → 2 | 80 → 3 | 80 → 4 | 8 → 150 | 64 → 11 |
| Satchel charge | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1400 → 1 | 1680 → 1 |
| Airstrike bomb | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 408 → 3 | 527 → 2 |

How often a crew's rocket hits a man standing in the open [M, 237 shots each]: 59% at 15 m, 40% at 25 m, 30% at 35 m, 24% at 45 m. A whole squad in line is hardly easier: 61%, 42%, 32%, 27%

### Seconds to kill

**One** gun of the computer against one target that stands in the open and doesn't shoot back. The clock starts with the weapon ready [M, 100 runs]. "–": it won't fire at that target, or can't kill it in 200 s.

| Gun, distance | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle, 25 m | 11.2 | 8.7 | 8.7 | 9.1 | 33.7 | 66.5 | – | – |
| Submachine gun, 15 m | 3.6 | 2.9 | 2.4 | 3.0 | 13.5 | 26.3 | – | 85.7 |
| Heavy MG, 25 m | 6.2 | 5.0 | 4.4 | 5.4 | 11.3 | 24.6 | – | 81.5 |
| Mounted MG, 25 m | 10.4 | 7.9 | 6.5 | 8.7 | 33.4 | 63.3 | – | – |
| Sniper rifle, 25 m | 1.9 | 0.6 | 0.7 | 1.0 | 8.3 | 16.6 | – | 55.6 |
| Mortar, 40 m | 9.0 | 7.5 | 6.1 | 8.2 | 19.1 | 18.8 | – | – |
| Bazooka, 25 m | 8.7 | 9.2 | 8.6 | 9.2 | 10.4 | 0.6 | 19.2 | 6.8 |
| Tank gun, 25 m | 2.8 | 0.8 | 0.4 | 1.3 | 4.7 | 0.3 | 17.5 | 6.0 |

The rifleman above, in other situations [M, 40 runs]: in the open, walking to and fro, standing behind a wall, and suppressed all the time:

| Gun, distance | Standing | Moving | Behind a wall | Suppressed |
|---|---|---|---|---|
| Rifle, 25 m | 10.5 | 11.5 | 21.5 | 21.5 |
| Submachine gun, 15 m | 3.6 | 4.3 | 8.2 | 8.2 |
| Heavy MG, 25 m (suppresses him itself) | 5.9 | 6.1 | 14.4 | 6.7 |
| Mounted MG, 25 m | 10.5 | 12.7 | 23.3 | 20.1 |
| Sniper rifle, 25 m | 1.7 | 1.8 | 4.6 | 4.6 |

The same as the first table with a player who aims perfectly [M, 20 runs]:

| Gun, distance | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle, 25 m | 5.5 | 4.3 | 4.3 | 4.3 | 12.7 | 43.8 | – | 140.2 |
| Submachine gun, 15 m | 1.3 | 1.2 | 1.0 | 1.2 | 3.1 | 14.1 | – | 49.4 |
| Heavy MG, 25 m | 2.6 | 2.3 | 2.1 | 2.5 | 3.0 | 9.5 | – | 37.7 |
| Sniper rifle, 25 m | 0.7 | 0.6 | 0.6 | 0.6 | 4.6 | 16.3 | – | 49.7 |
| Mortar, 40 m | 6.5 | 5.3 | 3.9 | 6.3 | 10.5 | 10.0 | – | 33.4 |
| Bazooka, 25 m | 1.0 | 1.1 | 1.1 | 1.1 | 1.0 | 1.1 | 17.6 | 6.6 |
| Tank gun, 25 m | 0.8 | 0.9 | 0.8 | 0.9 | 0.7 | 0.8 | 15.9 | 5.9 |

A lone rifleman now dies sooner under an HMG (6 s) than under a jeep's weak gun (10 s). Before, suppression protected him so well that it was the other way round.

### Worked examples [W]

1. **Computer's rifle at a man behind sandbags, 20 m.** Hit chance 79% × 0.76 (distance) = 60%. A hit does 40 × 0.6 (standing) × 0.5 (sandbags) = 12, give or take 20%. He needs about 9 hits, so 15 shots, at 0.65 a second: about 22 s for one rifle, 5 s for five.
2. **HMG at a pinned rifleman, 25 m.** Hit chance 54% × 0.77 = 41%. A hit does 16 × 0.3 = 4.8. He needs 21 hits, so about 51 rounds: 7 s. Standing it would be 11 hits, 27 rounds: 3.5 s.
3. **Bazooka at a tank.** 360 (anti-armor) × 1 = 360 of 1200 health: 4 rockets, 3 reloads of 5.5 s, about 17 s. A tank that has lost 120 health needs only 3.
4. **Mortar shell 2 m from a man in a house.** 95 × (1 − 0.8 × 2 ÷ 5.5) = 67, × 0.6 (house) = 40.

### Walls, houses and set pieces

Walls take 1.5 × the explosion damage, falling to 20% at the rim, 0.375 × the anti-armor damage if they are hit directly, and nothing from bullets (`WALLS`). So a rocket wears down only the piece it strikes. The table shows direct hits [W].

| Thing | Health | Mortar | Grenade | Bazooka | Tank gun | Satchel | Bullets |
|---|---|---|---|---|---|---|---|
| Low wall or sandbags, each piece of about 4 m | 120 | 1 | 1 | 1 | 1 | 1 | nothing |
| House wall, each panel | 150 | 2 | 2 | 2 | 1 | 1 | nothing |
| Window sill | 100 | 1 | 1 | 1 | 1 | 1 | nothing |
| Lookout tower | 320 | 4 | 4 | 4 | 2 | 1 | nothing |
| Fuel and ammo dump | 220 | 3 | 3 | 3 | 2 | 1 | 30%, players' only: 19 rifle hits |
| Bridge | 1100 | 12 | 14 | 4 | 3 | 1 | nothing |

A bridge takes all of the explosion and anti-armor damage (`BRIDGE`). Vehicles over the water are lost with it.

A house loses its roof, and its cover, once half its walls are gone. High solid buildings and hedges never break. Everybody on a tower dies when it falls. A dump blows up with 260 damage over 13 m.

## 6. Ideas: what an officer could improve, by unit

**Riflemen, HMG (with the wider arc), sniper and bazooka are built**, with the start values below. Jeep and tank are not. The effects in the table were measured in a throw-away copy of the game, with the average scripted player as leader who still took over a soldier's body; section 3 has the results of the finished rules.

### Three lessons from trying it

- **Don't take suppression away faster.** Fading twice as fast cost riflemen wins: 89% down to 71% against an HMG, 93% down to 82% in a two-squad fight (250 runs each). They lost the protection and stood up into the next burst. Suppression protects much less now, so this may no longer hold.
- **Better aim for suppressed escorts does little alone**, because under an HMG they are mostly pinned and don't fire at all.
- **Halving a player's mortar scatter does almost nothing** (+3 to 4% damage), because his own aiming error is larger. (It has none any more.)

### The table

| Squad | Main bonus | Number it touches | Start value | Measured or worked-out effect | Build | Risk |
|---|---|---|---|---|---|---|
| **Riflemen** | *Steady men:* escorts keep firing while pinned, and aim better when suppressed | pinned rule in `updateSoldierAI`; `PINNED.aim` | pinned men fire; aim 0.2 → 0.4 | Two squads (one led) facing HMG + riflemen at 32 m: wins 93% → 98%, men left 5.2 → 6.5, fight 31 → 21 s, leader killed 11% → 2% [M, 250]. No change against rifles alone or in a lone charge on an HMG with riflemen | **Easy**, server only | Low. The HMG still stops movement. Pinned men who fire need a pose for it |
| **HMG** | *Quick crew:* sets up and packs up faster | fixed 1.4 s in `stepControl` | 0.8 s | Turning to a flank: 3.4 → 2.2 s [W]. Rifle squad from the side at 32 m: wins 41% → 67% [M, 200] | Medium: `stepControl` | Medium: flanking is the answer to an HMG |
| **Mortar** | *Flat shot:* shells fly faster | flight time in `fireShell` | × 0.6 | Damage to a walking squad: +13% at 30 m, +22% at 50 m, +28% at 70 m [M, 40]. Standing men: no change | **Easy**, server only | Low. Less time to run |
| **Jeep** | *Steady driver:* gunner has no penalty on the move | `COMBAT.fromMovingVehicle` | 0.75 → 1 | +33% hits while driving [W]. It still loses to a rifle squad at 25 m [M, 100] | **Easy**, server only | Very low |
| **Sniper** | *Hard to spot:* the computer hits the leader less often | `PLAYER.hit` for a sniper | 0.7 → 0.45 | v rifle squad: wins 51% → 65%; v sniper: 48% → 58% [M, 100, so ±10 points] | **Easy**, server only | Medium: useless against human enemies, whose bullets are real |
| **Bazooka** | *Loader:* faster reload | `WEAP.bazooka.reload` for the leader | 5.5 → 3.9 s | Kills a tank in 13.2 instead of 17.9 s; with two rifle squads, 6.9 → 7.8 men survive [M, 100] | Medium: `stepControl` | Medium: tanks get weaker; check the tank's price |
| **Tank** | *Crew repairs:* mends sooner and faster | `REPAIR` | after 8 → 4 s, 14 → 21 a second | 400 health back in 23 instead of 37 s [W] | **Easy**, server only | Low: nothing changes during a fight |

Small extras, only if a bonus feels thin: HMG arc 24° → 32° (wins against a squad coming from 35° to the side 92% → 100% [M, 200]; the arc on screen must match); sniper shots 1.4 × as fast (51% → 73% against riflemen [M, 100]).

**About building.** `stepControl` runs on the server and in the page, and both must get the same answer, or the player's screen jerks. The page is **already told** whether he leads and which type of squad (`SelfInfo.sq`), so no new information has to be sent. It needs one more argument in two places, and a new `PROTOCOL` number, so that old open pages reload. All start values should go into `shared/config` and `shared/tuning.ts`, so you can change them in the stat editor.

### Something bigger than any bonus: the officer's body

**Built: he keeps his body and his 220 health, and is an extra man.** Before, leading cost him 120 health (220 → 100, or 75 with snipers) and took one gun off the field. In the test, letting the leader **keep his 220 health** raised riflemen v riflemen from 76% to 96% [M, 250]. That is stronger than every bonus above.

### Keeping it fair for the computer's side

- **Yes, the officer's own strength already counts.** He is free, comes back in 6 s, and alone he beats a whole rifle squad at 25 m in about one fight in three. The computer has nothing like it. The balance for this is the difficulty setting, which changes its income (0.85, 1.2 or 1.6 ×).
- The bonuses should therefore stay modest and lift penalties, not add damage. The table's start values are near the upper end.
- **People against the computer:** change nothing at first. If people then win too often on Normal, give the computer's side the same bonuses on **as many squads as enemy officers are leading** at that moment ("sergeants"). That needs no new rules for the player and scales by itself.
- **People on both sides with different numbers of officers:** the same rule for the side with fewer.
- **Matches without officers** stay exactly as they are, so the existing balance tests still hold.
- These tests are single fights. No test here shows what a bonus does to a whole match with people.

### Recommendation

1. **Riflemen first.** It fits your aim best (an officer steadies his men under fire), it is the most common squad, it is server only, and the test shows a clear but not wild gain.
2. Then **jeep, mortar and tank**: small, server only, low risk. Three more squads feel different for little work.
3. Then **bazooka and HMG** together, as both need `stepControl`.
4. **Sniper** last, once you have decided about officers' health.

## 7. Odd things and questions for you

1. **HMG crews let go of pinned men beyond 27.7 m** (already in [unit-ranges.md](unit-ranges.md)). The effect is large: against one attacking rifle squad, an unled HMG had no result after 90 s in 100 of 100 runs. With the new damage table it wins 98% within three minutes [M]. *Keep it as a "holds but doesn't kill" weapon?*
2. ~~Riflemen do better with the officer beside them than leading them.~~ No longer so (section 3).
3. **Rifles can't suppress.** Their setting (0.04) is far below what fades away. *Should several squads firing together suppress?* At 0.15 a shot one full squad would need about 11 s to do it [W].
4. **An officer alone can't be suppressed.** *Intended?*
5. **Led squads can't retreat**, not even when pinned. *Should the leader be able to order it?*
6. **Set-up time in the stat editor counts only for the computer.** A player always needs 1.4 s (0.8 s for the leader of an HMG team, which is a setting), so a bazooka is slower to set up for him than for the crew (1.2 s).
7. **Settings that do nothing:** suppression of all blast weapons (section 4); "share of spread when aiming" for the HMG, bazooka and tank gun; spread, recoil and "fully automatic" of the jeep's MG, which no player fires; recoil at today's values.
8. **The heavy MG is slower than its setting.** It says 9 rounds a second. A crew fires 7.6 and a player 8.6 during a belt, because the game counts in steps of 1/30 and 1/60 s [M, W].
9. **A near miss by a player** counts only where the bullet lands, not where it passes. Firing just over men's heads does nothing if there is open field behind them. HMGs too.
10. **Suppression doesn't affect a player who drives**, but slows the computer's vehicles.
11. **The computer's bullets can't damage a dump**; only a player's can.

## How this was checked

Every formula was read in the code. Hit chances, rates of fire, seconds to kill, suppression times, scatter, speeds and fights were then run with the game's own rules at 30 steps a second, with different random seeds and without a commander. The bonuses were tried in a copy that gave exactly the same results as the game while they were off. Not tested: hills, houses and water in fights, whole matches, and real people.
