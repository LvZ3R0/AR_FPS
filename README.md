# FIELDLINK — camera-backed multiplayer signal arena

FIELDLINK is a mobile web prototype with a first-person-style tactical HUD, local camera presence detection, and non-violent player-to-player signal interactions.

## Project structure

```
AR_FPS/
├── index.html
├── src/
│   ├── main.js
│   ├── config/load-config.js
│   ├── core/multiplayer.js
│   ├── core/match.js
│   ├── camera/camera.js
│   ├── camera/person-detection.js
│   └── ui/render.js
├── config/
│   ├── texts.ko.json
│   ├── texts.en.json
│   ├── ui.json
│   ├── game.json
│   └── assets.json
├── assets/
│   ├── icons/
│   └── images/
└── ui/themes/fieldlink/theme.css
```

## Current features

- **Redesigned lobby:** player identity, room connection, and loadout setup are separated into clear areas.
- **One equipment + one ability:** each session uses one selected signal device and one selected ability. Available choices and their values are configured in `config/game.json`.
- **Solo training:** the local training mode runs without a second device. It tests camera permission, person-presence detection, HUD layout, energy use, equipment actions, ability cooldowns, and the sensor-window UI.
- **Tactical HUD:** landscape-first, edge-anchored information, small status labels, compact squad list, and configurable copy.
- **P2P diagnostics:** PeerJS room connections exchange heartbeat packets so a guest can display approximate round-trip latency to the host.
- **Local camera detection:** the person detector reports a stabilized presence count only. It does not identify people or map camera subjects to online player IDs.
- **Sensor preview:** the sensor window is a separate abstract calibration pattern. It does not magnify the live camera or track/aim at people.

## Customization

- **All visible copy:** edit `config/texts.ko.json` or `config/texts.en.json`.
- **Loadout choices and match values:** edit `config/game.json`.
- **Camera and detection settings:** edit `config/ui.json`.
- **Asset paths:** edit `config/assets.json`.
- **Images and icons:** replace files under `assets/images/` and `assets/icons/`; update the asset manifest when adding a new path.
- **Visual design:** edit `ui/themes/fieldlink/theme.css`.
- **Screen composition:** edit `index.html` and `src/ui/render.js`.
- **Game and network behavior:** edit the modules under `src/core/` and `src/camera/`.

Keep internal data keys stable (for example `energy`, `signalsSent`, and `remainingMs`) and change only their display labels in the text configuration.

## Screens

1. **Lobby:** no camera stream is requested; select equipment and ability or enter solo training.
2. **Waiting room:** a network room starts the rear camera and local presence detector after joining.
3. **Game:** players send named, non-attack signals to room participants. Solo training sends pulses to a local test node.
4. **Result:** displays the session's signal count and training score when applicable.

## Privacy and gameplay scope

- Camera video is processed locally and is never sent through PeerJS.
- Detection reports only an approximate person-presence count. It does not perform face recognition, identify a person, or match a person in the image to a network participant.
- PeerJS exchanges temporary participant IDs, nicknames, room/session state, loadout IDs, heartbeat packets, and signal events.
- Rooms and match results are in-memory only. There is no database or account system.
- The prototype focuses on remote signaling, spatial status, and scorekeeping. It does not implement aiming at or attacking real people.

## Technology and testing

- Native HTML, CSS, and JavaScript ES modules; no build step.
- PeerJS 1.5.5 over WebRTC DataChannels.
- MediaPipe Tasks Vision Object Detector; the model runs locally after camera permission is granted.
- Run `npm run check` to parse-check modules and execute Node tests. GitHub Actions also validates the JSON files, UI ID references, and required assets.

## Deployment

The existing `static.yml` workflow deploys the repository root using GitHub Actions. In **Settings → Pages**, set **Source** to **GitHub Actions**. The site is publicly accessible, so do not add private keys, tokens, or personal information to this repository.

Camera access requires HTTPS and the user's permission. GitHub Pages provides HTTPS. On iPhone, open the deployed page in Safari and allow camera access when prompted. The first model load requires an internet connection.

## Known limitations

- PeerJS uses its public signaling infrastructure. The heartbeat reports connection state and approximate guest-to-host latency, but it does not provide TURN relay fallback or guarantee connectivity on restrictive networks.
- Real two-device P2P behavior still needs testing on the intended phones and networks; mock integration tests are not a substitute for that test.
- Person-presence detection is best-effort. Lighting, distance, camera angle, occlusion, and device performance affect accuracy. Count stabilization reduces flicker but cannot eliminate false positives or missed detections.
- Camera capture and MediaPipe processing depend on browser support, permissions, memory, and thermal limits.
- iPhone Safari does not provide the standard page Fullscreen API or programmatic orientation lock. Add the site to the Home Screen for an app-like launch; otherwise rotate the phone manually.
- The sensor-window preview is an independent UI test pattern, not a live optical zoom.
