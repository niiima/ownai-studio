import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { asCommand, takeFolder } from "../lib/commands/folderLock.js";
import {
  ImportProblem,
  importRepository,
  importZip,
  planImport,
  readAll,
} from "../lib/commands/importProject.js";
import { installArguments, installPlan, installPlans } from "../lib/commands/install.js";
import { previewArguments } from "../lib/commands/preview.js";
import { previewTargets } from "../lib/commands/previewTargets.js";
import { folderName, readPath, readRepositoryLink } from "../lib/commands/projectNames.js";

const root = mkdtempSync(path.join(tmpdir(), "ownai-import-"));

after(() => rmSync(root, { recursive: true, force: true }));

function newFolder(name) {
  const folder = path.join(root, name);

  mkdirSync(folder);

  return folder;
}

// files: [name, text, { mode, size }], where size is what the ZIP claims.
function zipOf(files) {
  const parts = [];
  const list = [];
  let offset = 0;

  for (const [name, text, { mode = 0, size } = {}] of files) {
    const nameBytes = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(text));
    const header = Buffer.alloc(30);
    const entry = Buffer.alloc(46);

    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(nameBytes.length, 26);

    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(size ?? Buffer.byteLength(text), 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt16LE(mode, 40);
    entry.writeUInt32LE(offset, 42);

    parts.push(header, nameBytes, data);
    list.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }

  const listBytes = Buffer.concat(list);
  const end = Buffer.alloc(22);

  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(listBytes.length, 12);
  end.writeUInt32LE(offset, 16);

  return new Blob([...parts, listBytes, end]);
}

test("puts a project in a new folder, without the folder around it", async () => {
  const folder = newFolder("plain");
  const zip = zipOf([
    ["app-main/package.json", "{}"],
    ["app-main/src/سلام.js", "1"],
    ["app-main/.git/hooks/pre-commit", "x"],
    ["app-main/node_modules/a/index.js", "x"],
  ]);

  assert.deepEqual(await importZip({ folder, zip, name: "my app" }), {
    dir: "my-app",
    count: 2,
    skipped: [".git", "node_modules"],
  });
  assert.equal(readFileSync(path.join(folder, "my-app/src/سلام.js"), "utf8"), "1");
  assert.deepEqual(readdirSync(path.join(folder, "my-app")).sort(), ["package.json", "src"]);

  // Never into a folder that is there.
  const again = await importZip({ folder, zip, name: "my app" });

  assert.equal(again.dir, "my-app-2");
});

test("adds nothing of a ZIP that leads out of its folder", async () => {
  for (const name of ["../evil.js", "a/../../evil.js", "/evil.js", "C:\\evil.js", "a\\..\\..\\evil.js"]) {
    const folder = newFolder(`outside-${readdirSync(root).length}`);

    await assert.rejects(
      importZip({ folder, zip: zipOf([["ok.js", "1"], [name, "x"]]), name: "app" }),
      ImportProblem,
      name,
    );
    assert.deepEqual(readdirSync(folder), []);
  }

  assert.equal(existsSync(path.join(root, "evil.js")), false);
});

test("leaves out links, devices and names that Windows can't have", async () => {
  const folder = newFolder("links");
  const { count, skipped } = await importZip({
    folder,
    name: "app",
    zip: zipOf([
      ["a.js", "1", { mode: 0o100644 }],
      ["link", "../../secret", { mode: 0o120777 }],
      ["pipe", "", { mode: 0o010644 }],
      ["a.js:hidden", "x"],
      ["nul.txt", "x"],
    ]),
  });

  assert.equal(count, 1);
  assert.deepEqual(skipped, ["link", "pipe", "a.js:hidden", "nul.txt"]);
  assert.deepEqual(readdirSync(path.join(folder, "app")), ["a.js"]);
});

test("stops at what is too large, also when the ZIP lies about it", async () => {
  const folder = newFolder("large");
  const limits = { files: 2, size: 100, fileSize: 60 };
  const sizes = (...all) =>
    all.map((size, index) => ({ name: `${index}.js`, size, mode: 0 }));

  assert.throws(() => planImport(sizes(1, 1, 1), limits), /more than 2 files/);
  assert.throws(() => planImport(sizes(61), limits), /too large/);
  assert.throws(() => planImport(sizes(55, 55), limits), /too large/);

  await assert.rejects(
    importZip({
      folder,
      name: "app",
      zip: zipOf([["a.js", "1"], ["bomb.js", "0".repeat(100000), { size: 10 }]]),
    }),
    /damaged/,
  );
  assert.deepEqual(readdirSync(folder), []);

  assert.equal(await readAll(new Blob(["12345"]).stream(), 4), null);
});

test("names of files and folders are safe", () => {
  assert.deepEqual(readPath("./a//b.js"), { parts: ["a", "b.js"] });
  assert.equal(readPath("a/.GIT/config").isLeftOut, ".GIT");
  assert.equal(readPath("a./b").isInvalid, true);

  assert.equal(folderName("../../x"), "x");
  assert.equal(folderName("con"), "project");
  assert.equal(folderName(".."), "project");
  assert.equal(folderName("فروشگاه من"), "فروشگاه-من");
  assert.equal(folderName('a",b'), "a-b");
});

