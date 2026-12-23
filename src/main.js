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
let isTraining = false;
let lastSessionWasTraining = false;
let trainingEndAt = 0;
let trainingScore = 0;
let trainingPulses = 0;
let selectedEquipmentId = "pulse";
let selectedAbilityId = "surge";
let lastEquipmentAt = 0;
let abilityReadyAt = 0;
let abilityBoostUntil = 0;
let freePulseNext = false;
let networkState = "offline";
let networkRtt = null;

function t(key, variables = {}) { return getText(texts, key, variables); }
function setMessage(element, message) { if (element) element.textContent = message; }
function equipmentOptions() { return config?.game?.loadout?.equipment || []; }
function abilityOptions() { return config?.game?.loadout?.abilities || []; }
function selectedEquipment() {
  return equipmentOptions().find(item => item.id === selectedEquipmentId) || equipmentOptions()[0];
}
function selectedAbility() {
  return abilityOptions().find(item => item.id === selectedAbilityId) || abilityOptions()[0];
}
function optionLabel(option) { return option ? t(option.nameKey) : "—"; }
function optionDescription(option) { return option ? t(option.descriptionKey) : ""; }
function selectedLoadout() {
  return { equipment: selectedEquipmentId, ability: selectedAbilityId };
}
function loadoutLabel(player) {
  const equipment = t(`loadout.equipment.${player.equipment || "pulse"}.name`);
  const ability = t(`loadout.ability.${player.ability || "surge"}.name`);
  return `${equipment}  /  ${ability}`;
}
function populateLoadoutSelect(select, options, selectedId) {
  select.replaceChildren();
  options.forEach(option => {
    const element = document.createElement("option");
    element.value = option.id;
    element.textContent = optionLabel(option);
    select.append(element);
  });
  select.value = selectedId;
}
function updateLoadoutUI() {
  const equipment = selectedEquipment();
  const ability = selectedAbility();
  if (!equipment || !ability) return;
  $("equipmentDescription").textContent = optionDescription(equipment);
  $("abilityDescription").textContent = optionDescription(ability);
  $("gameEquipmentName").textContent = optionLabel(equipment);
  $("gameEquipmentDescription").textContent = optionDescription(equipment);
  $("gameAbilityName").textContent = optionLabel(ability);
  $("gameAbilityDescription").textContent = optionDescription(ability);
  $("roomLoadoutSummary").textContent = t("loadout.selectedSummary", {
    equipment: optionLabel(equipment), ability: optionLabel(ability)
  });
  updateGameControls();
}
function setNetworkDiagnostics(diagnostics = {}) {
  networkState = diagnostics.state || "offline";
  networkRtt = Number.isFinite(diagnostics.rttMs) ? diagnostics.rttMs : null;
  const labelKey = networkState === "online" ? "network.online" :
    networkState === "waiting" ? "network.waiting" : "network.offline";
  const label = t(labelKey);
  const latency = networkRtt === null ? "— ms" : `${Math.round(networkRtt)} ms`;
  if ($("roomNetworkStatus")) $("roomNetworkStatus").textContent = label;
  if ($("roomNetworkRtt")) $("roomNetworkRtt").textContent = latency;
  if ($("gameNetworkStatus")) $("gameNetworkStatus").textContent = label;
  if ($("gameNetworkRtt")) $("gameNetworkRtt").textContent = latency;
}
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
  if (!fullscreenEntered && !standalone) setMessage($("signalFeedback"), t("fullscreen.iosHint"));
  else setMessage($("signalFeedback"), t("fullscreen.enabled"));
}
function exitGameDisplayMode() {
  try { screen.orientation?.unlock?.(); } catch {}
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}
function status(kind) {
  const key = kind === "online" ? "status.online" :
    kind === "connecting" ? "status.connecting" :
    kind === "error" ? "status.error" : "status.offline";
  setConnectionStatus(kind, t(key));
}
function setCameraStatus(kind) {
  const keys = {
    starting: "camera.starting", ready: "camera.ready",
    denied: "camera.denied", unsupported: "camera.unsupported",
    unavailable: "camera.unavailable"
  };
  if ($("cameraStatus")) $("cameraStatus").textContent = keys[kind] ? t(keys[kind]) : "CAMERA OFF";
  if ($("waitingCameraPlaceholder")) $("waitingCameraPlaceholder").hidden = kind === "ready";
  if ($("gameCameraPlaceholder")) $("gameCameraPlaceholder").hidden = kind === "ready";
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
  if (!camera.getStream() || !detectorReady) return false;
  const video = $(videoId);
  return video ? detector.start(video, config.ui.personDetection) : false;
}
async function loadAndStartDetection(videoId) {
  if (!camera.getStream()) return false;
  const loaded = await detector.load(config.ui.personDetection);
  if (!loaded) return false;
  camera.attach();
  const activeScreen = document.querySelector('[data-screen="game"]:not([hidden])') ? "gameVideo" : videoId;
  return startDetectionFor(activeScreen);
}
const camera = createCamera({ onStatus: setCameraStatus });
const detector = createPersonDetection({ onStatus: setDetectionStatus, onCount: setPersonCount });

