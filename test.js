const assert = require("node:assert/strict");
const { generateHintLabels, fuzzyMatch, fuzzyFilter, normalizeKey, resolveInputUrl } = require("./content.js");

assert.deepEqual(generateHintLabels(0), []);
const small = generateHintLabels(3);
assert.equal(small.length, 3);
assert.equal(new Set(small).size, 3);
assert.equal(small[0].length, 1);

const many = generateHintLabels(40);
assert.equal(many.length, 40);
assert.equal(new Set(many).size, 40);
assert.ok(many.every((l) => l.length === 2));

const forcedTwo = generateHintLabels(3, undefined, 2);
assert.equal(forcedTwo.length, 3);
assert.ok(forcedTwo.every((l) => l.length === 2));

assert.equal(fuzzyMatch("gh", "GitHub - Pull Requests"), true);
assert.equal(fuzzyMatch("gh pr", "GitHub - Pull Requests"), true);
assert.equal(fuzzyMatch("xyz", "GitHub"), false);

const ranked = fuzzyFilter(
  ["alpha beta gamma", "catppuccin-latte", "catppuccin-mocha", "my cat app"],
  "cat mo",
  (x) => x
);
assert.deepEqual(ranked, ["catppuccin-mocha"]);

const rankedSingle = fuzzyFilter(
  ["google.com/search?q=cat", "catppuccin-mocha", "my-other-cat"],
  "cat",
  (x) => x
);
assert.equal(rankedSingle[0], "catppuccin-mocha");

assert.equal(normalizeKey({ key: "d", ctrlKey: true, metaKey: false, altKey: false }), "C-d");
assert.equal(normalizeKey({ key: " ", ctrlKey: false, metaKey: false, altKey: false }), "Space");
assert.equal(normalizeKey({ key: "g", ctrlKey: false, metaKey: false, altKey: false }), "g");

assert.equal(resolveInputUrl("https://helix-editor.com"), "https://helix-editor.com");
assert.equal(resolveInputUrl("github.com/helix-editor"), "https://github.com/helix-editor");
assert.equal(resolveInputUrl("helix keybindings"), "https://www.google.com/search?q=helix%20keybindings");

console.log("helixium self-check passed");
