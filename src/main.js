import { loadConfig, getText, applyText } from "./config/load-config.js";
import { createMultiplayer } from "./core/multiplayer.js";
import { createSignalEnergy } from "./core/match.js";
import { createCamera } from "./camera/camera.js";
import { createPersonDetection } from "./camera/person-detection.js";
import { showScreen, renderPlayers, renderResults, setConnectionStatus } from "./ui/render.js";

const $ = id => document.getElementById(id);
let config;
let texts;
let previousRunning = false;
let detectorReady = false;
let currentPlayers = [];
let uiEnergy;
let energyTimer = 0;

function t(key, variables = {}) { return getText(texts, key, variables); }
function setMessage(element, message) { if (element) element.textContent = message; }
async function enterGameDisplayMode() {
  let fullscreenEntered = false;
  if (document.fullscreenElement) {
    fullscreenEntered = true;
  } else if (document.documentElement.requestFullscreen) {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      fullscreenEntered = Boolean(document.fullscreenElement);
    } catch (error) {
      console.info("Fullscreen request was not available:", error);
    }
  }
  if (screen.orientation?.lock) {
    try { await screen.orientation.lock("landscape"); }
    catch (error) { console.info("Orientation lock unavailable:", error); }
  }
  const standalone = window.navigator.standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches;
  if (!fullscreenEntered && !standalone) {
    setMessage($("signalFeedback"), t("fullscreen.iosHint"));
  } else {
    setMessage($("signalFeedback"), t("fullscreen.enabled"));
  }
}
function exitGameDisplayMode() {
  try { screen.orientation?.unlock?.(); } catch {}
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}
function status(kind) {
  const key = kind === "online" ? "status.online" : kind === "connecting" ? "status.connecting" : kind === "error" ? "status.error" : "status.offline";
  setConnectionStatus(kind, t(key));
  const deviceKey = kind === "online" ? "game.deviceReady" : kind === "connecting" ? "game.deviceConnecting" : "game.deviceOffline";
  if ($("deviceStatus") && texts) $("deviceStatus").textContent = t(deviceKey);
}
function setCameraStatus(kind) {
  const key = ({
    starting: "camera.starting", ready: "camera.ready", denied: "camera.denied",
    unsupported: "camera.unsupported", unavailable: "camera.unavailable"
  })[kind];
  if ($("cameraStatus")) $("cameraStatus").textContent = key ? t(key) : "CAMERA OFF";
  const placeholder = $("waitingCameraPlaceholder");
  if (placeholder) placeholder.hidden = kind === "ready";
  if (kind !== "ready") $("gameCameraPlaceholder").hidden = false;
  else $("gameCameraPlaceholder").hidden = true;
}
function setDetectionStatus(kind, error) {
  const label = $("detectionStatus");
  const dot = $("detectionDot");
  const keys = { loading: "detection.loading", ready: "detection.ready", failed: "detection.failed" };
  if (label) {
    label.textContent = t(keys[kind] || "detection.localOnly");
    if (kind === "failed" && error?.message) label.title = error.message;
  }
  if (dot) dot.className = "mini-dot " + (kind === "ready" ? "is-ready" : kind === "failed" ? "is-error" : "");
  detectorReady = kind === "ready";
}
function setPersonCount(count) {
  const value = count > 0 ? t("detection.count", { count }) : t("detection.none");
  if ($("detectionStatus") && detectorReady) $("detectionStatus").textContent = value;
  if ($("gamePersonCount")) $("gamePersonCount").textContent = String(count);
}
function startDetectionFor(videoId) {
  detector.stop();
  if (!camera.getStream() || !detectorReady) return;
  const video = $(videoId);
  if (video) detector.start(video, config.ui.personDetection);
}
async function loadAndStartDetection(videoId) {
  if (!camera.getStream()) return false;
  const loaded = await detector.load(config.ui.personDetection);
  if (!loaded) return false;
  camera.attach();
  const activeScreen = document.querySelector('[data-screen="game"]:not([hidden])') ? "gameVideo" : videoId;
  startDetectionFor(activeScreen);
  return true;
}
const camera = createCamera({ onStatus: setCameraStatus });
const detector = createPersonDetection({ onStatus: setDetectionStatus, onCount: setPersonCount });

