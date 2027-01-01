// What can be typed in the message box instead of a message.
export const COMMANDS = [
  {
    name: "compact",
    hint: "[what to keep]",
    about: "Summarize this chat, to make room in the context",
  },
  { name: "new", about: "Start a new chat" },
  { name: "web", about: "Turn web search on or off in this chat" },
  {
    name: "run",
    about: "Let the model ask to run commands in this chat, or not",
    needsCommands: true,
  },
];

// Some are only for people who can let the model run commands.
const commandsFor = (canRunCommands) =>
  COMMANDS.filter(({ needsCommands }) => canRunCommands || !needsCommands);

// The commands that fit what is typed so far, while it is only a name.
export function matchCommands(text, canRunCommands = false) {
  const [, typed] = /^\/([a-z]*)$/i.exec(text) || [];

  return typed === undefined
    ? []
    : commandsFor(canRunCommands).filter(({ name }) =>
        name.startsWith(typed.toLowerCase()),
      );
}

/*
 * { name, argument } for a command, or null for a message. A message can
 * start with a slash too, such as a path.
 */
export function readCommand(text, canRunCommands = false) {
  const [, name, argument = ""] =
    /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim()) || [];

  const command = commandsFor(canRunCommands).find(
    (item) => item.name === name?.toLowerCase(),
  );

  // "/new ideas" is a message: only some commands take more words.
  return command && (command.hint || !argument)
    ? { name: command.name, argument: argument.trim() }
    : null;
}
