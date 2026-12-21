# How men are drawn and moved: what to do next

**Recommendation: jointed models animated in code.** Each man is built from about a dozen stiff parts (thighs, shins, feet, arms, body, head, weapon). Code works out where the joints are, and `Crowd` draws every copy of a part at once, as before. No outside models, no skeletons.

## The choices

The first two rows are measured, for the same 120 men (a mix of all squads, some crawling, pinned or dead). "Draws" and triangles count the shadow pass too; the CPU time is `Units.sync` alone, on our test machine. Numbers marked ~ are estimates, worked out from how three.js draws each kind; nobody has built those versions.

| | Draws for men | Triangles for each man | Work each frame (CPU) | Files to load |
|---|---|---|---|---|
| What we had: stiff body, two swinging legs | 16 | about 560 | 0.14 to 0.19 ms | 0 |
| **Jointed parts, moved in code** | 27: a few for each kind of part, however many men there are | about 990 | 0.21 to 0.24 ms: plain sums, one matrix for each part | 0 |
| glTF models with a skeleton (`SkinnedMesh`) | ~240: three.js cannot draw many copies of a skinned mesh at once, so each man costs two or more | ~1,000 to 3,000 | ~2 to 5 ms: an animation mixer and 20 to 40 bones for each man | ~0.5 to 3 MB for each model with its movements |
| Skeleton baked into a texture (vertex animation) | ~20 to 30: copies can be drawn at once again | ~500 to 1,500 | ~0.1 ms | ~2 to 8 MB of textures for each model |

## Why jointed parts

- **Feet that don't slide.** Men move at anything from 1 to 6 m/s, depending on slope, ground and suppression. Code can match every step to the ground really covered. A recorded movement fits one speed; at others it slides, or has to be blended with a second one.
- **Hands on the weapon.** One small sum (two bones reaching for a point) puts both hands on any weapon in any pose. Baked movements need a version for every weapon and pose, and blending between them pulls the hands off.
- **Cost stays flat.** The number of draws depends on how many kinds of part there are, not on how many men.
- **Nothing to license, download or load.** All shapes are made in code when the page starts, and match the houses and vehicles.

## What it does not give

Cloth that bends, faces and fingers. The joints of the parts show when the camera is right up against a man. Death is one fall with loose limbs, not a different one each time.

## When to think again

If the game ever wants realistic men, bake a skeleton into a texture rather than using `SkinnedMesh`: it is the only one of the two that keeps a hundred men cheap. It needs its own shader (also for shadows), an artist's model with one set of movements for each weapon, and a few megabytes to load. `body()` in `client/gfx/units.ts` is the one place where it would go in; what each man is doing is already worked out before anything is drawn.
