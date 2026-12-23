export function createSignalEnergy(settings = {}, onChange = () => {}) {
  const maximum = Number(settings.energyMax ?? 100);
  const recovery = Number(settings.energyRecoveryPerSecond ?? 4);
  let energy = maximum;
  let lastUpdateAt = Date.now();

  function publish() {
    const state = { energy, maximum, percent: Math.round((energy / maximum) * 100) };
    onChange(state);
    return state;
  }

  function update() {
    const now = Date.now();
    const elapsed = Math.max(0, now - lastUpdateAt) / 1000;
    lastUpdateAt = now;
    energy = Math.min(maximum, energy + elapsed * recovery);
    publish();
    return energy;
  }

  function consume(amount = settings.energyCost || 8) {
    update();
    const cost = Math.max(0, Number(amount) || 0);
    if (energy < cost) return false;
    energy = Math.max(0, energy - cost);
    publish();
    return true;
  }

  function restore(amount = 0) {
    update();
    energy = Math.min(maximum, energy + Math.max(0, Number(amount) || 0));
    publish();
    return energy;
  }

  function reset() {
    energy = maximum;
    lastUpdateAt = Date.now();
    publish();
  }

  return { update, consume, restore, reset, get: () => ({
    energy, maximum, percent: Math.round((energy / maximum) * 100)
  }) };
}
