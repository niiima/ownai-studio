// What can be typed in the message box instead of a message.
export const COMMANDS = [
  {
    name: "compact",
    hint: "[what to keep]",
    about: "Summarize this chat, to make room in the context",
  },
  {
    name: "image",
    hint: "[what to make]",
    about: "Make a picture, or change the one you attach",
    needsPictures: true,
    // Sent as a message, see lib/images/pictures.js.
    isMessage: true,
  },
  { name: "new", about: "Start a new chat" },
  { name: "web", about: "Turn web search on or off in this chat" },
  {
    name: "run",
    about: "Let the model ask to run commands in this chat, or not",
    needsCommands: true,
  },
];

// Some are only for people who can let the model run commands, or for a
// model server with an image model.
const commandsFor = (canRunCommands, canMakePictures) =>
  COMMANDS.filter(
    ({ needsCommands, needsPictures }) =>
      (canRunCommands || !needsCommands) && (canMakePictures || !needsPictures),
  );

// The commands that fit what is typed so far, while it is only a name.
export function matchCommands(
  text,
  canRunCommands = false,
  canMakePictures = false,
) {
  const [, typed] = /^\/([a-z]*)$/i.exec(text) || [];

  return typed === undefined
    ? []
    : commandsFor(canRunCommands, canMakePictures).filter(({ name }) =>
        name.startsWith(typed.toLowerCase()),
      );
}

/*
 * { name, argument } for a command, or null for a message. A message can
 * start with a slash too, such as a path, and /image is one as well.
 */
export function readCommand(text, canRunCommands = false) {
  const [, name, argument = ""] =
    /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim()) || [];

  const command = commandsFor(canRunCommands).find(
    (item) => item.name === name?.toLowerCase(),
  );

  // "/new ideas" is a message: only some commands take more words.
  return command && !command.isMessage && (command.hint || !argument)
    ? { name: command.name, argument: argument.trim() }
    : null;
}
