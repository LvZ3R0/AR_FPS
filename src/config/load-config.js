const root = new URL("../../config/", import.meta.url);
async function readJson(file) {
  const response = await fetch(new URL(file, root), { cache: "no-cache" });
  if (!response.ok) throw new Error(`Config load failed: ${file} (${response.status})`);
  return response.json();
}
export async function loadConfig() {
  const [ui, game, assets, ko, en] = await Promise.all([
    readJson("ui.json"), readJson("game.json"), readJson("assets.json"),
    readJson("texts.ko.json"), readJson("texts.en.json")
  ]);
  const language = ui.language === "en" ? "en" : "ko";
  return { ui, game, assets, texts: language === "en" ? en : ko };
}
export function getText(texts, key, variables = {}) {
  const value = key.split(".").reduce((current, part) => current?.[part], texts);
  if (typeof value !== "string") return key;
  return value.replace(/\{(\w+)\}/g, (_, name) => String(variables[name] ?? ""));
}
export function applyText(rootElement, texts) {
  rootElement.querySelectorAll("[data-i18n]").forEach((element) => {
    const value = getText(texts, element.dataset.i18n);
    if (value !== element.dataset.i18n) element.textContent = value;
  });
}
