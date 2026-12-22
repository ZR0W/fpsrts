# Combat report: squad penalties, suppression, damage, and what an officer could improve

Nothing in the game was changed for this report. It describes the game as it was just before the supply truck's medics were added (commit be026f7), so line numbers in `sim/game.ts` may be a few lines off.

**Since **Since then every weapon has got three damage numbers** (bullet, explosion, anti-armor) in place of one with a type; section 5, target choice and the blast rows of section 4 have been brought up to date with that, the fights in section 3 have not been run again. Officers now join a squad as an extra man with their own health, and four of the ideas in section 6 are built: riflemen, HMG, sniper and bazooka. Sections 3 and 6 are up to date on that. The other sections still describe the game before it, where a leader took over one of the squad's men and gave no bonus.

**How to read the numbers.** **[R]** = read from the code. **[W]** = worked out from those numbers. **[M]** = measured by running the real game rules without graphics, with the number of runs. All tests used flat, open ground. *Computer's men* means everybody whom no player controls, on both sides. *Escorts* are the computer's men in a squad led by a player. File names stand in brackets: `game` is `sim/game.ts`, `control` is `shared/control.ts`, `rules`, `weapons`, `units` and `setpieces` are in `shared/config/`. Ranges and sight are in [unit-ranges.md](unit-ranges.md) and are not repeated here.

**Changed since: the mortar.** Crews now start wide and range in, and an officer's shells land exactly where he aims. Section 2 has the new numbers for that. Fights and times to kill with a mortar in the other tables were measured before the change.

## 1. Short answer

- **When this was measured, an officer gave a squad no bonus.** What he added was his own aim, and the computer hits him 30% less often. What he took away: the squad can't retreat, takes no orders, and he gave up his own 220-health body. He now keeps his body, and gives a bonus (section 3).
- **His own aim is worth a lot.** A computer's rifle does 11 damage a second at half range, a player's up to 28. One rifle squad against its equal at 30 m won 55% unled and 76% with an average scripted player in it [M, 250 runs].
- **But next to riflemen he was worth more than as their leader** (no longer so). The same player beside the unled squad, with his own 220 health and submachine gun, won 100%. Snipers gain nothing from an average leader either. An HMG, a tank and a mortar do gain from being led.
- **The computer's men miss because of a dice roll; a player's bullets are real.** So accuracy bonuses only help escorts. Suppression costs a computer's man 80% of his hits and a player with a rifle or sniper rifle almost none.
- **Only the heavy MG pins**, in 1.3 s. Mortar and tank shells suppress for a second or two at a time. Three rifle squads firing at one squad together never even suppress it.
- **Suppression also protects.** Men who hug the ground take about a quarter of the normal bullet damage. A bonus that shakes suppression off faster made led squads *lose more often* in tests.
- **Damage is simple:** each of a weapon's three damage numbers × what the target's type lets through × cover, distance or suppression. Bullets do 3% to a tank, 35% to a jeep.
- **Build first:** riflemen whose escorts keep firing while pinned. It runs on the server only.

## 2. Squad penalties

### Two ways of shooting

- **The computer's men roll against a hit chance** for each bullet (`aiFire`, game:370). If the roll succeeds, the bullet hits, whatever is in between by then. The penalties below are multiplied together.
- **A player's bullet is a straight line** with a small random spread (`playerFire`, game:437). It hits what it meets. No hit chance, no dice, and no penalty for cover, except the wall that is really in the way.
- **Rockets, tank shells and mortar shells** fly for real for both. The penalty is how far off they land.

So an officer's bonus must be done twice if it should count for both: on the hit chance (escorts) and on spread, scatter or reload (his own weapon).

### Accuracy of the computer's men

Close-up hit chance: rifle 55%, submachine gun 50%, heavy MG 38%, jeep's MG 35%, sniper 80%. It falls evenly to 55% of that at full range (`acc`, `accFar`, weapons:22–41) [R]. Then:

