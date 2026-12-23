import test from "node:test";
import assert from "node:assert/strict";
import { createMultiplayer } from "../src/core/multiplayer.js";

class Emitter {
  constructor() { this.listeners = new Map(); }
  on(event, callback) {
    const callbacks = this.listeners.get(event) || [];
    callbacks.push(callback);
    this.listeners.set(event, callbacks);
    return this;
  }
  emit(event, value) {
    for (const callback of this.listeners.get(event) || []) callback(value);
  }
}

class FakeConnection extends Emitter {
  constructor(owner, remote, remoteId) {
    super();
    this.owner = owner;
    this.remote = remote;
    this.peer = remoteId;
    this.open = false;
    this.other = null;
    this.closed = false;
  }
  send(packet) {
    if (!this.open || !this.other?.open) throw new Error("Connection is not open");
    const copy = structuredClone(packet);
    queueMicrotask(() => this.other?.emit("data", copy));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.emit("close");
    if (this.other && !this.other.closed) {
      this.other.closed = true;
      this.other.open = false;
      this.other.emit("close");
    }
  }
}

let guestSequence = 0;
class FakePeer extends Emitter {
  static instances = new Map();
  constructor(id) {
    super();
    this.id = id || `test-guest-${++guestSequence}`;
    this.destroyed = false;
    if (FakePeer.instances.has(this.id)) {
      queueMicrotask(() => this.emit("error", new Error("Peer ID is already taken")));
      return;
    }
    FakePeer.instances.set(this.id, this);
    queueMicrotask(() => this.emit("open", this.id));
  }
  connect(targetId) {
    const target = FakePeer.instances.get(targetId);
    const local = new FakeConnection(this, target, targetId);
    if (!target || target.destroyed) {
      queueMicrotask(() => local.emit("error", new Error("Peer not found")));
      return local;
    }
    const remote = new FakeConnection(target, this, this.id);
    local.other = remote;
    remote.other = local;
    local.open = remote.open = true;
    queueMicrotask(() => {
      target.emit("connection", remote);
      remote.emit("open");
      local.emit("open");
    });
    return local;
  }
  destroy() {
    this.destroyed = true;
    if (FakePeer.instances.get(this.id) === this) FakePeer.instances.delete(this.id);
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test("host and guest join, receive room snapshots, and exchange signals both ways", async () => {
  FakePeer.instances.clear();
  const hostEvents = [];
  const guestEvents = [];
  const host = createMultiplayer({
    PeerClass: FakePeer,
    onSignal: event => hostEvents.push(event),
    onSignalSent: name => hostEvents.push({ type: "sent", name })
  });
  const guest = createMultiplayer({
    PeerClass: FakePeer,
    onSignal: event => guestEvents.push(event),
    onSignalSent: name => guestEvents.push({ type: "sent", name })
  });

  try {
    const room = await host.createRoom("HOST", { codeLength: 6, maxPlayers: 4, loadout: { equipment: "echo", ability: "overclock" } });
    assert.equal(room.roomCode.length, 6);

    await guest.joinRoom(room.roomCode, "GUEST", { equipment: "anchor", ability: "reserve" });
    await settle();

    const hostState = host.getSnapshot();
    const guestState = guest.getSnapshot();
    assert.equal(hostState.players.length, 2, "host should list both players");
    assert.equal(guestState.players.length, 2, "guest should receive both players");
    assert.equal(hostState.players.some(player => player.name === "GUEST"), true);\n    assert.equal(hostState.players.find(player => player.name === "HOST").equipment, "echo");\n    assert.equal(hostState.players.find(player => player.name === "GUEST").ability, "reserve");\n    assert.equal(guestState.players.find(player => player.name === "HOST").ability, "overclock");
    assert.equal(guestState.players.some(player => player.name === "HOST"), true);

    const guestId = hostState.players.find(player => player.name === "GUEST").id;
    assert.equal(host.startMatch(60), true);
    await settle();
    assert.equal(guest.getSnapshot().running, true, "guest should receive match start");

    assert.equal(host.sendSignal(guestId), true);
    await settle();
    assert.equal(guestEvents.some(event => event.from?.name === "HOST"), true,
      "guest should receive host signal");

    assert.equal(guest.sendSignal("host"), true);
    await settle();
    assert.equal(hostEvents.some(event => event.from?.name === "GUEST"), true,
      "host should receive guest signal");
    assert.equal(guestEvents.some(event => event.type === "sent" && event.name === "HOST"), true,
      "guest should receive signal confirmation");
  } finally {
    await guest.leave();
    await host.leave();
  }
});
