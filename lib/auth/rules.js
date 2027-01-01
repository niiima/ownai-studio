// What the browser and the server both check.
export const MAX_USER_NAME_LENGTH = 40;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

// "Sara" and "sara" are one person.
export const nameKey = (name) =>
  name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  return password.length > MAX_PASSWORD_LENGTH
    ? "The password is too long."
    : null;
}

// The fields of a new account: { name, password } or { problem }.
export function readAccount(body) {
  const { password } = body || {};
  const name =
    typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";

  if (!nameKey(name)) return { problem: "Enter a name." };

  if (name.length > MAX_USER_NAME_LENGTH) {
    return { problem: "The name is too long." };
  }

  // Invisible characters would make two names look the same.
  if (/[\p{Cc}\p{Cf}]/u.test(name.replace(/\u200c/g, ""))) {
    return { problem: "The name has characters that can't be used." };
  }

  const problem = passwordProblem(password);

  return problem ? { problem } : { name, password };
}