| Penalty | × | Who suffers | Config name | Where |
|---|---|---|---|---|
| Target is moving | 0.85 | all bullets, also at vehicles | `COMBAT.atMoving` | game:373 |
| Target in cover (wall, sandbags, tall grass, wood, within 4 m of a friendly vehicle) | 0.6 | bullets at men | `COVER.hit` | game:371 |
| Target in a house that still has its roof | 0.45 | bullets at men | `COVER.houseHit` | game:371 |
| Target is suppressed | 0.6 | bullets at men, not in water, not retreating | `PINNED.hit` | game:375 |
| **Shooter is suppressed** | **0.2** | bullets, also the jeep's gun | `PINNED.aim` | game:374 |
| Shooter is a moving vehicle | 0.75 | jeep | `COMBAT.fromMovingVehicle` | game:372 |
| Shooter stands on a tower | 0.7 | tower crew | `TOWER.aim` | game:372 |
| Target is a player (on foot or driving) | 0.7 | bullets | `PLAYER.hit` | game:375 |
| Target is a player who crouches | 0.75 more | bullets | `CROUCH.hit` | game:375 |
| Target is a vehicle | 1.25 | bullets (easier to hit) | `COMBAT.atVehicle` | game:371 |
| Target stands in water | 1.5, and no cover | bullets | `WADE.hit` | game:375 |

**Men on foot shoot as well walking as standing.** There is no penalty for it, only for a moving jeep.

Real chance to hit for each shot of the computer's men [W; sixteen open, moving and suppressed cases checked with 4000 shots each, all within 2 points]:

| Weapon | Distance | Open, standing | Moving | In cover | In a house | Suppressed target | **Shooter suppressed** | A player | Vehicle |
|---|---|---|---|---|---|---|---|---|---|
| Rifle | 10 m | 48% | 41% | 29% | 22% | 29% | 10% | 34% | 61% |
| Rifle | 20 m | 42% | 36% | 25% | 19% | 25% | 8% | 29% | 52% |
| Rifle | 38 m | 30% | 26% | 18% | 14% | 18% | 6% | 21% | 38% |
| Submachine gun | 10 m | 39% | 33% | 23% | 17% | 23% | 8% | 27% | 48% |
| Submachine gun | 20 m | 28% | 23% | 17% | 12% | 17% | 6% | 19% | 34% |
| Heavy MG | 10 m | 34% | 29% | 21% | 15% | 21% | 7% | 24% | 43% |
| Heavy MG | 30 m | 27% | 23% | 16% | 12% | 16% | 5% | 19% | 34% |
| Heavy MG | 48 m | 21% | 18% | 13% | 9% | 13% | 4% | 15% | 26% |
| Mounted MG | 10 m | 30% | 26% | 18% | 14% | 18% | 6% | 21% | 38% |
| Mounted MG | 20 m | 26% | 22% | 15% | 12% | 15% | 5% | 18% | 32% |
| Mounted MG | 34 m | 19% | 16% | 12% | 9% | 12% | 4% | 13% | 24% |
| Sniper rifle | 20 m | 70% | 60% | 42% | 32% | 42% | 14% | 49% | 88% |
| Sniper rifle | 48 m | 57% | 48% | 34% | 26% | 34% | 11% | 40% | 71% |
| Sniper rifle | 75 m | 44% | 37% | 26% | 20% | 26% | 9% | 31% | 55% |

### A player's own aim

| Penalty | Value | Config name | Where |
|---|---|---|---|
| Aiming down the sight | spread × 0.3, sniper × 0.01; walking speed × 0.55 | `adsSpread`, `PLAYER.aimSpeed` | control:116, :44 |
| Moving | spread × 1.8 | `PLAYER.moveSpread` | control:116 |
| Suppressed or pinned | spread × 1.6 | `PLAYER.suppSpread` | control:116 |
| Recoil | the sight is back before the next shot with every weapon, so it changes nothing | `kick` | control:71 |
| Getting down or up | 0.2 s without firing | `CROUCH.time` | control:43 |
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
| Rocket and tank shell scatter | up to 0.3 m + 2.5% to either side: 1.05 m at 30 m | tiny; his aim | game:366 |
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
| Pinned | 0 squad, 0.35 player | men only | `STUCK.crawl` |
| Uphill | loses 1.8% for each 1% of slope, never below 0.35 | everybody | `SLOPE` |
| Tall grass and woods / sand | 0.8 / 0.65 men; 0.6 / 0.5 vehicles | everybody | `GROUND` |
| Road | 1.15 men, 1.3 vehicles (a bonus) | everybody | `GROUND` |
| Water | 0.4 to 0.6 by depth | men | `shared/world.ts`:262 |
| A man trails by more than 4 m / 9 m | the squad slows down / waits up to 6 s | unled | game:492–494 |
| Crouching | 0.5 | player | `CROUCH.speed` |
| Retreating | 1.5 (a bonus) | unled only | `SQUAD.retreat` |

