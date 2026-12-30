import { encode } from "gpt-tokenizer";

function encodedLength(text) {
  try {
    return encode(text).length;
  } catch {
    return Math.ceil(text.length / 4);
  }
}

/*
 * These are estimates: the local models use their own tokenizers. Gemma
 * needs a token for each digit, where gpt-tokenizer takes three together,
 * and one for line breaks, which gpt-tokenizer joins to the symbol before
 * them. Without this, code and numbers are counted up to a third too low.
 */
export function countTokens(text) {
  let extra = 0;

  for (const [run] of text.matchAll(/\d{2,}|\n+/g)) {
    extra += run[0] === "\n" ? 1 : run.length - Math.ceil(run.length / 3);
  }

  return encodedLength(text) + extra;
}

// With some room to spare: files hold more code than messages do.
export const countFileTokens = (text) => Math.ceil(countTokens(text) * 1.1);
