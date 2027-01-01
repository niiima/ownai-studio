import { responseError } from "./responseError";

// For our own API. Returns the answer, or throws with its message.
export async function sendJson(url, method, body, fallback) {
  const response = await fetch(url, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });

  if (!response.ok) throw await responseError(response, fallback);

  return response.json();
}