### Keeping together

- **Unled:** men stand in a line 2.3 m apart, 4.8 m between two riflemen on average. The last man trails by about 2 m.
- **Led:** escorts stay where they are until the leader is more than **14 m** away (`FOLLOW_R`), then run to a ring 4.5 to 7 m around where he is. So they trail 14 m when he walks, and up to 20 m behind a sprinting HMG leader [M].
- After following, they stand 7.7 m apart. One mortar shell then does **about half the damage**: 94 instead of 186 for riflemen, 92 instead of 172 for an HMG team [M, 300 shells each]. This is a real, hidden advantage of leading.

### Which penalties really hurt which squad

| Squad | Hurts most | How much |
|---|---|---|
| Riflemen (5 × 100 health) | Being pinned: no shot, no step. Then low accuracy at range | Pinned 90% of the time under one HMG at 30 m. 30% to hit at 38 m, 6% when suppressed |
| HMG (3 × 85) | The narrow arc and the slow turn | 4.6 s without fire when flanked |
| Mortar (3 × 85) | Flight time against moving men; blind without a spotter beyond 45 m | 10 times less damage to walkers |
| Jeep (260) | Its gun is weak and worse on the move; bullets still hurt it | 26% to hit at 20 m, 19% driving, 5% when suppressed |
| Sniper (2 × 75) | Two fragile men. One gun, 2 s between shots | A sniper bullet kills either man at once |
| Bazooka (3 × 90) | 5.5 s reload with 4 rockets needed for a tank | 17 s on one tank |
| Tank (1200) | One shell every 5 s; slow repair | 400 health takes 37 s to mend, of which 8 s waiting |

## 3. What an officer changes today

**Joining (E, within 4.5 m, `sim/lead.ts`).** He is **one man more**, standing where he is, with **his own body and health** (220 at most). He takes the special weapon with its rounds, reload and set-up; the soldier who had it carries a rifle. With riflemen he has a rifle and his submachine gun. The rest of his own gear waits until he leaves. A gun more than 3 m away has to be set up again. A second officer is one more rifleman, without a bonus. A retreating squad can't be joined.

| | Led by a player | Unled |
|---|---|---|
| Orders | none; the commander can't move it, even to safety | all |
| Retreat (1.5 × speed, half damage) | **impossible**, also when pinned. He must leave first | yes |
| Main weapon | the player's real aim | dice |
| Being hit by the computer's bullets | leader × 0.7, **with snipers × 0.45**, escorts as usual. A jeep or tank he drives also × 0.7 | as usual |
| Escorts' accuracy, damage, health, reload | the same, but **suppressed riflemen hit × 0.4** | the same, suppressed × 0.2 |
| Escorts' targets | they choose their own, nearest first | same |
| Do escorts shoot while walking? | Yes, as often and as well as standing: 21 shots in 8 s both ways [M, 40 runs] | yes |
| Cover | **escorts step into cover** within about 6 m once in a fight (game:562) | never look for it in a fight; only the computer commander picks spots in cover for support teams |
| Spread out | 7.7 m after following | 2.4 to 4.8 m |
| Speed | leader 3.2 m/s, sprint 4.3; HMG and mortar teams gain most | 2.7 (HMG, mortar), 3.0 (bazooka), 3.2 |
| Suppression | shared by the whole squad, leader too. Same limits, same fading | same |
| Pinned | escorts lie still and silent, but **riflemen keep firing**; the leader crawls and can still fire | nobody moves or fires |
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

**Now,** with his own body and the bonuses, against how it was. The scripted "average" player described below, 250 runs each (random error up to ±6 points):

