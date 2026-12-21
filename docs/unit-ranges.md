# How far every unit shoots and sees

This page is written by `npm run ranges` from the numbers in `shared/config`. Don’t edit it: change the config and run that again.

![Every unit from above, to one scale, with circles for the distance at which it opens fire, how far it sees, and where its bullets lose damage](unit-ranges.svg)

The same picture as a [PNG](unit-ranges.png).

| Unit | Weapon | Opens fire at | Not closer than | Sees | Full damage up to | Damage left | Blast |
|---|---|---|---|---|---|---|---|
| Officer | Submachine gun | 20 m |  | 45 m | 32 m | 60% from 32 m |  |
|  | Grenades, thrown | 28.6 m |  | 45 m |  |  | 4.5 m, 20% at the edge |
| Riflemen | Rifle | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |
| HMG Team | Heavy MG | 48 m |  | 45 m | 76.8 m | 60% from 76.8 m |  |
|  | Rifle (escort) | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |
| Mortar Team | Mortar | 75 m | 14 m | 45 m |  |  | 5.5 m, 20% at the edge |
|  | Rifle (escort) | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |
| Jeep | Mounted MG | 34 m |  | 45 m | 54.4 m | 60% from 54.4 m |  |
| Sniper Team | Sniper rifle | 75 m |  | 70 m | 120 m | 60% from 120 m |  |
|  | Rifle (escort) | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |
| Bazooka Team | Bazooka | 45 m |  | 45 m |  |  | 2.5 m, 20% at the edge |
|  | Rifle (escort) | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |
| Tank | Tank gun | 55 m |  | 45 m |  |  | 7 m, 20% at the edge |
| Lookout tower | Sniper rifle | 75 m |  | 70 m | 120 m | 60% from 120 m |  |
|  | Rifle (escort) | 38 m |  | 45 m | 60.8 m | 60% from 60.8 m |  |

- **Opens fire at** is for the computer’s men. A player can shoot at any distance; bullets fly up to 150 m. The officer’s number counts only while no player is moving him.
- **Sees** is how far a man uncovers the map for his commander. Hills, walls and tall grass shorten it. A player on the ground sees whatever isn’t hidden, up to 210 m.
- An officer has 220 health; his grenades do 80 damage in the middle of the blast.
- The men on a **lookout tower** have the ranges of any sniper team. Standing 6 m up they also see and shoot over walls, and the computer’s shots from up there hit 0.7 times as often.

## Odd things in these numbers

None of these has been changed. They are here to decide about.

- **Bullet damage drops in one step, not gradually.** Full damage up to a line, and past it at once 60%: submachine gun at 32 m, rifle at 60.8 m, heavy MG at 76.8 m, mounted MG at 54.4 m, sniper rifle at 120 m. The config has the same distance for `fallFrom` and `fallTo`.
- **The computer’s men never reach that line.** They open fire only within range, and the line is further out (submachine gun 1.6×, rifle 1.6×, heavy MG 1.6×, mounted MG 1.6×, sniper rifle 1.6× the range). So falloff only counts for players, whose bullets fly up to 150 m whatever the weapon’s range.
- **Some shoot further than they see.** HMG Team: 48 m against 45 m, Sniper Team: 75 m against 70 m, Tank: 55 m against 45 m. A man looks for targets as far as his weapon reaches, while his sight only decides what his side knows. So they shoot at enemies that their own commander can’t see on the map, unless somebody else is closer.
- **A mortar team can’t use its range alone.** It reaches 75 m, but only shells what its side can see, and its own men see 45 m. Beyond that somebody else has to look: a sniper sees 70 m.
- **A mortar team ordered to attack walks closer than it needs to.** It goes on to 44 m before it stops, and it can’t fire while it walks, though it reaches 75 m. At that distance its own men can see the target, but it stops there even if somebody else is already watching. The game works with a fixed 55 m here (`updateSquad` in `sim/game.ts`) instead of the range in the config.
- **A heavy MG lets go of pinned men beyond 27.7 m.** To move on to those still coming, a crew multiplies the square of the distance to a pinned squad by three, and compares that with the square of its range (48 m). A pinned squad further than 27.7 m then counts as out of range altogether, even if it is the only target, unless the crew was ordered to attack it. The squad gets up again once its suppression has sunk from at most 4.5 to 2.5, 5 s later. Changing this would make heavy MGs much stronger, so it is left as it is.
- **Escorts that stay silent.** A squad ordered to attack stops at 80% of its main weapon’s range: HMG Team at 38.4 m, Sniper Team at 60 m. The rifles beside it only reach 38 m, so they take little or no part.
- **A tank fires first at a bazooka team.** It opens fire at 55 m, the bazooka at 45 m: the team has to cross 10 m under fire, or wait round a corner.
- **Riflemen outrange a jeep.** Its gun opens fire at 34 m, their rifles at 38 m.
- **The grenade’s `range` in the config (30 m) does nothing.** How far one flies follows from the throwing speed and gravity in `GRENADE`: at most 28.6 m on level ground, which is less. Smoke canisters fly the same way.
