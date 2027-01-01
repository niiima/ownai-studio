import { responseError } from "../responseError";

/*
 * Browser only. Adds a project to the folder for commands, from
 * { file }, a ZIP, or { link }. Returns { dir, count, skipped }, or throws
 * an error with a message for the person.
 */
export async function importProject({ file, link }) {
  let response;

  try {
    response = await fetch(
      `/api/commands/import${file ? `?name=${encodeURIComponent(file.name)}` : ""}`,
      {
        method: "POST",
        headers: {
          "Content-Type": file ? "application/zip" : "application/json",
        },
        body: file ?? JSON.stringify({ link }),
      },
    );
  } catch {
    throw new Error("The project was not added. Is the app still running?");
  }

  if (!response.ok) {
    throw await responseError(response, "The project was not added.");
  }

  return response.json();
}

export const isZipFile = ({ name, type }) =>
  /\.zip$/i.test(name) || /^application\/(x-)?zip/.test(type);
