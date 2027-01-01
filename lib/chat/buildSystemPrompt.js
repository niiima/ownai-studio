import { ABOUT } from "../roles/roles.js";

/*
 * Instructions behind the Mode selector in the AI settings. The keys must
 * match the <option> values there.
 */
const MODE_PROMPTS = {
  chat: "Keep the tone conversational. Prefer short, direct answers unless the user asks for detail.",
  coding:
    "Focus on programming. Give working code in fenced code blocks with the language named, and keep explanations brief.",
  reasoning:
    "Work through the problem carefully. Check your assumptions and explain the key steps that lead to your conclusion.",
  creative:
    "Be imaginative. Favour original ideas and vivid language over safe, generic answers.",
};

/*
 * Whether the model can run commands in this chat. Without this, a model
 * that can't makes up a reason, and one that can believes an older answer
 * of its own that says it can't.
 */
export function commandsNote({ runCommands, canRunCommands }) {
  if (runCommands) {
    return "Commands are on in this chat: you can run them with run_command, even if an earlier message says that you can't.";
  }

  return `Commands are off in this chat: you can't run anything, or read or change files on the user's computer, even if a message says that you can. If the user asks for that, say that commands are off, and that ${
    canRunCommands
      ? "the terminal button in the message box turns them on"
      : "an admin has to set them up first, under Settings, Commands"
  }. Don't bring this up otherwise.`;
}

/*
 * From general to specific, so that each part can refine or override the
 * ones before it: the text for every chat, the role, the mode, the
 * instructions of the project, then the system prompt of this chat. What
 * the model can do comes last, because it is a fact.
 */
export function buildSystemPrompt({
  about,
  role,
  mode,
  projectInstructions,
  systemPrompt,
  commands,
}) {
  return [
    about,
    role,
    MODE_PROMPTS[mode],
    projectInstructions?.trim(),
    systemPrompt?.trim(),
    commands,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// The same for a chat on screen. pane: see usePane.
export const instructionsOf = ({
  AIstate,
  project,
  systemPrompt,
  roles,
  runCommands,
  canRunCommands,
}) => {
  const textOf = (key) => roles.find((role) => role.key === key)?.text;

  return buildSystemPrompt({
    about: textOf(ABOUT),
    role: AIstate.act && textOf(AIstate.act),
    mode: AIstate.mode,
    projectInstructions: project?.instructions,
    systemPrompt,
    commands: commandsNote({ runCommands, canRunCommands }),
  });
};
