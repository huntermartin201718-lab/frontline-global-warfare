# FRONTLINE: GLOBAL WARFARE

A playable military FPS in the browser. Desktop uses mouse and keyboard. Meta Quest uses an immersive WebXR session with controller aiming and shooting. One Node process runs the client and an authoritative match server.

This is a vertical slice, not the full live-service game. Team Deathmatch, Free-for-All, and Domination work today, with bots so a single player can start immediately.

## Play locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4319](http://127.0.0.1:4319). `npm run dev` serves the Vite client and the WebSocket match server on the same port.

Production, after a build (this is what Render runs):

```bash
npm install
npm run build
npm start
```

`npm start` runs `node server/standalone.js`, listens on `process.env.PORT` (4319 if unset), and serves the built client plus the WebSocket on `/ws`. The browser uses `wss://` when the page is `https://`, and `ws://` on localhost.

### Two players

1. Enter a callsign and choose **Team Deathmatch** (or Free-for-All / Domination) in two browser tabs.
2. The public queue holds for about 8 seconds, then fills empty slots with bots and starts.
3. A second human can still join a live public match; they replace a bot.

### Private lobby

**Create private lobby**, then **Copy link**. The code is six characters. A friend opens `http://127.0.0.1:4319/?lobby=CODE` or types the code and hits **Join**. The host picks mode, map, and whether to fill bots, then **Start match**.

### Desktop controls

| Action | Key |
| --- | --- |
| Move | WASD |
| Look | Mouse (click the view to capture) |
| Fire / aim | Left click / right click |
| Reload / grenade | R / G |
| Weapons | 1 primary, 2 pistol |
| Sprint / crouch / jump | Shift / Ctrl / Space |
| Scoreboard / pause / mute | Tab / Esc / M |

### Quest and the desktop VR emulator

**Enter VR** requests an `immersive-vr` session with `local-floor`. On a Quest headset, open the HTTPS URL in Quest Browser. On a desktop without a headset, the page installs [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) (Quest 3 profile) and its dev UI, then the same button starts the emulated session. Stereo views, the rifle on the right controller, and an in-world ammo panel are part of that session.

Quest controller mapping follows the `xr-standard` layout Meta documents for Touch controllers (buttons 0–5):

| Action | Control |
| --- | --- |
| Move / turn | Left stick / right stick |
| Fire | Right trigger |
| Aim | Right grip |
| Reload / swap | A / B |
| Jump / grenade | X / Y |
| Crouch | Left grip |

Turn mode is smooth or 30° snap, from the main menu. On session start the game requests 72 fps when `XRSession.supportedFrameRates` includes it, and enables fixed foveation when the runtime allows it. Meta’s current frame-rate note: Quest Browser defaults to 90 fps on Quest 2 and 72 fps on other Quest headsets. 72 is the budget this slice aims at.

No Quest was attached in the environment used to build this slice. VR was checked with the IWER Quest 3 runtime (stereo framebuffer, controller gun, world-space HUD).

## What’s in this slice

- **Modes.** Team Deathmatch (first to 40), Free-for-All (first to 20), Domination (A/B/C, first to 200). Scoreboard, kill feed, 3.4s respawn, match timer, end screen with XP.
- **Maps.** Harbor District (dusk city block, roof, alleys) and Sunken Depot (walled yard, tower, explosive barrels). Crates break. Barrels chain-explode.
- **Weapons.** MK4 Carbine, Viper-9 SMG, Longshot M, Breacher 12, PK-45 pistol. Each has its own damage, RPM, magazine, reload, hip/ADS spread, bloom, and recoil. Frag grenades. Six operator colors.
- **Netcode.** 30 Hz authoritative sim. Clients send inputs only. The server runs movement, hitscan, grenades, and objectives. Hits require a server-side ray from a clamped eye/controller origin, with fire rate and ammo enforced. Shared `stepBody` is what the client predicts; snapshots reconcile when error is large, and other soldiers interpolate.
- **Bots.** Empty slots fill to 8. They path waypoints, chase, and shoot with delay and aim error.
- **Progression.** Callsign profiles in `data/profiles.json` (XP, level, kills, wins). Levels are 500 XP apart. `#/leaderboard` reads `GET /api/leaderboard`.
- **Presentation.** PBR materials, one shadow-casting sun, fog, sky, muzzle flash, tracers, impact sparks, explosions, hit marker, damage vignette. Quality is Low / Med / High. VR turns shadows off and lowers the framebuffer scale. Static level geometry is merged per material. Particles are instanced.

