# Banana Bot Tag — Private Multiplayer Edition

This is the latest supplied game, updated to work outside Claude's room service. The original maps, Mango rig, movement, collision logic, store, game modes, and local saves remain in the game. The included copy of Three.js is the exact 0.160.0 version the game already used.

## Play

### Solo
Open `public/index.html` in a browser. This updated file embeds Three.js, the avatar and all game/network scripts. It does not require sibling files to start. The game still works offline for desktop solo play. (Immersive WebXR and microphone access depend on browser permission and secure context.)

### Multiplayer
This project contains a Node.js web server, not just an HTML file. It must be run on one Node-capable web host that supports WebSocket connections. Use a hosting service that you are eligible and permitted to use; an adult guardian can handle any required account or restricted platform setup.

* Build/setup command on the host: `npm ci --omit=dev`
* Start command on the host: `npm start`
* Node.js 18 or later, with the host's `PORT` environment variable (defaults to 3000).
* The host should provide HTTPS, WebSocket upgrades on `/room`, and preserve the original public Host header. Use the same HTTPS URL for every player. Mic access and immersive VR require a compatible secure context. Do not expose a plain-HTTP game server to the public internet.
* For local desktop testing only, on a computer that has Node.js, run `npm ci` then `npm start` from this folder and open `http://localhost:3000/`.

Two players can use the same server URL:

1. Open **Private rooms** before Enter VR.
2. One player selects **Create room** and privately shares the eight-character room code with people they know.
3. Other players enter the code and select **Join room**.
4. Enter VR. The existing Join friend button can teleport you near a friend. The room supports up to six players.
5. The host can lock the room and remove a player. If the host leaves, the room closes.

### Voice (optional)
* Everyone starts with the microphone and incoming voice turned OFF.
* Join a private room first. A player can press **Mic off** to request browser microphone permission and arm their microphone. Hold **C** on desktop or the left controller's **X** button in VR to transmit; release to stop. A red dot indicates transmission.
* Press **Voices off** to opt in to incoming voices. In VR, left **Y** toggles incoming voice. Individual Mute and Block controls are in the private-room panel. Blocking hides the player's remote avatar and stops voice both ways.
* Press the microphone button again to disarm it and release the microphone. Leaving a room or ending VR disarms the microphone; background desktop pages also stop voice.
* Voice is small 8-kHz companded audio packets relayed over the same WebSocket. The server does not record, log, or retain the packets in room presence. It forwards packets only between willing occupants of the same room within the proximity radius (18 game units). This is not end-to-end encryption: a trusted HTTPS server operates the relay. This design avoids introducing a separate voice service or peer-to-peer address sharing.

Do not share personal information or room codes publicly. Keep the room private and use the safety controls, and respect browser, headset, and family restrictions.

## What is synchronized
The existing game pose protocol sends headset position, orientation, arm/hand data, finger curls, color and game-specific room events at about 15 Hz. The existing remote Mango avatar animation, PvP tags and shared monster-round events use this protocol. The server validates pose fields and only allows the room host to transmit existing privileged owner effects. The old owner code remains a local game feature, not a server authentication mechanism.

Local bot AI, resource collection, shop inventory, physics, saves, and many world effects are still simulated locally. This is a private multiplayer prototype, not a complete authoritative MMO server or anti-cheat system. Rooms are in memory and close on server restart. Run one server instance unless you implement shared room state.

## Verification
`npm ci`, then `npm test`.

The server tests connect multiple real WebSocket clients and check room isolation, state validation, host privileges, voice opt-in, proximity filtering, mute/block, room lock, removal, departure and static hosting. The game smoke test executes the full latest game and the original Three.js scene with a simulated graphics/DOM surface, creates a room, renders remote avatar poses, simulates controllers, and checks departure cleanup.

The updated self-contained HTML was also opened directly from disk in an actual Chromium browser and loaded the scene and avatar without startup errors. The microphone, immersive rendering, and physical controller tracking have not been tested on a Quest. A real headset and browser permission test is still required. This package is a web multiplayer project, not a signed APK.

## Files
- `server.js`: room and voice relay server
- `public/`: browser game and the private-room client
- `test/`: connection and integration tests
- `package.json` and `package-lock.json`: repeatable dependencies
- `Dockerfile`: optional container build for an approved Node hosting environment
- `THREE-LICENSE.txt`: Three.js MIT license