| Fight | Unled | Led before | Led now | Beside the squad | Leader killed, before → now |
|---|---|---|---|---|---|
| Riflemen v riflemen, 30 m | 55% | 76% | 100% | 100% | 67% → 5% |
| Two rifle squads, one led, v HMG + riflemen, 32 m | 1% | 93% | 100% | 5% | 11% → 0% |
| Sniper v rifle squad from 72 m | 70% | 49% | 100% | 82% | 81% → 6% |
| Sniper v sniper, 65 m | 43% | 50% | 93% | 51% | 89% → 42% |
| HMG v rifle squad from the side, 32 m | – | 40% | 100% | – | 62% → 0% |

Most of this comes from the extra man and his 220 health, not from the bonuses. Without its bonus the sniper leader still wins 96% and 89%, and the HMG leader still wins 100%. Even a leader who does nothing now wins 97% with riflemen, where it was 46%.

**Before,** as measured for this report:

A scripted player is not a human. "Average" needs 0.6 s for a new target and has an aim that wobbles by about 40 cm at 30 m; "good" 0.35 s and 18 cm. He stands still, uses the squad's weapon and never uses cover, so real players will differ. 100 runs each (random error up to ±10 points).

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
| Computer's bullets hit them | × 0.6 | × 0.6 |
| Bullet damage, from anybody | × 0.4 | × 0.4 |
| Together, from the computer | **24% of normal** | 24% |
| Blasts, rockets | full | full |
| Computer's men shoot | hits × 0.2; mortar and bazooka scatter × 2.5, reload at half speed | not at all; no reloading, no new targets, an HMG can't turn. Set-up time does go on |
| Computer's squad moves | × 0.8 | stays where it is |
| Retreat | allowed, full 1.5 × speed | allowed, full speed |
| The leader | pace × 0.7, spread × 1.6 | crawls at × 0.35 (1.5 m/s sprinting [M]), still fires and reloads |
| His escorts | as the computer's men | as the computer's men; they don't follow him |
| Orders | all | accepted, carried out once it lifts; retreat at once |
| Points | captures as usual | captures as usual |
| Healing at HQ | the HQ clears the meter | same |
| Jeep | gunner's hits × 0.2; × 0.8 speed if the computer drives | never pinned; same as suppressed |
| Tank | × 0.8 speed if the computer drives; its gun doesn't care | never pinned. Only repeated blasts get it past 1 |
| On screen | commander: SUPPRESSED under the squad (both sides) and on its card. Officer: SUPPRESSED, darker edges, men lie down | PINNED, darker still, men curl up |

**Retreating is not safer than lying still.** It drops the protection of suppression and halves all damage instead. A rifle squad at 20 m did 284 damage in 5 s to free men, 163 to retreating men and 81 to suppressed men [M, 100 runs]. Retreat saves the squad because it gets away, and it also halves blasts.

### Gaps

- **An officer without a squad can't be suppressed or pinned at all**, by anything: the meter belongs to squads. He pays for it: one HMG kills him (220 health) at 25 m in 9.8 s and a lone rifleman (100 health) in 11.1 s, because the rifleman gets the protection [M, 100 runs].
- Anyone standing in water gets no protection from suppression, but keeps its penalties.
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
5. **Explosion: distance from the middle.** 100% in the middle, falling evenly to `edge` (15 or 20%) at the rim. For vehicles 1.2 m is taken off the distance.
6. **Explosion: cover** × 0.75, house × 0.6 (men only). Rockets, tank shells, grenades and satchels do nothing to somebody behind a high wall; mortar shells and bombs ignore walls.
7. **Each kind of damage** × the share of it the target lets through (`takes`), added up.
8. **Retreating × 0.5** (everything), *or else* **suppressed × 0.4** (the bullet part only, not in water).
9. Off the health. At 0 he is dead. There is no armor value and no wounded state.

> hit directly: (bullet × takes × (0.4 suppressed) + anti-armor × takes) × distance (1 or 0.6) × luck (0.8 to 1.2)
>
> plus, for everybody in the radius: explosion × takes × (1 − (1 − edge) × distance ÷ radius) × cover
>
> all of it × 0.5 for a retreating squad

Where: `shared/damage.ts` (the sums), and `aiFire`, `playerFire`, `impact`, `explode` and `damage` in game. Cover and crouching change a bullet's **hit chance**, never its damage. A supply truck makes men fire and reload 1.35 × as fast within 25 m; it doesn't change damage. Since this report its medics also give men in that circle 5 health a second, once their squad has been out of combat for 6 s. **There is no friendly fire**, except that a satchel charge hurts its owner and a dump hurts both sides.

