# Files we did not make

Every image, sound and model that comes from somewhere else is listed here. Add a row before adding a file. Only use licenses that allow sharing the file publicly, because this repository is public.

| In the game | Made from | Author | License | Downloaded | What we changed |
|---|---|---|---|---|---|
| `client/public/textures/ground-detail.jpg` | [Grass Path 2](https://polyhaven.com/a/grass_path_2), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Dirt Floor](https://polyhaven.com/a/dirt_floor), [Brown Mud](https://polyhaven.com/a/brown_mud): the 1K diffuse JPGs | Poly Haven | [CC0](https://polyhaven.com/license) | 2026-12-19 | Shrunk to 512 px each, made grey, broad light and dark patches removed, stacked top to bottom in that order |
| `client/public/sounds/*.ogg` (23 of the pack's 130) | [Impact Sounds 1.0](https://kenney.nl/assets/impact-sounds), zip SHA-256 `029d734af1582474edf3a694d1b0cebc97c1c152f2f39fa34d4c2bafc5de77f8` | Kenney | [CC0](https://creativecommons.org/publicdomain/zero/1.0/), stated in the pack's license file | 2026-12-19 | Nothing |

Soldiers, weapons and vehicles are not models from a file: `client/gfx/parts.ts` builds them when the page loads. Gunshots, explosions, engines and aircraft are not recordings: `client/audio.ts` makes them when the page loads.