const multiplayer = createMultiplayer({
  onStatus: status,
  onError: error => {
    console.error("Multiplayer:", error);
    if (error?.message === "ROOM_FULL") setMessage($("waitingMessage"), t("waiting.roomFull"));
    else if (error?.message === "ROOM_TIMEOUT") setMessage($("lobbyMessage"), t("errors.network"));
    else if (error) setMessage($("lobbyMessage"), error.message || t("errors.network"));
  },
  onClosed: () => {
    status("offline");
    setMessage($("waitingMessage"), t("waiting.closed"));
  },
  onPlayers: (players, identity) => {
    currentPlayers = players;
    const labels = {
      empty: t("waiting.hostHint"), you: t("player.you"), host: t("player.host"),
      connected: t("player.connected"), guest: t("player.guest"),
      sendSignal: t("game.sendSignal"), sentCount: t("game.sentCount")
    };
    renderPlayers($("waitingPlayers"), players, { myId: identity.playerId, texts: labels });
    renderPlayers($("gamePlayers"), players, {
      myId: identity.playerId, interactive: true, texts: labels,
      onSignal: sendSignalTo
    });
    $("playerCount").textContent = `${players.length} / ${identity.maxPlayers}`;
    $("gamePlayerCount").textContent = `${players.length} / ${identity.maxPlayers}`;
    $("roomCodeDisplay").textContent = identity.roomCode || "------";
    $("startMatch").hidden = !identity.host;
    $("startMatch").disabled = !identity.host || players.length < 2;
    setMessage($("waitingMessage"), identity.host ? t("waiting.hostHint") : t("waiting.guestHint"));
  },
  onState: handleState,
  onSignal: event => {
    setMessage($("signalFeedback"), t("game.signalReceived", { name: event.from?.name || t("player.guest") }));
    if ($("deviceStatus")) $("deviceStatus").textContent = t("game.deviceIncoming");
    $("signalFeedback").classList.remove("signal-flash");
    void $("signalFeedback").offsetWidth;
    $("signalFeedback").classList.add("signal-flash");
  },
  onSignalSent: targetName => { setMessage($("signalFeedback"), t("game.signalSent") + (targetName ? ` · ${targetName}` : "")); if ($("deviceStatus")) $("deviceStatus").textContent = t("game.deviceTransmitted"); }
});

