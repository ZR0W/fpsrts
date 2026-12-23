# How far every unit shoots and sees

This page is written by `npm run ranges` from the numbers in `shared/config`. Don’t edit it: change the config and run that again.

![Every unit from above, to one scale, with circles for the distance at which it opens fire, how far it sees, and where its bullets lose damage](unit-ranges.svg)

The same picture as a [PNG](unit-ranges.png).

| Unit | Weapon | Opens fire at | Not closer than | Sees | Full damage up to | Damage left | Vanishes after | Blast |
|---|---|---|---|---|---|---|---|---|
| Officer | Revolver | 18 m |  | 36 m | 10 m | 25% from 30 m | 45 m |  |
|  | Grenades, thrown | 28.6 m |  | 36 m |  |  |  | 4.5 m, 20% at the edge |
| Riflemen | Rifle | 28 m |  | 36 m | 15 m | 30% from 45 m | 55 m |  |
| HMG Team | Heavy MG | 36 m |  | 36 m | 18 m | 30% from 52 m | 60 m |  |
|  | Support rifle (escort) | 22 m |  | 36 m | 12 m | 30% from 35 m | 45 m |  |
|  | Support SMG (escort) | 13 m |  | 36 m | 7 m | 30% from 22 m | 30 m |  |
| Mortar Team | Mortar | 60 m | 14 m | 36 m |  |  |  | 5.5 m, 20% at the edge |
|  | Support rifle (escort) | 22 m |  | 36 m | 12 m | 30% from 35 m | 45 m |  |
|  | Support SMG (escort) | 13 m |  | 36 m | 7 m | 30% from 22 m | 30 m |  |
| Jeep | Mounted MG | 26 m |  | 36 m | 14 m | 30% from 42 m | 50 m |  |
| Sniper Team | Sniper rifle | 55 m |  | 55 m | 45 m | 50% from 80 m | 90 m |  |
|  | Support rifle (escort) | 22 m |  | 36 m | 12 m | 30% from 35 m | 45 m |  |
|  | Support SMG (escort) | 13 m |  | 36 m | 7 m | 30% from 22 m | 30 m |  |
| Bazooka Team | Bazooka | 32 m |  | 36 m |  |  |  |  |
|  | Support rifle (escort) | 22 m |  | 36 m | 12 m | 30% from 35 m | 45 m |  |
|  | Support SMG (escort) | 13 m |  | 36 m | 7 m | 30% from 22 m | 30 m |  |
| Tank | Tank gun | 40 m |  | 36 m |  |  |  | 7 m, 20% at the edge |
| Lookout tower | Sniper rifle | 55 m |  | 55 m | 45 m | 50% from 80 m | 90 m |  |
|  | Support rifle (escort) | 22 m |  | 36 m | 12 m | 30% from 35 m | 45 m |  |
|  | Support SMG (escort) | 13 m |  | 36 m | 7 m | 30% from 22 m | 30 m |  |

- **Opens fire at** is for the computer’s men. A player can shoot at any distance, but a bullet **vanishes after** the metres in that column, whoever fired it: past that it hurts and suppresses nobody. Rockets and tank shells fly up to 150 m. The officer’s number counts only while no player is moving him.
- **Sees** is how far a man uncovers the map for his commander. Hills, walls and tall grass shorten it. A player on the ground sees whatever isn’t hidden, up to 110 m, or 170 m through a scope or binoculars: the fog hides the rest.
- An officer has 220 health; his grenades do 80 damage in the middle of the blast.
- The men on a **lookout tower** have the ranges of any sniper team. Standing 6 m up they also see and shoot over walls, and the computer’s shots from up there hit 0.7 times as often.

## Odd things in these numbers

None of these has been changed. They are here to decide about.

- **Some shoot further than they see.** Tank: 40 m against 36 m. A man looks for targets as far as his weapon reaches, while his sight only decides what his side knows. So they shoot at enemies that their own commander can’t see on the map, unless somebody else is closer.
- **A mortar team can’t use its range alone.** It reaches 60 m, but only shells what its side can see, and its own men see 36 m. Beyond that somebody else has to look: a sniper sees 55 m. Ordered to attack, it stops at 48 m, and only goes closer once nobody has seen the target for 12 s.
- **Escorts that stay silent.** A squad ordered to attack stops at 80% of its main weapon’s range: HMG Team at 28.8 m, Sniper Team at 44 m, Bazooka Team at 25.6 m. The other men’s guns reach less far (support rifle 22 m, support SMG 13 m), so they take little or no part.
- **A tank fires first at a bazooka team.** It opens fire at 40 m, the bazooka at 32 m: the team has to cross 8 m under fire, or wait round a corner.
- **Riflemen outrange a jeep.** Its gun opens fire at 26 m, their rifles at 28 m.
- **The grenade’s `range` in the config (30 m) does nothing.** How far one flies follows from the throwing speed and gravity in `GRENADE`: at most 28.6 m on level ground, which is less. Smoke canisters fly the same way.
