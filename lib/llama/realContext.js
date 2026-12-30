import LlamaModel from "../../models/LlamaModel.js";

/*
 * Server only. The context that the model servers really have, which can
 * be smaller than the app was told. It comes from the server's list of
 * models or, when that has none, from its error for a prompt that was too
 * long. That one is kept with a model that was added in the app.
 *
 * Global, because "next dev" loads this file again after a change.
 */
const learned = (globalThis.llamaChatContexts ??= new Map());

const idOf = (url, model) => `${url} ${model}`;

export async function learnContext(url, model, size) {
  if (learned.get(idOf(url, model)) === size) return;

  learned.set(idOf(url, model), size);

  await LlamaModel.updateOne({ key: model }, { realContext: size }).catch(
    (error) => console.warn("learnContext:", error.message),
  );
}

// For a server that was started again with a larger context.
export async function forgetContext(url, model) {
  learned.delete(idOf(url, model));

  await LlamaModel.updateOne({ key: model }, { realContext: null });
}

async function listedContext(url, model) {
  try {
    const response = await fetch(`${url}/v1/models`, {
      signal: AbortSignal.timeout(3000),
    });

    const { data } = await response.json();

    return data.find(({ id }) => id === model)?.meta?.n_ctx || null;
  } catch {
    return null;
  }
}

// null when nobody knows it yet.
export async function realContext(url, model) {
  const listed = await listedContext(url, model);

  if (listed) return listed;

  if (learned.has(idOf(url, model))) return learned.get(idOf(url, model));

  const saved = await LlamaModel.findOne({ key: model })
    .lean()
    .catch(() => null);

  return saved?.realContext || null;
}
