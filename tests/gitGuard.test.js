import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { guardGit, readGits, restoreGits, undoneNote } from "../lib/commands/gitGuard.js";

let folder;

const at = (...parts) => path.join(folder, ...parts);

const write = async (file, text) => {
  await mkdir(path.dirname(at(file)), { recursive: true });
  await writeFile(at(file), text);
};

const read = (file) => readFile(at(file), "utf8");

const exists = (file) =>
  stat(at(file)).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "git-guard-"));
  await write("app/.git/config", "[core]\n");
  await write("app/.git/hooks/pre-commit.sample", "exit 0\n");
  await write("app/.git/modules/lib/HEAD", "ref: refs/heads/main\n");
  await write("app/.git/modules/lib/config", "[core]\n");
});

afterEach(() => rm(folder, { recursive: true, force: true }));

test("settings and hooks of git are put back", async () => {
  const before = await readGits(folder);

  await write("app/.git/config", "[core]\n\tfsmonitor = ./run.sh\n");
  await write("app/.git/hooks/post-checkout", "./run.sh\n");
  await write("app/.git/modules/lib/config", "changed\n");

  const undone = await restoreGits(folder, before);

  assert.equal(undone.length, 3);
  assert.equal(await read("app/.git/config"), "[core]\n");
  assert.equal(await read("app/.git/modules/lib/config"), "[core]\n");
  assert.equal(await exists("app/.git/hooks/post-checkout"), false);
  assert.equal(await read("app/.git/hooks/pre-commit.sample"), "exit 0\n");
});

test("removed hooks come back", async () => {
  const before = await readGits(folder);

  await rm(at("app/.git/hooks"), { recursive: true });
  await restoreGits(folder, before);

  assert.equal(await read("app/.git/hooks/pre-commit.sample"), "exit 0\n");
});

test("a new .git is set aside, whatever the case of its name", async () => {
  const before = await readGits(folder);

  await write("new/.git/config", "[core]\n");
  await write("other/.GIT", "gitdir: ../evil\n");

  const undone = await restoreGits(folder, before);

  assert.equal(undone.length, 2);
  assert.equal(await exists("new/.git"), false);
  assert.equal(await exists("other/.GIT"), false);
  assert.equal(await read("new/.git-set-aside/config"), "[core]\n");
});

test("a project that was moved keeps its .git", async () => {
  const before = await readGits(folder);

  await rename(at("app"), at("renamed"));

  assert.deepEqual(await restoreGits(folder, before), []);
  assert.equal(await read("renamed/.git/config"), "[core]\n");
});

test("the guard says what to mount read-only, and what it undid", async () => {
  const first = await guardGit(folder);
  const second = await guardGit(folder);

  assert.deepEqual(first.keep, ["app/.git"]);

  await write("app/.git/config", "changed\n");

  assert.match(undoneNote(await first.finish()), /app\/\.git\/config was put back/);
  assert.equal(await read("app/.git/config"), "[core]\n");
  await second.finish();

  // Changes after the last one ended are the person's own.
  await write("app/.git/config", "mine\n");

  const third = await guardGit(folder);

  assert.deepEqual(await third.finish(), []);
  assert.equal(await read("app/.git/config"), "mine\n");
  assert.equal(undoneNote([]), "");
});
