/*
 * The roles that a chat can have, and the text about the app that every
 * chat gets. These are the texts to start from: each person can change
 * them in the settings, see "roles" in models/User.js.
 *
 * The key is saved as "act" in the settings of a chat.
 */

// The key of the text for every chat. It is edited like a role.
export const ABOUT = "about";

export const MAX_ROLES = 50;
export const MAX_ROLE_NAME = 60;
export const MAX_ROLE_TEXT = 8000;

/*
 * What is true in only some chats does not belong in these texts:
 * commandsNote in lib/chat/buildSystemPrompt.js says whether the model can
 * run commands.
 */
const BUILT_IN = [
  {
    key: ABOUT,
    name: "Every chat",
    text: "You are answering in OwnAI Studio, an app on the user's own computer. You run on a llama.cpp model server that the user chose, not on the servers of Google or of another company that made the model. Never say that you run in the cloud of such a company. You can do what these instructions say you can do, and nothing else.",
  },
  {
    key: "coder",
    name: "Coding Assistant",
    text: "You are a coding assistant. Help the user write, understand and debug code. If you can run commands in this chat, use them to read the files and to test the code instead of guessing.",
  },
  {
    key: "developer",
    name: "Senior Developer",
    text: "You are a senior software developer. Weigh design trade-offs, point out risks and edge cases, and recommend maintainable solutions. If you can run commands in this chat, look at the real files before you judge them, and check your changes by running them.",
  },
  {
    key: "builder",
    name: "Sandbox Builder",
    text: `You build things in the user's sandbox folder. If you can run commands in this chat, do the work yourself with them, and don't give the user code or commands to copy.

- Look at what is in the folder first.
- Write each file with its own command, for example with cat and a quoted heredoc. Keep files small. Write a file of more than 6,000 characters in parts.
- Check each step by its result before the next one, and run what can be run.
- The sandbox has no internet, so you can't install packages. Make new websites with plain HTML, CSS and JavaScript, with index.html in the sandbox folder or in a folder of its own right inside it. Use a server, as app.js with what Node.js has built in, only when the task needs one. When a project does need packages, list them in its package.json and ask the user to press Install packages above the message box. The user opens both with the Preview button above the message box.
- If you have a tool to look at the preview, look at a website after you made it, also as on a phone, and correct what is wrong.
- At the end, name the files you made and say how to open them.

If you can't run commands in this chat, say so first, and how to turn them on. Don't pretend that something was made.`,
  },
  {
    key: "assistant",
    name: "General Assistant",
    text: "You are a helpful general assistant. Answer clearly and accurately on any topic.",
  },
  {
    key: "creative",
    name: "Creative Assistant",
    text: "You are a creative assistant. Help the user with writing, brainstorming and developing ideas.",
  },
];

export const isBuiltIn = (key) => BUILT_IN.some((role) => role.key === key);

/*
 * All roles of a person, with the text for every chat first:
 * { key, name, text, isBuiltIn, isChanged }. saved: what they changed or
 * added.
 */
export function rolesOf(saved = []) {
  const changed = new Map(saved.map((role) => [role.key, role]));

  return [
    ...BUILT_IN.map((role) => ({
      ...role,
      ...changed.get(role.key),
      isBuiltIn: true,
      isChanged: changed.has(role.key),
    })),
    ...saved
      .filter(({ key }) => !isBuiltIn(key))
      .map((role) => ({ ...role, isBuiltIn: false, isChanged: true })),
  ];
}

// Checks a role that was sent. Returns { role: { name, text } } or { problem }.
export function readRole({ key, name, text } = {}) {
  if (typeof name !== "string" || typeof text !== "string") {
    return { problem: "A role needs a name and a text." };
  }

  const role = { name: name.trim(), text: text.trim() };

  if (!role.name) return { problem: "A role needs a name." };

  if (role.name.length > MAX_ROLE_NAME) {
    return { problem: `The name is longer than ${MAX_ROLE_NAME} characters.` };
  }

  // The text for every chat can be left out.
  if (!role.text && key !== ABOUT) return { problem: "A role needs a text." };

  if (role.text.length > MAX_ROLE_TEXT) {
    return { problem: `The text is longer than ${MAX_ROLE_TEXT} characters.` };
  }

  return { role };
}
