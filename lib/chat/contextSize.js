// Absorbs small differences between our token counts and the model's.
const SAFETY_MARGIN = 256;

// The size of the context and the reply limit, for what usePane returns.
export const contextOf = ({ engine, AIstate }) => ({
  maxContext: AIstate.max_tokens ?? engine.maxTokens ?? 256000,
  maxReply: AIstate.max_response_tokens ?? engine.max_response_tokens ?? 32000,
});

// The tokens left for everything that is sent to the model.
export function roomForMessages({ maxContext = 256000, maxReply = 32000 }) {
  // A very large reply limit must not push out the whole history.
  const reservedForReply = Math.min(maxReply, Math.floor(maxContext / 2));

  return maxContext - reservedForReply - SAFETY_MARGIN;
}
