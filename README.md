# FIELDLINK — modular AR multiplayer prototype

FIELDLINK is a mobile web prototype for a camera-backed, non-violent multiplayer signal game. Players join a temporary room, locally detect whether people are present in the camera view, and send non-attack signals to named online participants through PeerJS.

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
├── ui/themes/fieldlink/theme.css
└── assets/icons/
```

## Customization

- **All visible copy:** edit `config/texts.ko.json` (Korean) or `config/texts.en.json` (English).
- **UI options:** edit `config/ui.json`.
- **Game values:** edit `config/game.json`.
- **Asset paths:** edit `config/assets.json`.
- **Visual design:** edit `ui/themes/fieldlink/theme.css`.
- **Images and icons:** replace files in `assets/` while keeping the manifest paths updated.
- **Screen composition:** edit `index.html` and `src/ui/render.js`.
- **Game/network behavior:** edit the modules under `src/core/`; these modules do not contain UI copy or CSS.

Keep internal data keys stable (for example `energy`, `signalsSent`, and `remainingMs`) and change only their display labels in the text configuration.

## Screens

1. Lobby — no camera stream is requested.
2. Waiting room — entering or creating a room requests the rear camera and starts local person-presence detection.
3. Game — the same local camera stream remains active; players can send a named, non-attack signal to another participant.
4. Result — shows session signal counts.

## Privacy and scope

- Camera video is processed locally and is never sent through PeerJS.
- Person detection reports only a local presence count. It does not identify people or map people in the camera image to network identities.
- PeerJS exchanges temporary participant IDs, nicknames, room/session state, signal events, and signal counts.
- Rooms and match results are in-memory only. There is no database or account system.
- A host ending the session ends the room.
- This prototype is designed for non-violent remote signaling and cooperative/competitive scorekeeping, not for aiming at or attacking real people.

## Technology

- Native HTML, CSS, and JavaScript ES modules; no build step.
- PeerJS 1.5.5 over WebRTC DataChannels.
- MediaPipe Tasks Vision Object Detector, loaded only after the camera is started. The model runs locally and only the number of detected people is exposed to the game UI.

## Development checks

Run `npm run check` to parse-check all JavaScript modules. GitHub Actions also validates the JSON configuration and required project files on pushes and pull requests.

## GitHub Pages

The existing `static.yml` workflow deploys the repository root using GitHub Actions. In **Settings → Pages**, set **Source** to **GitHub Actions**. The site is publicly accessible, so do not add private keys, tokens, or personal information to this repository.

Camera access requires HTTPS and the user's permission. GitHub Pages provides HTTPS. On iPhone, open the deployed page in Safari and allow camera access when prompted. The first model load requires an internet connection and may take a little time.

## Current prototype limitations

- PeerJS uses its public signaling infrastructure; networks with restrictive NAT/firewall settings may need relay support.
- This is an early prototype and has not yet been verified in a two-device iPhone session.
- Person-presence detection is best-effort and depends on lighting, camera angle, distance, and device performance.
- The model, MediaPipe WASM, and PeerJS are loaded from public CDNs.


## Landscape and display mode

- The match screen is landscape-first. In portrait orientation it shows a rotate-device prompt; the lobby remains portrait-friendly.
- Browsers that support the Fullscreen API can enter fullscreen from the in-game button. Orientation locking is attempted only when the browser exposes it.
- iPhone Safari does not provide the standard arbitrary-element Fullscreen API or programmatic orientation lock. For an app-like, browser-chrome-free launch, add the site to the Home Screen; otherwise rotate the phone manually. The portrait prompt remains active as a fallback.
- The game HUD uses a non-weapon signal terminal illustration; it is a visual status module, not a firearm or aiming control.


The PWA manifest uses `display: standalone` for app-like launch. The `orientation` manifest key is intentionally omitted because iOS Safari does not honor it. The in-game UI detects portrait orientation and displays a rotate prompt instead.
