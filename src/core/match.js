export function createSignalEnergy(settings = {}, onChange = () => {}) {
  const maximum = Number(settings.energyMax || 100);
  const cost = Number(settings.energyCost || 8);
  const recovery = Number(settings.energyRecoveryPerSecond || 4);
  const cooldown = Number(settings.cooldownMs || 900);
  let energy = maximum;
  let lastSentAt = 0;
  let lastUpdateAt = Date.now();
  function update() {
    const now = Date.now();
    const elapsed = Math.max(0, now - lastUpdateAt) / 1000;
    lastUpdateAt = now;
    energy = Math.min(maximum, energy + elapsed * recovery);
    onChange({ energy, maximum, percent: Math.round((energy / maximum) * 100) });
    return energy;
  }
  function consume() {
    update();
    const now = Date.now();
    if (now - lastSentAt < cooldown || energy < cost) return false;
    lastSentAt = now;
    energy = Math.max(0, energy - cost);
    onChange({ energy, maximum, percent: Math.round((energy / maximum) * 100) });
    return true;
  }
  function reset() {
    energy = maximum;
    lastSentAt = 0;
    lastUpdateAt = Date.now();
    update();
  }
  return { update, consume, reset, get: () => ({ energy, maximum, percent: Math.round((energy / maximum) * 100) }) };
}