### Weapons

Rates include reloading [M]. "Damage a second" counts a standing man in the open at half range for the computer, and every shot hitting for the player.

| Weapon | Damage | Kind | Shots a second in a burst | Magazine | Reload, s | Computer fires at, m | Computer hits, close / full range | Computer: shots a second | Computer: damage a second | Player: shots a second | Player: damage a second |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Rifle | 40 | Bullet | 0.8 | 5 | 2.2 | 38 | 55% / 30% | 0.65 | 11.1 | 0.69 | 27.7 |
| Submachine gun | 14 | Bullet | 10 | 30 | 2 | 20 | 50% / 28% | 5.50 | 29.8 | 5.56 | 77.8 |
| Heavy MG | 16 | Bullet | 9 | 100 | 4.5 | 48 | 38% / 21% | 5.66 | 26.7 | 6.25 | 99.9 |
| Mounted MG | 10 | Bullet | 7 | 60 | 3 | 34 | 35% / 19% | 4.60 | 12.5 | – | – |
| Sniper rifle | 170 | Bullet | 0.5 | 5 | 3.2 | 75 | 80% / 44% | 0.43 | 45.3 | 0.44 | 75.4 |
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

Airstrike: 12 bombs, each 170 explosion damage over 7.5 m and 391 anti-armor damage to vehicles whose hull is within 3.3 m. HQ guns: 28 damage, 75% to hit, every 0.45 s.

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

Damage of one direct hit, then the hits needed; after the slash, when the target is suppressed [W]:

| Weapon | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle | 40 → 3 / 7 | 40 → 3 / 6 | 40 → 2 / 5 | 40 → 3 / 6 | 40 → 6 | 14 → 19 | 1.2 → 1000 | 12 → 59 |
| Submachine gun | 14 → 8 / 18 | 14 → 7 / 16 | 14 → 6 / 14 | 14 → 7 / 17 | 14 → 16 | 4.9 → 54 | 0.42 → 2858 | 4.2 → 167 |
| Heavy MG | 16 → 7 / 16 | 16 → 6 / 14 | 16 → 5 / 12 | 16 → 6 / 15 | 16 → 14 | 5.6 → 47 | 0.48 → 2500 | 4.8 → 146 |
| Mounted MG | 10 → 10 / 25 | 10 → 9 / 22 | 10 → 8 / 19 | 10 → 9 / 23 | 10 → 22 | 3.5 → 75 | 0.3 → 4000 | 3 → 234 |
| Sniper rifle | 170 → 1 / 2 | 170 → 1 / 2 | 170 → 1 / 2 | 170 → 1 / 2 | 170 → 2 | 59.5 → 5 | 5.1 → 236 | 51 → 14 |
| Mortar | 95 → 2 | 95 → 1 | 95 → 1 | 95 → 1 | 95 → 3 | 95 → 3 | 9.5 → 127 | 76 → 10 |
| Bazooka | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 1 | 360 → 4 | 360 → 2 |
| Tank gun, direct | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 490 → 1 | 364 → 4 | 462 → 2 |
| Tank gun, right beside | 140 → 1 | 140 → 1 | 140 → 1 | 140 → 1 | 140 → 2 | 140 → 2 | 14 → 86 | 112 → 7 |
| Grenades | 80 → 2 | 80 → 2 | 80 → 1 | 80 → 2 | 80 → 3 | 80 → 4 | 8 → 150 | 64 → 11 |
| Satchel charge | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1760 → 1 | 1400 → 1 | 1680 → 1 |
| Airstrike bomb | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 561 → 1 | 408 → 3 | 527 → 2 |

How often a crew's rocket hits a man standing in the open [M, 237 shots each]: 59% at 15 m, 40% at 25 m, 30% at 35 m, 24% at 45 m. A whole squad in line is hardly easier: 61%, 42%, 32%, 27%

### Seconds to kill

**One** gun of the computer against one target that stands in the open and doesn't shoot back. The clock starts with the weapon ready [M, 100 runs]. "–": it won't fire at that target, or can't kill it in 400 s.

