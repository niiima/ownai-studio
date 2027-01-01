// Of an output: how much of its beginning and of its end is kept.
const HEAD = 3000;
const TAIL = 6000;

// Colors and other instructions to a terminal.
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

// The same, and characters that are invisible or turn text around.
const HIDDEN =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff]|[\u{e0000}-\u{e0fff}]/gu;

/*
 * A command as it really is. Without this, a command could look like
 * another one to the person who has to approve it.
 */
export const showHidden = (command) =>
  command.replace(
    HIDDEN,
    (found) => `\\u{${found.codePointAt(0).toString(16)}}`,
  );

// An output as plain text, without its middle when it is long.
export function cleanOutput(text) {
  const clean = text
    .replace(ANSI, "")
    .replace(/\r\n/g, "\n")
    // A progress bar writes over its own line: only the last one counts.
    .replace(/[^\n]*\r(?=[^\n])/g, "")
    .replace(CONTROL, "")
    .trim();

  return clean.length > HEAD + TAIL
    ? `${clean.slice(0, HEAD)}\n[${clean.length - HEAD - TAIL} characters are left out here.]\n${clean.slice(-TAIL)}`
    : clean;
}

// Marks what a command wrote, so that it is not taken for the user.
const asData = (text) =>
  `<output>\n${text.replace(/<\/?output>/gi, "")}\n</output>`;

const OUTCOME = {
  denied:
    "The user did not allow this command, and it did not run. Do not try the same thing in another way. Go on without it, or ask the user what they prefer.",
  stopped: "The user stopped this command. It may have done a part of its work.",
};

/*
 * What the model reads about a command. step: see CommandStepSchema in
 * models/ChatSession.js. limit: for the output, in later questions.
 */
export function resultText({ status, problem, exitCode, output }, limit) {
  const short =
    limit && output?.length > limit
      ? `${output.slice(0, limit / 2)}\n[...]\n${output.slice(-limit / 2)}`
      : output;

  return [
    OUTCOME[status] ||
      (problem && `This did not work: ${problem}`) ||
      `Exit code: ${exitCode}`,
    short ? asData(short) : exitCode === 0 && "It wrote no output.",
  ]
    .filter(Boolean)
    .join("\n");
}
