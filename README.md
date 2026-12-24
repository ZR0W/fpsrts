# Squad Command

Co-op real-time strategy and first-person shooter for up to 8 players on one Wi-Fi network. One commander sees the battlefield from above; officers fight on the ground. Any side without people is played by the computer.

The host picks the computer's difficulty (how much income it gets) and personality: **Balanced** (pairs of squads, guards ★ points), **Aggressive** (constant attacks, guards nothing), **Death ball** (one big army), **Turtle** (digs in with HMGs and mortars) or **Random**. A computer commander helping human officers is always Balanced.

## Play

**Start the server:** double-click `start.cmd` (or run `npm start`). Your browser opens the game.

**Everyone else:** open the address shown in the lobby in Chrome or Edge and type a name. Nothing to install.

**The host** is whoever joins first, on any PC. *Make host* beside a player's name in the lobby hands the role over.

- `npm run local`: play on this PC only.
- `node server/main.ts --ip 192.168.1.20 --port 8000`: choose the address or port.
- If others can't connect: check they are on the same Wi-Fi and not its guest network, then run `scripts\firewall.ps1` to see the firewall rules. Some routers have "client isolation", which must be off.

Roles are fixed once a match starts. **Debug sandbox** in the lobby keeps the old Tab switch between command and field views, plus buttons to freeze the enemy AI and spawn an enemy squad.

**Allow cheats** in the lobby gives the host buttons to lift the fog of war for their side and to give either side 500 manpower. They are in the corner of the command view, or in the Esc menu for an officer. **Edit unit stats** opens a list of every balance value (health, the bullet, explosion and anti-armor damage of every weapon and how much of each a unit takes, range, accuracy, falloff, cost and so on), in the lobby too. Changes count at once for everyone and last until the server is closed; the Changes page lists them with the file each one belongs in, to make them permanent. Every use is announced to all players.

**The ground matters.** Hills block sight and bullets. A steep climb cuts your speed to half or less, and going down is quicker. Roads and bridges are the fastest way to go, tall grass and woods are slow, and sand is slowest; vehicles feel all of this more than men do. Squads work out for themselves whether a road is worth the detour. Tall grass hides whoever is deep in it until they fire or someone comes close. Houses can be entered and give the best cover, but explosions break their walls, and a house that loses half of them loses its roof. Bridges can be blown up too: bullets do nothing to them, but one satchel charge planted on a bridge, four tank shells or thirteen rockets bring it down, along with any vehicle over the water. After that men have to wade there, and vehicles need another bridge or a ford.

**What looks solid is solid.** Tree trunks, rocks, telephone poles, crates and burning wrecks stop men, vehicles, bullets, shells and grenades. A trunk or a tall rock also hides whoever is right behind it. A low rock works like a low wall: men shoot over it, it gives cover, and you can crouch behind it. Rocks lie on the slopes and tops of hills. **Barbed wire** cuts men to a quarter of their pace and Jeeps to less than a third, while a tank hardly notices it. Squads walk round it when that is quicker. It can't be destroyed.

**Maps.** The host picks one in the lobby: *Crossroads* (hills and farms, equal sides), *Berta's Log* (a river village), *Two Bridges* (a canyon, open ground and a city, with a river between the sides) or *Generated*. A generated map comes from a seed that the host types or re-rolls. The host can also ask for a size, few or many sectors, 1, 3 or 5 star sectors, water, low or high hills, and farms, villages or one big town; whatever is left open is up to the seed. The same seed with the same choices always gives the same map. Generated maps need not be fair: one side may have the better ground. A seed that makes a map with, say, a point no tank can reach is skipped for the next good one, and the host is told.

**Axis strongpoints** stand on generated maps, and a dump on Berta's Log. The commander's map shows one once somebody has seen it, or an officer has pinged it through the binoculars.

- A *mortar emplacement* shells whatever the Axis can see. Kill its crew and it is finished.
- A *lookout tower* carries two sniper teams that see and shoot over walls. They hit less often from up there, so on generated maps a tower is worth about two sniper teams on the ground. They can be shot off it, and explosives bring it down. Nobody can climb it.
- A *fuel and ammo dump* blows up when it is hit hard enough, along with everybody and every wall near it, on both sides.

On generated maps the Allies get a supply truck to make up for them.

**Supply truck.** The Axis have one on Berta's Log, the Allies on Two Bridges and on generated maps, and Crossroads has none. It drives to the front by itself, and its circle reaches 25 m. Its side's squads in there fire and reload faster, and one of them gets a lost man back for free every 10 seconds. Its medics heal men and officers in the circle by 5 health a second, slower than HQ does. They only treat a squad that is out of combat: nobody in it has fired or been hit for 6 seconds, and it is not suppressed. An officer sees HEALING on his screen, and the squad's card says *Healing*. Vehicles need no medics: jeeps and tanks mend by themselves anywhere after 8 quiet seconds. The truck itself never mends, and whoever destroys it gains 300 manpower.

