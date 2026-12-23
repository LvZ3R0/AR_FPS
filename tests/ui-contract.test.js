import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const ko = JSON.parse(readFileSync(new URL("../config/texts.ko.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../config/texts.en.json", import.meta.url), "utf8"));

function nestedValue(object, path) {
  return path.split(".").reduce((value, part) => value?.[part], object);
}

test("all DOM IDs used by main.js exist exactly once", () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(duplicates, [], "HTML contains duplicate IDs");
  const usedIds = [...main.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  const missing = [...new Set(usedIds)].filter(id => !ids.includes(id));
  assert.deepEqual(missing, [], "main.js references missing HTML IDs");
});

test("every HTML translation key exists in Korean and English", () => {
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(match => match[1]);
  const missing = [...new Set(keys)].filter(key =>
    typeof nestedValue(ko, key) !== "string" || typeof nestedValue(en, key) !== "string"
  );
  assert.deepEqual(missing, [], "Missing translation keys");
});

test("loadout configuration has unique equipment and ability IDs", () => {
  const game = JSON.parse(readFileSync(new URL("../config/game.json", import.meta.url), "utf8"));
  for (const group of ["equipment", "abilities"]) {
    const values = game.loadout[group];
    assert.ok(Array.isArray(values) && values.length >= 2, `${group} should contain selectable options`);
    const ids = values.map(item => item.id);
    assert.equal(new Set(ids).size, ids.length, `${group} IDs must be unique`);
    assert.ok(values.every(item => item.nameKey && item.descriptionKey));
  }
});