## Layout

```
shared/     weapons, maps, physics (client and server)
server/     websocket matches, bots, JSON profiles
src/        menu, HUD, Three.js view, WebXR, audio, effects
```

The renderer is Three.js, not IWSDK. Meta’s WebXR first-steps tutorial builds a controller shooter the same way: Three.js, a trigger, and a ray from the controller. IWSDK owns the render loop and is aimed at spatial UI and teleport/slide locomotion. This game needs one predicted FPS loop for pointer-lock desktop play and immersive VR, so Three.js `WebGLRenderer.xr` is the session host. IWSDK remains the right tool later for spatial menus and hand interactions that are not the gunfight.

## Tests

```bash
npm test
```

`test/physics.test.js` checks movement, steps, hitscan, and that spawns, waypoints, and objectives are not inside walls. `test/match.test.js` checks rifle kills, a scoped sniper hit, grenades, and Domination scoring. `test/net.test.js` connects two WebSocket clients to one public match and one private lobby.

## Deploy

This environment had no Fly or Render credentials, so there is no public URL yet. Both hosts can run the container or the Node start command. Quest Browser will only enter VR on HTTPS (or `localhost`).

**Render.** Connect the GitHub repo as a Node Web Service. `render.yaml` matches the free tier: build `npm install && npm run build`, start `npm start`, health check `/api/health`. Render sets `PORT`. The free instance disk is ephemeral, so `data/profiles.json` (XP and the leaderboard) resets on every redeploy and whenever the instance restarts.

**Fly.io.**

```bash
fly apps create frontline-global-warfare
fly deploy
```

`fly.toml` listens on internal port 8080, which is `PORT` in the image. Change the app name if it is taken.

**Docker locally.**

```bash
docker build -t frontline .
docker run --rm -p 8080:8080 frontline
```

Profiles persist only on the machine’s disk (`data/profiles.json`). Mount a volume there if the host should keep XP across deploys.

## Roadmap

Toward the larger game, in roughly this order:

1. More maps and weapons as data, not new sim code. The weapon and map modules are already the extension point.
2. Search & Destroy, Hardpoint, and a larger Ground War layout. Domination is the template for objective modes.
3. Ranked matchmaking. Public quick play is one shared queue per mode. A rating stored next to XP can sort that queue without changing the match sim.
4. Voice. WebRTC (or a hosted SFU) beside the existing WebSocket. The socket stays authoritative for the sim; voice is a side channel.
5. Stronger anti-cheat. Today the server rejects raw positions and enforces fire rate, ammo, and ray origin. Next is occlusion culling so clients are not sent enemies they cannot see, plus anomaly scores on aim snaps.
6. Seasons, battle pass, and a real account system. The JSON profile is keyed by callsign and is intentionally easy to replace with a database.
7. Battle Royale needs a shrinking zone, a much larger map, and inventory. It should be a new match type, not a fork of TDM.
8. On-device Quest profiling (Perfetto / browser HUD) once a headset is available. Desktop IWER does not measure the headset GPU.

## Licenses

- Game code, procedural meshes, and canvas textures in this repo: written for this project.
- [three.js](https://github.com/mrdoob/three.js) — MIT
- [ws](https://github.com/websockets/ws) — MIT
- [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) (`iwer`, `@iwer/devui`) — MIT
- [Fontsource](https://fontsource.org/) Teko, Barlow, Barlow Condensed — SIL Open Font License 1.1
- Vite — MIT

No Kenney, Quaternius, or Poly Haven files are bundled. The art is original and procedural so the repo stays self-contained. Dropping CC0 glTF models into `public/models` later does not require sim changes.

## Screenshots

Menu over Harbor District:

![Main menu](docs/screenshots/01-menu.png)

Team Deathmatch on Harbor District:

![Desktop match](docs/screenshots/02-desktop-play.png)

Second browser in a live match:

![Second client](docs/screenshots/03-second-client.png)

Enter VR through the Quest 3 emulator (stereo):

![VR emulator](docs/screenshots/04-vr-emulator.png)