**Fire from above needs someone on the ground.** The commander can call an airstrike only within 25 m of a target an officer has confirmed. An officer confirms one by throwing a smoke canister (key 3: two carried, a new one every 30 seconds) or by pinging it through the binoculars (key 4). Either counts for 45 seconds, and shows on the commander's map as a green circle with a countdown. The colored smoke, violet for the Allies and yellow for the Axis, is visible to the enemy too. The commander's own pings confirm nothing. On a side where nobody plays an officer, enemies its squads have watched for 4 seconds count as confirmed. The computer commander follows the same rule, so it also needs its human officers to mark targets.

**Leading a squad** (officer, E): you join as one man more, with your own body and your own health, and take over the squad's special weapon: heavy MG, mortar, bazooka or sniper rifle. The soldier who had it carries a support rifle or SMG meanwhile, like the rest of the crew. With riflemen you get a rifle and your revolver. Your grenades, smoke, binoculars and satchel charge wait until you leave the squad (E again); then the weapon goes back to a soldier. A second officer can join too, as one more rifleman. If all the soldiers die, the squad lives on as long as you do, and gets new ones at HQ. While you lead, everybody in the squad, you included, is hit 25% less often by the computer's bullets and moves 15% faster. You can't retreat with a squad. A jeep or tank you simply drive.

| Squad | While an officer leads it |
|---|---|
| Riflemen | keep firing when pinned, though they can't move, and aim more than twice as well while suppressed |
| HMG team | he sets the gun up and packs it up in 0.8 instead of 1.4 seconds, and turns it 32° instead of 24° to either side |
| Mortar team | his shells land exactly where he aims |
| Sniper team | the computer hits him about a third less often than other officers |
| Bazooka team | he reloads in 2.8 instead of 4 seconds |

**Officers get better by themselves**, slowly: 3 health a second anywhere, alone or leading on foot, after 8 seconds in which neither he nor his squad has fired or been hit, and not while the squad is suppressed. HQ and the supply truck's medics are faster, and the fastest one counts. Soldiers don't do this.

**Mortars** (officer and crews): the first shell a crew drops on a place can be 12 m off, and each one after it lands closer, until the sixth is within 2 m. A target that shifts by a few meters stays under fire; one that runs, or a crew that has to move, means starting again. So keep walking, or keep your crews where they are. An officer who takes over the mortar hits exactly what he aims at.

**How far an officer sees:** fog begins about 20 m away and hides everything from 110 m on: ground, houses, friends and enemies alike. Binoculars and the sniper's scope reach 170 m, and binoculars ping no further. Shots and explosions are still heard from inside the fog, and signal smoke shows through it for longer than anything else. The commander's view has no such fog.

**Talking** (Enter): in a match only your own side and spectators read what you write. An officer who is writing gestures with one hand while he stands or crouches, and everyone who sees him sees that, enemies too. Once sent, the words float over his head for 6 seconds, in the field and in the commander's view, for the same people who may read them.

**Aiming arc** (officer): with a grenade, a smoke canister or the mortar in hand, an arc shows how it will fly, and an arrowhead where it comes down. Behind a wall or a hill it shows faintly. A throw that hits a wall drops to its foot.

**Birds.** Now and then a flock flies over the map. They do nothing, but anyone's bullet, rocket or tank shell turns one into a cloud of feathers. It gives nothing and tells the enemy no more than any other shot.

**Crouching** (officer, C): press once to get down, again or sprint to get up. You walk at half speed, and right behind a low wall or a row of sandbags nobody on the far side can hit you: not a player, and the computer neither sees nor shoots you. Grenades, rockets and tank shells that burst on the far side do not reach you either, until the wall is gone. Shots from behind, from the side, from high ground and from a tower still do, and so do mortars and airstrikes. In the open you receive 45% of a bullet's damage instead of 60%. Your eyes are below the top of the wall too, so stand up to shoot over it. A set-up HMG, mortar or bazooka keeps its own height, and nobody can duck in water.

**Lying down** (officer, Z): press once to lie down, again to get up; C takes you to a crouch, and Space or sprinting gets you up as well. Lying down takes 0.8 seconds and getting up 1 second, and you can't fire meanwhile. You crawl at a quarter of walking speed, bullets fly over you more easily, and you can fire and throw. A set-up HMG, mortar or bazooka can't be used lying down, and nobody can lie down in water. When your squad is pinned you are thrown to the ground.

**How much a bullet hurts** depends on the man it hits, whoever fired it. He receives 60% of its damage standing still, 50% moving, 45% crouching, and 30% lying down or retreating. Cover takes off more: half behind a low wall (only from the far side), in a wood or beside a friendly vehicle, 60% in a house and 35% in tall grass. So a man standing behind a wall receives 30%. Vehicles count as standing or moving. Explosions and anti-armor hits ignore all this. How often the computer hits is up to the shooter: his weapon, the distance, and whether he is suppressed.

**Bullets lose force with distance and then vanish.** A rifle does full damage up to 20 m and 30% from 45 m, and its bullet is gone after 55 m; a heavy MG's after 60 m. A sniper's keeps its full damage until it is gone after 90 m. Men uncover the map for 36 m, snipers 55 m. All of these are in [unit-ranges.md](docs/unit-ranges.md).

