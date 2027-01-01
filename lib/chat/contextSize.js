// The chat template adds tokens that are not counted here.
const SAFETY_MARGIN = 256;

// The descriptions of the web tools and their instructions.
export const WEB_TOOLS_TOKENS = 600;

// The same for running commands.
export const COMMAND_TOOLS_TOKENS = 1100;

// The size of the context and the reply limit, for what usePane returns.
export const contextOf = ({ engine, AIstate }) => ({
  maxContext: AIstate.max_tokens ?? engine.maxTokens ?? 256000,
  maxReply: AIstate.max_response_tokens ?? engine.max_response_tokens ?? 4096,
});

// A very large reply limit must not push out the whole history.
export const reservedForReply = ({ maxContext = 256000, maxReply = 4096 }) =>
  Math.min(maxReply, Math.floor(maxContext / 2));

// The tokens left for everything that is sent to the model.
export const roomForMessages = ({ maxContext = 256000, maxReply = 4096 }) =>
  maxContext - reservedForReply({ maxContext, maxReply }) - SAFETY_MARGIN;