function handleState(snapshot) {
  const nowRunning = Boolean(snapshot.running);
  if (nowRunning && !previousRunning) {
    uiEnergy.reset();
    showScreen("game");
    camera.attach();
    startDetectionFor("gameVideo");
    setMessage($("signalFeedback"), t("game.ready"));
    startEnergyTicker();
  }
  if (!nowRunning && previousRunning) {
    exitGameDisplayMode();
    stopEnergyTicker();
    detector.stop();
    camera.stop();
    renderResults($("resultPlayers"), currentPlayers, {
      you: t("player.you"), host: t("player.host"), connected: t("player.connected"),
      guest: t("player.guest"), sent: t("game.sentCount"), received: t("game.receivedCount")
    });
    showScreen("result");
  }
  previousRunning = nowRunning;
  updateTimer();
}
function updateTimer() {
  const state = multiplayer.getSnapshot();
  const remaining = state.running ? Math.max(0, state.endAt - Date.now()) : 0;
  const seconds = Math.ceil(remaining / 1000);
  $("matchTimer").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function updateEnergy(value) {
  $("energyValue").textContent = `${value.percent}%`;
  $("energyFill").style.width = `${value.percent}%`;
}
function startEnergyTicker() {
  stopEnergyTicker();
  energyTimer = window.setInterval(() => uiEnergy.update(), 250);
}
function stopEnergyTicker() {
  if (energyTimer) clearInterval(energyTimer);
  energyTimer = 0;
}
function sendSignalTo(targetId) {
  if (!multiplayer.getSnapshot().running) return;
  if (!uiEnergy.consume()) {
    setMessage($("signalFeedback"), t("game.energy") + " · " + uiEnergy.get().percent + "%");
    return;
  }
  const sent = multiplayer.sendSignal(targetId);
  if (!sent) {
    uiEnergy.update();
    setMessage($("signalFeedback"), t("game.selfTarget"));
  }
}
async function prepareRoomCamera(cameraPromise) {
  try {
    await cameraPromise;
    camera.attach();
    await loadAndStartDetection("waitingVideo");
  } catch (error) {
    console.warn("Camera unavailable:", error);
    detectorReady = false;
    setDetectionStatus("failed", error);
  }
}
function setRoomButtonsBusy(busy) {
  $("createRoom").disabled = busy;
  $("joinRoom").disabled = busy;
}
async function createRoom() {
  const name = $("nickname").value.trim();
  if (!name) { setMessage($("lobbyMessage"), t("lobby.nameRequired")); return; }
  setRoomButtonsBusy(true);
  setMessage($("lobbyMessage"), t("common.loading"));
  showScreen("waiting");
  setMessage($("waitingMessage"), t("waiting.connecting"));
  const cameraPromise = camera.start(config.ui).catch(error => { throw error; });
  const cameraTask = prepareRoomCamera(cameraPromise);
  try {
    const result = await multiplayer.createRoom(name, config.game.room);
    $("roomCodeDisplay").textContent = result.roomCode;
    await cameraTask;
  } catch (error) {
    await cameraTask;
    showScreen("lobby");
    setMessage($("lobbyMessage"), error?.message || t("errors.peerInit"));
    status("error");
  } finally {
    setRoomButtonsBusy(false);
  }
}
async function joinRoom() {
  const code = $("roomCodeInput").value.trim().toUpperCase();
  const name = $("nickname").value.trim();
  if (!name) { setMessage($("lobbyMessage"), t("lobby.nameRequired")); return; }
  if (!/^[A-Z0-9]{6}$/.test(code)) { setMessage($("lobbyMessage"), t("lobby.invalidCode")); return; }
  setRoomButtonsBusy(true);
  setMessage($("lobbyMessage"), t("common.loading"));
  showScreen("waiting");
  setMessage($("waitingMessage"), t("waiting.connecting"));
  const cameraPromise = camera.start(config.ui).catch(error => { throw error; });
  const cameraTask = prepareRoomCamera(cameraPromise);
  try {
    await multiplayer.joinRoom(code, name);
    await cameraTask;
  } catch (error) {
    await cameraTask;
    showScreen("lobby");
    setMessage($("lobbyMessage"), error?.message || t("errors.network"));
    status("error");
  } finally {
    setRoomButtonsBusy(false);
  }
}
async function leaveToLobby() {
  exitGameDisplayMode();
  stopEnergyTicker();
  detector.stop();
  camera.stop();
  await multiplayer.leave();
  previousRunning = false;
  currentPlayers = [];
  showScreen("lobby");
  status("offline");
  setMessage($("lobbyMessage"), t("lobby.hint"));
}
async function resumeWaiting() {
  showScreen("waiting");
  const cameraPromise = camera.start(config.ui);
  try {
    await cameraPromise;
    camera.attach();
    await loadAndStartDetection("waitingVideo");
  } catch (error) {
    setCameraStatus("unavailable");
    setDetectionStatus("failed", error);
  }
}
async function retryDetection() {
  if (!camera.getStream()) {
    const cameraPromise = camera.start(config.ui);
    try { await cameraPromise; } catch { return; }
  }
  camera.attach();
  await loadAndStartDetection("waitingVideo");
}

async function boot() {
  try {
    config = await loadConfig();
    texts = config.texts;
    applyText(document, texts);
    document.documentElement.lang = config.ui.language === "en" ? "en" : "ko";
    uiEnergy = createSignalEnergy(config.game.signal, updateEnergy);
    uiEnergy.reset();
    $("createRoom").addEventListener("click", createRoom);
    $("joinRoom").addEventListener("click", joinRoom);
    $("roomCodeInput").addEventListener("input", event => {
      event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    });
    $("copyRoomCode").addEventListener("click", async () => {
      const code = multiplayer.getIdentity().roomCode;
      try {
        await navigator.clipboard.writeText(code);
        setMessage($("waitingMessage"), t("waiting.copySuccess"));
      } catch {
        setMessage($("waitingMessage"), t("waiting.copyFailed"));
      }
    });
    $("startMatch").addEventListener("click", () => multiplayer.startMatch(config.game.match.durationSeconds));
    $("enterFullscreen").addEventListener("click", enterGameDisplayMode);
    $("leaveWaiting").addEventListener("click", leaveToLobby);
    $("returnLobby").addEventListener("click", leaveToLobby);
    $("playAgain").addEventListener("click", resumeWaiting);
    $("retryDetection").addEventListener("click", retryDetection);
    $("backToRoom").addEventListener("click", leaveToLobby);
    window.setInterval(updateTimer, 250);
    status("offline");
  } catch (error) {
    console.error(error);
    document.body.innerHTML = '<main class="app-shell"><p class="eyebrow">FIELDLINK</p><h1>초기 설정을 불러오지 못했습니다.</h1><p class="intro-description">config 폴더의 JSON 파일을 확인하고 페이지를 새로고침하세요.</p></main>';
  }
}
window.addEventListener("pagehide", () => {
  stopEnergyTicker();
  detector.dispose();
  camera.stop();
  void multiplayer.leave();
});
boot();