| Gun, distance | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle, 25 m | 10.6 | 8.5 | 7.3 | 9.3 | 32.6 | 64.0 | – | 183.2 |
| Submachine gun, 15 m | 3.1 | 2.7 | 2.2 | 2.8 | 12.0 | 22.8 | – | 73.8 |
| Heavy MG, 25 m | 11.1 | 9.0 | 7.1 | 10.0 | 9.8 | 21.7 | – | 69.6 |
| Mounted MG, 25 m | 9.0 | 7.1 | 6.5 | 7.6 | 28.3 | 53.9 | – | 172.4 |
| Sniper rifle, 25 m | 1.0 | 0.8 | 1.2 | 0.8 | 7.0 | 11.0 | – | 37.1 |
| Mortar, 40 m | 9.0 | 7.5 | 6.1 | 8.2 | 19.1 | 18.8 | – | – |
| Bazooka, 25 m | 8.7 | 9.2 | 8.6 | 9.2 | 10.4 | 0.6 | 19.2 | 6.8 |
| Tank gun, 25 m | 2.8 | 0.8 | 0.4 | 1.3 | 4.7 | 0.3 | 17.5 | 6.0 |

The same with a player who aims perfectly [M, 30 runs]:

| Gun, distance | Riflemen | HMG | Sniper | Bazooka | Officer alone | Jeep | Tank | Supply truck |
|---|---|---|---|---|---|---|---|---|
| Rifle, 25 m | 2.5 | 2.5 | 1.3 | 2.5 | 7.2 | 25.4 | – | 83.2 |
| Submachine gun, 15 m | 0.9 | 0.7 | 0.6 | 0.7 | 1.8 | 8.1 | – | 28.9 |
| Heavy MG, 25 m | 1.4 | 1.2 | 1.0 | 1.3 | 1.5 | 5.4 | 397.2 | 21.3 |
| Sniper rifle, 25 m | 1.3 | 1.1 | 1.1 | 1.1 | 3.1 | 8.4 | – | 28.6 |
| Mortar, 40 m | 6.1 | 4.9 | 3.5 | 5.5 | 9.9 | 9.5 | – | 32.9 |
| Bazooka, 25 m | 0.6 | 0.6 | 0.6 | 0.6 | 0.6 | 0.6 | 17.1 | 6.1 |
| Tank gun, 25 m | 0.3 | 0.3 | 0.3 | 0.3 | 0.3 | 0.3 | 15.4 | 5.3 |

A lone rifleman lives longer under an HMG (11 s) than under a jeep's weak gun (9 s), because only the HMG's victim is suppressed so quickly.

### Worked examples [W]

1. **Computer's rifle at a man behind sandbags, 20 m.** Hit chance 55% × 0.76 (distance) = 42%, × 0.6 (cover) = 25%. A hit does 32 to 48. He needs 3 hits, so 12 shots, at 0.65 a second: about 18 s for one rifle, 4 s for five.
2. **HMG at a pinned rifleman, 25 m.** Hit chance 38% × 0.77 × 0.6 = 17%. A hit does 16 × 0.4 = 6.4. He needs 16 hits, so about 90 rounds: 12 s. Not pinned it would be 7 hits at 29%, 24 rounds: 3 s.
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

A house loses its roof, and its cover, once half its walls are gone. High solid buildings and hedges never break. Everybody on a tower dies when it falls. A dump blows up with 260 damage over 13 m.

## 6. Ideas: what an officer could improve, by unit

**Riflemen, HMG (with the wider arc), sniper and bazooka are built**, with the start values below. Jeep and tank are not. The effects in the table were measured in a throw-away copy of the game, with the average scripted player as leader who still took over a soldier's body; section 3 has the results of the finished rules.

### Three lessons from trying it

- **Don't take suppression away faster.** Fading twice as fast cost riflemen wins: 89% down to 71% against an HMG, 93% down to 82% in a two-squad fight (250 runs each). They lose the protection and stand up into the next burst.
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

1. **HMG crews let go of pinned men beyond 27.7 m** (already in [unit-ranges.md](unit-ranges.md)). The effect is large: against one attacking rifle squad, an unled HMG had no result after 90 s in 100 of 100 runs. *Keep it as a "holds but doesn't kill" weapon?*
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