const multiplayer = createMultiplayer({
  onStatus: status,
  onDiagnostics: setNetworkDiagnostics,
  onError: error => {
    console.error("Multiplayer:", error);
    if (error?.message === "ROOM_FULL") setMessage($("waitingMessage"), t("waiting.roomFull"));
    else if (error?.message === "ROOM_TIMEOUT") setMessage($("lobbyMessage"), t("errors.network"));
    else if (error) setMessage($("lobbyMessage"), error.message || t("errors.network"));
  },
  onClosed: () => {
    status("offline");
    setNetworkDiagnostics({ state: "offline" });
    setMessage($("waitingMessage"), t("waiting.closed"));
  },
  onPlayers: (players, identity) => {
    currentPlayers = players.map(player => ({ ...player, loadoutLabel: loadoutLabel(player) }));
    const labels = {
      empty: t("waiting.hostHint"), you: t("player.you"), host: t("player.host"),
      connected: t("player.connected"), guest: t("player.guest"),
      training: t("player.training"), sendSignal: t("game.sendSignal"),
      sentCount: t("game.sentCount")
    };
    renderPlayers($("waitingPlayers"), currentPlayers, {
      myId: identity.playerId, texts: labels
    });
    renderPlayers($("gamePlayers"), currentPlayers, {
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
    $("signalFeedback").classList.remove("signal-flash");
    void $("signalFeedback").offsetWidth;
    $("signalFeedback").classList.add("signal-flash");
  },
  onSignalSent: targetName => setMessage($("signalFeedback"), t("game.signalSent") + (targetName ? ` · ${targetName}` : ""))
});

function handleState(snapshot) {
  const nowRunning = Boolean(snapshot.running);
  if (nowRunning && !previousRunning) {
    isTraining = false;
    lastSessionWasTraining = false;
    uiEnergy.reset();
    lastEquipmentAt = 0;
    abilityReadyAt = 0;
    abilityBoostUntil = 0;
    freePulseNext = false;
    showScreen("game");
    camera.attach();
    startDetectionFor("gameVideo");
    $("sessionModeLabel").textContent = t("game.title");
    $("gamePlayerIdentity").textContent = `PLAYER / ${multiplayer.getIdentity().playerName || "LOCAL"}`;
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
      guest: t("player.guest"), training: t("player.training"),
      sent: t("game.sentCount"), received: t("game.receivedCount")
    });
    $("resultTitle").textContent = t("result.title");
    $("resultDescription").textContent = t("result.description");
    $("resultSummary").textContent = t("result.summary", {
      count: currentPlayers.reduce((sum, player) => sum + Number(player.signalsSent || 0), 0),
      score: currentPlayers.reduce((sum, player) => sum + Number(player.signalsReceived || 0), 0)
    });
    showScreen("result");
  }
  previousRunning = nowRunning;
  updateTimer();
}
function updateTimer() {
  if (!$("matchTimer")) return;
  if (isTraining) {
    const remaining = Math.max(0, trainingEndAt - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    $("matchTimer").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    if (remaining <= 0) finishTraining();
    return;
  }
  const state = multiplayer.getSnapshot();
  const remaining = state.running ? Math.max(0, state.endAt - Date.now()) : 0;
  const seconds = Math.ceil(remaining / 1000);
  $("matchTimer").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function updateEnergy(value) {
  if ($("energyValue")) $("energyValue").textContent = `${value.percent}%`;
  if ($("energyFill")) $("energyFill").style.width = `${value.percent}%`;
}
function startEnergyTicker() {
  stopEnergyTicker();
  energyTimer = globalThis.setInterval(() => {
    uiEnergy.update();
    updateGameControls();
  }, 250);
}
function stopEnergyTicker() {
  if (energyTimer) globalThis.clearInterval(energyTimer);
  energyTimer = 0;
}
function updateGameControls() {
  if (!config || !selectedEquipment() || !selectedAbility()) return;
  const now = Date.now();
  const equipment = selectedEquipment();
  const boostActive = now < abilityBoostUntil;
  const cooldownMs = Math.max(900, equipment.cooldownMs * (boostActive ? 0.6 : 1));
  const equipmentRemaining = Math.max(0, lastEquipmentAt + cooldownMs - now);
  $("equipmentCooldown").textContent = equipmentRemaining > 0
    ? t("loadout.cooldown", { seconds: Math.ceil(equipmentRemaining / 1000) })
    : t("loadout.ready");
  const abilityRemaining = Math.max(0, abilityReadyAt - now);
  $("abilityCooldown").textContent = abilityRemaining > 0
    ? t("loadout.cooldown", { seconds: Math.ceil(abilityRemaining / 1000) })
    : t("loadout.ready");
  $("useAbility").disabled = abilityRemaining > 0;
}
function effectiveEquipmentCost() {
  if (freePulseNext) return 0;
  const cost = selectedEquipment()?.energyCost ?? 8;
  return Math.ceil(Date.now() < abilityBoostUntil ? cost * 0.5 : cost);
}
function sendSignalTo(targetId) {
  if (!isTraining && !multiplayer.getSnapshot().running) return;
  const equipment = selectedEquipment();
  if (!equipment) return;
  const now = Date.now();
  const boostActive = now < abilityBoostUntil;
  const cooldownMs = Math.max(900, equipment.cooldownMs * (boostActive ? 0.6 : 1));
  if (now - lastEquipmentAt < cooldownMs) {
    setMessage($("signalFeedback"), t("game.equipmentCooldown"));
    return;
  }
  const cost = effectiveEquipmentCost();
  if (uiEnergy.get().energy < cost) {
    setMessage($("signalFeedback"), t("game.lowEnergy"));
    return;
  }

  if (isTraining) {
    if (targetId !== "training-node") return;
    uiEnergy.consume(cost);
    lastEquipmentAt = now;
    freePulseNext = false;
    trainingPulses += 1;
    trainingScore += 100;
    setMessage($("signalFeedback"), t("training.score", { score: trainingScore, count: trainingPulses }));
    $("gamePlayers").querySelector(".player-count")?.replaceChildren(document.createTextNode(String(trainingPulses)));
    updateGameControls();
    return;
  }

  const sent = multiplayer.sendSignal(targetId);
  if (!sent) {
    setMessage($("signalFeedback"), t("game.selfTarget"));
    return;
  }
  uiEnergy.consume(cost);
  lastEquipmentAt = now;
  freePulseNext = false;
  updateGameControls();
}
function useAbility() {
  const ability = selectedAbility();
  if (!ability || Date.now() < abilityReadyAt) return;
  const now = Date.now();
  abilityReadyAt = now + Number(ability.cooldownMs || 20000);
  if (ability.effect === "restore") {
    uiEnergy.restore(Number(ability.amount || 30));
    setMessage($("signalFeedback"), `${optionLabel(ability)} · +${ability.amount} ENERGY`);
  } else if (ability.effect === "discount") {
    abilityBoostUntil = now + Number(ability.durationMs || 10000);
    setMessage($("signalFeedback"), `${optionLabel(ability)} · ACTIVE`);
  } else if (ability.effect === "freePulse") {
    freePulseNext = true;
    setMessage($("signalFeedback"), `${optionLabel(ability)} · NEXT SIGNAL FREE`);
  }
  updateGameControls();
}
function finishTraining() {
  if (!isTraining) return;
  isTraining = false;
  lastSessionWasTraining = true;
  exitGameDisplayMode();
  stopEnergyTicker();
  detector.stop();
  camera.stop();
  const localPlayer = {
    id: "local-training", name: $("nickname").value.trim() || "PLAYER",
    role: "training", equipment: selectedEquipmentId, ability: selectedAbilityId,
    loadoutLabel: loadoutLabel({ equipment: selectedEquipmentId, ability: selectedAbilityId }),
    signalsSent: trainingPulses, signalsReceived: 0
  };
  renderResults($("resultPlayers"), [localPlayer], {
    you: t("player.you"), training: t("player.training"),
    sent: t("game.sentCount"), received: t("game.receivedCount")
  });
  $("resultTitle").textContent = t("training.title");
  $("resultDescription").textContent = t("training.result", { score: trainingScore, count: trainingPulses });
  $("resultSummary").textContent = t("result.summary", { count: trainingPulses, score: trainingScore });
  showScreen("result");
}
async function startTraining() {
  isTraining = true;
  lastSessionWasTraining = true;
  previousRunning = false;
  trainingScore = 0;
  trainingPulses = 0;
  trainingEndAt = Date.now() + Number(config.game.match.trainingDurationSeconds || 90) * 1000;
  lastEquipmentAt = 0;
  abilityReadyAt = 0;
  abilityBoostUntil = 0;
  freePulseNext = false;
  uiEnergy.reset();
  setNetworkDiagnostics({ state: "offline" });
  $("sessionModeLabel").textContent = t("training.mode");
  $("gamePlayerIdentity").textContent = "PLAYER / SOLO";
  const trainingNode = [{
    id: "training-node", name: t("training.node"), role: "training",
    equipment: selectedEquipmentId, ability: selectedAbilityId,
    signalsSent: trainingPulses, signalsReceived: 0
  }];
  renderPlayers($("gamePlayers"), trainingNode, {
    myId: "local", interactive: true,
    texts: { training: t("player.training"), sendSignal: t("game.sendSignal") },
    onSignal: sendSignalTo
  });
  $("gamePlayerCount").textContent = "01 / LOCAL";
  setMessage($("signalFeedback"), t("training.ready"));
  showScreen("game");
  startEnergyTicker();
  try {
    await camera.start(config.ui);
    camera.attach();
    await loadAndStartDetection("gameVideo");
  } catch (error) {
    console.warn("Training camera unavailable:", error);
    setCameraStatus("unavailable");
    setDetectionStatus("failed", error);
  }
  updateGameControls();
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
  const cameraPromise = camera.start(config.ui);
  const cameraTask = prepareRoomCamera(cameraPromise);
  try {
    const result = await multiplayer.createRoom(name, { ...config.game.room, loadout: selectedLoadout() });
    $("roomCodeDisplay").textContent = result.roomCode;
    await cameraTask;
  } catch (error) {
    await cameraTask;
    await multiplayer.leave();
    detector.stop();
    camera.stop();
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
  const cameraPromise = camera.start(config.ui);
  const cameraTask = prepareRoomCamera(cameraPromise);
  try {
    await multiplayer.joinRoom(code, name, selectedLoadout());
    await cameraTask;
  } catch (error) {
    await cameraTask;
    await multiplayer.leave();
    detector.stop();
    camera.stop();
    showScreen("lobby");
    setMessage($("lobbyMessage"), error?.message || t("errors.network"));
    status("error");
  } finally {
    setRoomButtonsBusy(false);
  }
}
async function leaveToLobby() {
  exitGameDisplayMode();
  isTraining = false;
  stopEnergyTicker();
  detector.stop();
  camera.stop();
  await multiplayer.leave();
  previousRunning = false;
  currentPlayers = [];
  showScreen("lobby");
  status("offline");
  setNetworkDiagnostics({ state: "offline" });
  setMessage($("lobbyMessage"), t("lobby.hint"));
}
async function resumeWaiting() {
  if (lastSessionWasTraining) {
    await startTraining();
    return;
  }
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
    try { await camera.start(config.ui); } catch { return; }
  }
  camera.attach();
  await loadAndStartDetection("waitingVideo");
}
function openScanner() { $("scannerOverlay").hidden = false; }
function closeScanner() { $("scannerOverlay").hidden = true; }

async function boot() {
  try {
    config = await loadConfig();
    texts = config.texts;
    if (config.assets.icons.brand) $("brandMark").src = config.assets.icons.brand;
    if (config.assets.images.sensorCalibration) $("sensorCalibrationImage").src = config.assets.images.sensorCalibration;
    applyText(document, texts);
    document.documentElement.lang = config.ui.language === "en" ? "en" : "ko";
    selectedEquipmentId = config.game.loadout.defaultEquipment || "pulse";
    selectedAbilityId = config.game.loadout.defaultAbility || "surge";
    populateLoadoutSelect($("equipmentSelect"), equipmentOptions(), selectedEquipmentId);
    populateLoadoutSelect($("abilitySelect"), abilityOptions(), selectedAbilityId);
    uiEnergy = createSignalEnergy(config.game.signal, updateEnergy);
    uiEnergy.reset();
    updateLoadoutUI();

    $("equipmentSelect").addEventListener("change", event => {
      selectedEquipmentId = event.target.value;
      updateLoadoutUI();
    });
    $("abilitySelect").addEventListener("change", event => {
      selectedAbilityId = event.target.value;
      updateLoadoutUI();
    });
    $("createRoom").addEventListener("click", createRoom);
    $("joinRoom").addEventListener("click", joinRoom);
    $("startTraining").addEventListener("click", startTraining);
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
    $("useAbility").addEventListener("click", useAbility);
    $("previewScanner").addEventListener("click", openScanner);
    $("toggleScanner").addEventListener("click", openScanner);
    $("closeScanner").addEventListener("click", closeScanner);
    $("scannerOverlay").addEventListener("click", event => {
      if (event.target === $("scannerOverlay")) closeScanner();
    });
    window.addEventListener("keydown", event => {
      if (event.key === "Escape") closeScanner();
    });
    globalThis.setInterval(updateTimer, 250);
    globalThis.setInterval(updateGameControls, 250);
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