test("only takes links to GitHub", () => {
  const zip = "https://codeload.github.com/expressjs/express/zip/";

  assert.equal(readRepositoryLink("https://github.com/expressjs/express").url, `${zip}HEAD`);
  assert.equal(readRepositoryLink("github.com/expressjs/express.git").url, `${zip}HEAD`);
  assert.equal(
    readRepositoryLink("https://github.com/expressjs/express/tree/fix/a").url,
    `${zip}fix/a`,
  );

  for (const link of [
    "",
    "http://github.com/a/b",
    "git@github.com:a/b.git",
    "ssh://github.com/a/b",
    "file:///C:/Users",
    "https://github.com.evil.com/a/b",
    "https://github.com@evil.com/a/b",
    "https://user:pass@github.com/a/b",
    "https://github.com:8443/a/b",
    "https://github.com/a",
    "https://github.com/a/b/issues",
    "https://127.0.0.1/a/b",
    "--upload-pack=x",
  ]) {
    assert.ok(readRepositoryLink(link).problem, link);
  }
});

test("downloads a repository only from GitHub", async () => {
  const folder = newFolder("repository");
  const link = "https://github.com/a/app";
  const zip = zipOf([["app-123/index.html", "hi"]]);

  const moved = (location) => new Response(null, { status: 302, headers: { location } });
  const asked = [];

  const added = await importRepository({
    folder,
    link,
    load: async (url) => {
      asked.push(url);

      return asked.length === 1 ? moved("/b/app/zip/HEAD") : new Response(zip);
    },
  });

  assert.deepEqual(added, { dir: "app", count: 1, skipped: [] });
  assert.equal(asked[1], "https://codeload.github.com/b/app/zip/HEAD");

  await assert.rejects(
    importRepository({ folder, link, load: async () => moved("http://127.0.0.1/") }),
    /another address/,
  );
  await assert.rejects(
    importRepository({ folder, link, load: async () => new Response("", { status: 404 }) }),
    /no public repository/,
  );
  assert.deepEqual(readdirSync(folder), ["app"]);
});

test("finds how to install and show a project", async () => {
  const folder = newFolder("plans");

  const add = (dir, found, ...files) => {
    mkdirSync(path.join(folder, dir));
    writeFileSync(path.join(folder, dir, "package.json"), JSON.stringify(found));
    files.forEach((file) => writeFileSync(path.join(folder, dir, file), ""));
  };

  const scripts = { dev: "vite", build: "vite build", preview: "vite preview" };

  add("npm", { dependencies: { a: "1" }, scripts });
  add("pnpm", { devDependencies: { a: "1" } }, "pnpm-lock.yaml");
  add("plain", { scripts: { start: "node x.js" } });
  mkdirSync(path.join(folder, "npm/node_modules"));

  assert.deepEqual(await installPlans(folder), [
    { dir: "npm", steps: ["npm install", "npm run build"], isInstalled: true },
    { dir: "pnpm", steps: ["corepack pnpm install"], isInstalled: false },
  ]);
  assert.equal(await installPlan(folder, "missing"), null);

  const shown = async () =>
    (await previewTargets(folder)).map(({ dir, command }) => [dir, command]);

  assert.deepEqual(await shown(), [["npm", "npm run dev"], ["plain", "npm start"]]);

  mkdirSync(path.join(folder, "npm/dist"));
  assert.deepEqual((await shown())[0], ["npm", "npm run preview"]);
});

test("an install sees only its project and has no network of its own", () => {
  const args = installArguments({
    name: "n",
    image: "node:24-bookworm-slim",
    project: "/folder/app",
    steps: ["npm install"],
  });

  assert.ok(args.includes("--network=none"));
  assert.ok(args.includes("--read-only"));
  assert.ok(args.includes("--cap-drop=ALL"));
  assert.deepEqual(
    args.filter((arg) => arg.startsWith("--mount")),
    ["--mount=type=bind,source=/folder/app,target=/work"],
  );
  assert.equal(args.filter((arg) => arg.startsWith("--entrypoint")).length, 1);
});

test("a preview can only write to the caches of a project", () => {
  const args = previewArguments({
    name: "n",
    image: "i",
    folder: "/folder",
    dir: "app",
    command: "npm start",
    hasPackages: true,
    caches: [".next/cache"],
  });

  assert.ok(args.includes("--network=none"));
  assert.ok(args.some((arg) => arg.endsWith(",readonly")));
  assert.ok(args.some((arg) => arg.startsWith("--tmpfs=/work/app/.next/cache:")));
});

test("commands and changes to the folder wait for each other", async () => {
  const idle = async () => false;
  const first = await takeFolder("import", idle);

  assert.match((await takeFolder("install", idle)).problem, /being added/);
  assert.match((await asCommand(() => assert.fail())).problem, /being added/);
  first.release();

  await asCommand(async () => {
    assert.match((await takeFolder("import", idle)).problem, /command is running/);
  });

  // One that Docker still runs after its answer has ended.
  assert.ok((await takeFolder("import", async () => true)).problem);
  (await takeFolder("import", idle)).release();
});
