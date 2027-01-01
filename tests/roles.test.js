import assert from "node:assert/strict";
import test from "node:test";

import { commandsNote, instructionsOf } from "../lib/chat/buildSystemPrompt.js";
import { ABOUT, MAX_ROLE_TEXT, readRole, rolesOf } from "../lib/roles/roles.js";

const pane = (fields) => ({
  AIstate: { act: "", mode: "" },
  systemPrompt: "",
  roles: rolesOf(),
  ...fields,
});

test("a person's text replaces the built-in one, and added roles come last", () => {
  const roles = rolesOf([
    { key: "mine", name: "Mine", text: "MINE" },
    { key: "coder", name: "Coder", text: "CHANGED" },
  ]);

  const coder = roles.find(({ key }) => key === "coder");

  assert.equal(coder.text, "CHANGED");
  assert.equal(coder.isBuiltIn && coder.isChanged, true);
  assert.equal(roles.at(-1).key, "mine");
  assert.equal(roles.at(-1).isBuiltIn, false);
  assert.equal(rolesOf().find(({ key }) => key === "coder").isChanged, false);
});

test("every chat is told where the model runs, and can have a role", () => {
  assert.match(instructionsOf(pane()), /OwnAI Studio/);

  const withRole = instructionsOf(
    pane({ AIstate: { act: "builder", mode: "" } }),
  );

  assert.match(withRole, /sandbox folder/);

  // Of a role that was deleted.
  assert.equal(
    instructionsOf(pane({ AIstate: { act: "gone", mode: "" } })),
    instructionsOf(pane()),
  );
});

test("the text for every chat can be emptied", () => {
  const roles = rolesOf([{ key: ABOUT, name: "Every chat", text: "" }]);

  assert.equal(instructionsOf(pane({ roles })), commandsNote({}));
});

test("the model is told whether commands are on in this chat", () => {
  assert.match(commandsNote({ runCommands: true, canRunCommands: true }), /are on/);
  assert.match(commandsNote({ canRunCommands: true }), /are off.*terminal button/);
  assert.match(commandsNote({}), /are off.*an admin/);
});

test("roles that are sent are checked", () => {
  assert.deepEqual(readRole({ name: " A ", text: " B " }), {
    role: { name: "A", text: "B" },
  });
  assert.ok(readRole({ name: "", text: "B" }).problem);
  assert.ok(readRole({ name: "A", text: " " }).problem);
  assert.ok(readRole({ key: ABOUT, name: "A", text: "" }).role);
  assert.ok(readRole({ name: "A", text: { $ne: 1 } }).problem);
  assert.ok(readRole({ name: "A", text: "x".repeat(MAX_ROLE_TEXT + 1) }).problem);
  assert.ok(readRole().problem);
});