**Suppressed men** are slow, and the computer's hit one sixth as often as usual. They lie on the ground, and that is their only protection. Under more fire still a squad is **pinned**: it can't advance or, unless an officer leads riflemen, shoot, but it can retreat. Every shot and explosion that comes a squad's way adds up, hit or miss, and more so from close by; it takes up to about 11 seconds to wear off. One heavy MG keeps a squad pinned most of the time, even from far off. One mortar suppresses and pins now and then, and three pin most of the time. One rifle squad suppresses only now and then from close by, two suppress, four pin, and ten are worth a heavy MG.

**Three kinds of damage.** Bullets and anti-armor hits hurt only what they strike; explosions hurt everybody near. Rifles, machine guns and snipers fire bullets. Mortars and grenades only explode. A bazooka's rocket is nearly all anti-armor: it takes two hits for a tank, three for a jeep and two for a rifleman, while most other soldiers die at the first. A near miss only scratches, and it takes three or four hits to break the piece of wall it strikes. A tank shell destroys another tank with one direct hit. Its crew shoots at men only while there is no vehicle to shoot at, unless ordered to attack a lone officer. Tank shells, satchel charges and bombs do both. A tank's gun is not a precise one: its shells scatter more the further they fly, and three times as much while it drives or turns, so stop before you shoot. The circle on the driver's screen shows how far they may stray.

**Satchel charge** (officer without a squad, key 5): hold click and keep still for 2 seconds to plant it at your feet; letting go or moving cancels. With the charge selected, right-click sets it off from any distance. It opens walls, brings down a tower, blows up a dump, and destroys any vehicle within about 3.5 metres of it, even a tank. It hurts everybody near it, your own men, vehicles and yourself included. Only one can be on the ground at a time, and the next is ready 45 seconds after it goes off. It stays there while you lead a squad, but is lost if you die. Nothing marks it on any map: friends nearby and enemies who can really see it just see a small pack on the ground.

**Attacking** (commander): right-click an enemy, or press A and click one. That works on a squad, on a vehicle, on a squad an officer leads, and on an officer on his own. Squads go after a lone officer while your side can see him. When he slips away they go to where he was last seen, and stop there if they don't find him. If you see him join a squad or drive off, they attack that instead. The order ends when he dies.

**Rally point** (commander, V): click a spot, on the ground or on the minimap, and squads built from then on walk there instead of waiting in front of HQ. They spread out round it. Setting it again moves it, and V twice removes it. Only the commander sees the flag. It has to be somewhere men can reach: otherwise it moves to the nearest such spot within 12 m, or is refused, as it is near the enemy HQ. Vehicles stop as close to it as they can get. A computer covering for the commander ignores it, and it counts again when the commander returns.

**Airstrike** (commander, H): press where it should hit, inside a green circle, drag for the direction, let go. It costs 200 manpower, bombs a 40 by 11 m strip after 6 seconds, marks it with red smoke that nearby enemies also see, and takes 75 seconds to be ready again. It does not hurt your own side. The computer commander uses it too.

If someone drops out, their place is held for two minutes and refreshing the page returns them to it. The match pauses for the host. If the host leaves, or is away longer than that, the role passes to the connected player who joined earliest. The computer covers for a missing commander after 20 seconds.

## What keeps it on your network

- The server listens on one private address only, never on the internet-facing or IPv6 ones, and drops connections from outside that subnet.
- It checks the address and the website each connection came from, so a web page open in a player's browser can't reach it.
- Anyone on the same network can join until the host sets Room to Locked; the host can also remove players. Only the host's own connection can use the host controls, but the host is simply whoever joined first. Floods and malformed messages are cut off.
- The server decides everything. A player's PC is sent only what that player may know, so hidden enemies can't be revealed by a modified page.
- The game loads nothing from the internet. The server stores one thing: performance logs in `logs/`, on this PC only. They hold player numbers, roles, frame rates and graphics chip names, but no names, addresses or chat.
- Traffic is plain HTTP, not encrypted: someone already on your Wi-Fi with the right tools could read it. Don't use a real password as a name or chat message. Don't set up port forwarding for it.

## Is something slow?

The server writes a performance log for every session. After playing, run `npm run perf`. The report shows what the server spent its time on, the traffic to each player, what was loaded, and how smoothly each player's browser ran. It ends with plain findings: whether the server, the network or a player's PC is the limit, what to change, and whether leaving the browser would help.

The newest 20 logs are kept. `npm run perf -- logs/<file>` reads an older one; start the server with `--no-perf` to write none.

## Develop

[How far every unit shoots and sees](docs/unit-ranges.md) is a picture and a table made from the balance values: run `npm run ranges` after changing one of them.

`npm run typecheck`, `npm test`, `npm run test:browser` (uses installed Chrome; add `-- --lag` or `-- --lan`). See [docs/architecture.md](docs/architecture.md).
