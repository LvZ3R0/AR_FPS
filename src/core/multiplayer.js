const PEER_CDN = "https://esm.sh/peerjs@1.5.5";

export function createMultiplayer(callbacks = {}) {
  let PeerClass = callbacks.PeerClass || null;
  let peer = null;
  let host = false;
  let roomCode = "";
  let playerId = "";
  let playerName = "";
  let loadout = { equipment: "pulse", ability: "surge" };
  let maxPlayers = 4;
  let players = new Map();
  let connections = new Map();
  let hostConnection = null;
  let running = false;
  let endAt = 0;
  let clockHandle = 0;
  let heartbeatHandle = 0;
  let signalCooldowns = new Map();
  let rttMs = null;

  const safeName = value => String(value || "PLAYER").trim().slice(0, 16) || "PLAYER";
  const safeLoadout = value => ({
    equipment: String(value?.equipment || "pulse").slice(0, 24),
    ability: String(value?.ability || "surge").slice(0, 24)
  });
  const snapshot = () => ({
    type: "snapshot", roomCode, running, endAt,
    players: [...players.values()].map(player => ({ ...player })),
    maxPlayers
  });
  const emitDiagnostics = (state = "online") => callbacks.onDiagnostics?.({
    state, rttMs, peers: host ? connections.size : (hostConnection?.open ? 1 : 0), host
  });
  const emitPlayers = () => {
    callbacks.onPlayers?.([...players.values()].map(player => ({ ...player })), {
      host, roomCode, playerId, maxPlayers
    });
    emitDiagnostics(host ? (connections.size ? "online" : "waiting") : (hostConnection?.open ? "online" : "offline"));
  };
  const emitState = () => callbacks.onState?.(snapshot());
  const send = (connection, packet) => {
    if (connection?.open) {
      try { connection.send(packet); return true; } catch { return false; }
    }
    return false;
  };
  function broadcast() {
    const packet = snapshot();
    for (const connection of connections.values()) send(connection, packet);
    emitPlayers();
    emitState();
  }
  function stopClock() {
    if (clockHandle) clearInterval(clockHandle);
    clockHandle = 0;
  }
  function stopHeartbeat() {
    if (heartbeatHandle) globalThis.clearInterval(heartbeatHandle);
    heartbeatHandle = 0;
  }
  function startHeartbeat() {
    stopHeartbeat();
    heartbeatHandle = globalThis.setInterval(() => {
      if (!send(hostConnection, { type: "ping", sentAt: Date.now() })) {
        emitDiagnostics("offline");
      }
    }, 2500);
  }
  function startClock() {
    stopClock();
    clockHandle = globalThis.setInterval(() => {
      if (!running || Date.now() < endAt) return;
      running = false;
      stopClock();
      broadcast();
      callbacks.onMatchEnd?.(snapshot());
    }, 200);
  }
  async function loadPeerClass() {
    if (PeerClass) return PeerClass;
    try {
      const module = await import(PEER_CDN);
      PeerClass = module.Peer || module.default?.Peer || module.default;
      if (typeof PeerClass !== "function") throw new Error("PeerJS constructor not found.");
      return PeerClass;
    } catch (error) {
      callbacks.onError?.(error);
      throw error;
    }
  }
  function makeRoomCode(length = 6) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const values = new Uint32Array(length);
    crypto.getRandomValues(values);
    return [...values].map(value => alphabet[value % alphabet.length]).join("");
  }
  function addHostConnection(connection) {
    connection.on("data", packet => {
      if (!packet || typeof packet !== "object") return;
      if (packet.type === "ping") {
        send(connection, { type: "pong", sentAt: Number(packet.sentAt) || Date.now() });
        return;
      }
      if (packet.type === "hello") {
        const id = connection.peer;
        if (!players.has(id) && players.size >= maxPlayers) {
          send(connection, { type: "room-error", code: "full" });
          connection.close();
          return;
        }
        if (!players.has(id)) {
          const remoteLoadout = safeLoadout(packet.loadout);
          players.set(id, {
            id, name: safeName(packet.name), role: "player",
            equipment: remoteLoadout.equipment, ability: remoteLoadout.ability,
            signalsSent: 0, signalsReceived: 0
          });
          connections.set(id, connection);
          connection.on("close", () => {
            players.delete(id);
            connections.delete(id);
            broadcast();
          });
          connection.on("error", error => callbacks.onError?.(error));
        }
        send(connection, snapshot());
        broadcast();
        return;
      }
      if (packet.type === "signal-request") {
        deliverSignal(connection.peer, String(packet.targetId || ""));
      }
    });
    connection.on("error", error => callbacks.onError?.(error));
  }
  function deliverSignal(fromId, targetId) {
    const sender = players.get(fromId);
    const target = players.get(targetId);
    if (!sender || !target || fromId === targetId || !running) return false;
    const now = Date.now();
    const previous = signalCooldowns.get(fromId) || 0;
    if (now - previous < 900) return false;
    signalCooldowns.set(fromId, now);
    sender.signalsSent = Number(sender.signalsSent || 0) + 1;
    target.signalsReceived = Number(target.signalsReceived || 0) + 1;
    const event = {
      type: "signal-incoming",
      from: { id: sender.id, name: sender.name },
      to: target.id,
      at: now
    };
    if (targetId === playerId) callbacks.onSignal?.(event);
    else send(connections.get(targetId), event);
    if (fromId !== playerId) {
      send(connections.get(fromId), { type: "signal-confirmed", targetName: target.name });
    } else {
      callbacks.onSignalSent?.(target.name);
    }
    broadcast();
    return true;
  }
  function applyRemoteSnapshot(packet) {
    players = new Map((packet.players || []).map(item => [item.id, { ...item }]));
    running = Boolean(packet.running);
    endAt = Number(packet.endAt || 0);
    roomCode = packet.roomCode || roomCode;
    emitPlayers();
    emitState();
  }
  function addGuestConnection(connection) {
    hostConnection = connection;
    connection.on("open", () => {
      send(connection, { type: "hello", name: playerName, loadout });
      callbacks.onStatus?.("online");
      emitDiagnostics("online");
      startHeartbeat();
    });
    connection.on("data", packet => {
      if (!packet || typeof packet !== "object") return;
      if (packet.type === "snapshot") applyRemoteSnapshot(packet);
      if (packet.type === "signal-incoming") callbacks.onSignal?.(packet);
      if (packet.type === "signal-confirmed") callbacks.onSignalSent?.(packet.targetName);
      if (packet.type === "pong") {
        const sentAt = Number(packet.sentAt);
        rttMs = Number.isFinite(sentAt) ? Math.max(0, Date.now() - sentAt) : null;
        emitDiagnostics("online");
      }
      if (packet.type === "room-error" && packet.code === "full") {
        callbacks.onError?.(new Error("ROOM_FULL"));
        connection.close();
      }
      if (packet.type === "room-closed") callbacks.onClosed?.();
    });
    connection.on("close", () => {
      stopHeartbeat();
      callbacks.onStatus?.("offline");
      emitDiagnostics("offline");
      callbacks.onClosed?.();
    });
    connection.on("error", error => callbacks.onError?.(error));
  }

  async function createRoom(name, options = {}) {
    await leave();
    playerName = safeName(name);
    loadout = safeLoadout(options.loadout);
    maxPlayers = Number(options.maxPlayers || 4);
    host = true;
    roomCode = makeRoomCode(Number(options.codeLength || 6));
    playerId = "host";
    const Peer = await loadPeerClass();
    peer = new Peer(`fieldlink-${roomCode.toLowerCase()}`);
    return new Promise((resolve, reject) => {
      let settled = false;
      peer.on("open", () => {
        players.set(playerId, {
          id: playerId, name: playerName, role: "host",
          equipment: loadout.equipment, ability: loadout.ability,
          signalsSent: 0, signalsReceived: 0
        });
        callbacks.onStatus?.("online");
        emitPlayers();
        emitState();
        settled = true;
        resolve({ roomCode, playerId });
      });
      peer.on("connection", addHostConnection);
      peer.on("error", error => {
        callbacks.onStatus?.("error");
        callbacks.onError?.(error);
        if (!settled) { settled = true; reject(error); }
      });
      peer.on("disconnected", () => {
        callbacks.onStatus?.("offline");
        emitDiagnostics("offline");
      });
    });
  }

  async function joinRoom(code, name, selectedLoadout = {}) {
    await leave();
    playerName = safeName(name);
    loadout = safeLoadout(selectedLoadout);
    roomCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (roomCode.length !== 6) throw new Error("INVALID_ROOM_CODE");
    host = false;
    const Peer = await loadPeerClass();
    peer = new Peer();
    return new Promise((resolve, reject) => {
      let settled = false;
      peer.on("open", id => {
        playerId = id;
        const connection = peer.connect(`fieldlink-${roomCode.toLowerCase()}`, { reliable: true });
        addGuestConnection(connection);
        connection.on("open", () => {
          if (!settled) { settled = true; resolve({ roomCode, playerId }); }
        });
        connection.on("error", error => {
          callbacks.onError?.(error);
          if (!settled) { settled = true; reject(error); }
        });
        globalThis.setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error("ROOM_TIMEOUT"));
          }
        }, 12000);
      });
      peer.on("error", error => {
        callbacks.onStatus?.("error");
        callbacks.onError?.(error);
        if (!settled) { settled = true; reject(error); }
      });
      peer.on("disconnected", () => callbacks.onStatus?.("offline"));
    });
  }

  function startMatch(seconds = 60) {
    if (!host || players.size < 2 || running) return false;
    running = true;
    endAt = Date.now() + Math.max(10, Number(seconds)) * 1000;
    startClock();
    broadcast();
    return true;
  }

  function sendSignal(targetId) {
    if (!running || !targetId || targetId === playerId) return false;
    if (host) return deliverSignal(playerId, targetId);
    return send(hostConnection, { type: "signal-request", targetId });
  }

  async function leave() {
    stopClock();
    stopHeartbeat();
    if (host) {
      for (const connection of connections.values()) send(connection, { type: "room-closed" });
    }
    for (const connection of connections.values()) {
      try { connection.close(); } catch {}
    }
    try { hostConnection?.close(); } catch {}
    try { peer?.destroy(); } catch {}
    peer = null;
    hostConnection = null;
    connections = new Map();
    players = new Map();
    signalCooldowns = new Map();
    host = false;
    roomCode = "";
    playerId = "";
    playerName = "";
    loadout = { equipment: "pulse", ability: "surge" };
    running = false;
    endAt = 0;
    rttMs = null;
    emitPlayers();
    callbacks.onStatus?.("offline");
  }

  function getSnapshot() { return snapshot(); }
  function getIdentity() { return { host, roomCode, playerId, playerName, loadout: { ...loadout } }; }
  function getDiagnostics() {
    return { state: host ? (connections.size ? "online" : "waiting") : (hostConnection?.open ? "online" : "offline"), rttMs, peers: host ? connections.size : (hostConnection?.open ? 1 : 0), host };
  }
  return { createRoom, joinRoom, startMatch, sendSignal, leave, getSnapshot, getIdentity, getDiagnostics };
}
