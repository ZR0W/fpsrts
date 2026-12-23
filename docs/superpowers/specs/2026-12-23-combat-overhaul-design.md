# Combat overhaul: design

Why: fights should happen closer up and be decided by flanking, massed fire and officers, not by one HMG sniping across the map. Approved by the owner on 2026-12-23. All numbers are starting values, live in `shared/config/`, and must be editable in the in-game stat editor (`shared/tuning.ts`).

## A. Gunfire: ranges (3) and suppression (2)

| | Opens fire (`range`) | Full damage to (`fallFrom`) | Bullet vanishes (`gone`) |
|---|---|---|---|
| Rifle | 38 → 28 | about 15 | 55 |
| HMG | 48 → 36 | about 18 | 60 |
| Jeep MG | 34 → 26 | about 14 | 50 |
| Sniper | 75 → 55 | about 45 | 90 |
| Bazooka | 45 → 32 | | |
| Tank | 55 → 40 | | |
| Mortar | 75 → 60 | | |

Damage then slopes down gradually to a low `fallMin` at `fallTo`, which lies between `range` and `gone`. Men see 36 m (was 45), snipers 55 m (was 70). Hard-coded distances that follow from the old ranges move with them, or into the config.

Suppression:
- One meter per squad, fed by every weapon at its own rate. **No per-weapon caps**: enough fire of any kind suppresses and pins. One ceiling, `most`, for all.
- Up close a shot adds `supp`, falling in a straight line to `supp × suppFar` at `range`; nothing past `gone`. Divided by the unit's `nerve.resist`.
- Explosions (mortar, tank, bazooka, grenade, satchel, airstrike, dump) use the weapon's own `supp`, once per squad per blast, weaker towards the edge.
- The meter drains in proportion to its height (`fade` = share per second), so steady fire settles at rate ÷ fade.
- `nerve.suppressed` and `nerve.pinned` of each unit replace the two global thresholds.
- Targets, tested by simulation: 1 rifle squad ≈ a tenth of an HMG; several can suppress; 10 ≈ one HMG at the same distance; one HMG at long range suppresses but has trouble pinning, close up it pins; two HMGs, or an HMG with mortars or rifles, pin more easily.

## B. Weapons: revolver (1), weaker support riflemen (9)

- `revolver` replaces the officer's SMG everywhere, also beside the rifle when leading riflemen: 6 shots, about 1.4 a second, 60 bullet damage, full to 10 m, 25% at 30 m, semi-automatic, with its own model, sound and pose.
- HMG, mortar, sniper and bazooka teams' other men carry a mix of a support rifle and a support SMG, which are weapons of their own with about half the damage, accuracy and suppression, and shorter range. Health unchanged. Riflemen squads keep the full rifle.

## C. Rules: leadership buff (5), satchel (6), tank gun (7)

- Every squad stores its own modifiers: `mods: { hit, taken, pace }`, starting from the unit's `hit` and `taken`. Hit and damage code reads them **from the squad**. An officer's lead on foot is a buff on them (`LEAD.hit` 0.75, `LEAD.taken` 1, `LEAD.pace` 1.15), put on when he takes the lead and off when it ends. It covers the officer too, and the page predicts his pace.
- The satchel charge hurts everyone in its blast: friends, their vehicles, officers. Friendly kills give no score.
- Tank shells scatter, and `moveMiss` times as much on the move, for players and the computer.

## D. Command: attacking officers (10)

Commanders can order squads to attack a lone officer, who has no squad. They chase and shoot him while their side can see him. Attacks on officer-led squads are tested too. Nothing leaks about officers out of sight.

## E. Officer's view: fog (4) and talking (8)

- Fog is complete at about 110 m (was 250) and the server sends no enemies beyond it (was 210). Binoculars and scopes see further than that, but less than today. Units, terrain and sky all fade consistently.
- While an officer has chat open he makes a talking gesture that everybody nearby sees. The words then float over his head for about 6 s, for teammates only.

## Fairness tests (11)

Removed the only one found, the mirrored-map check. `CLAUDE.md` tells future work not to add more.
