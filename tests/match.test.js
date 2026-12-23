import test from "node:test";
import assert from "node:assert/strict";
import { createSignalEnergy } from "../src/core/match.js";

test("energy can be spent, restored, and capped", () => {
  const updates = [];
  const energy = createSignalEnergy({
    energyMax: 100,
    energyRecoveryPerSecond: 0,
    energyCost: 8
  }, state => updates.push(state));

  energy.reset();
  assert.equal(energy.get().energy, 100);
  assert.equal(energy.consume(30), true);
  assert.equal(energy.get().energy, 70);
  assert.equal(energy.consume(75), false);
  assert.equal(energy.get().energy, 70);
  energy.restore(20);
  assert.equal(energy.get().energy, 90);
  energy.restore(50);
  assert.equal(energy.get().energy, 100);
  assert.ok(updates.length >= 4);
});
