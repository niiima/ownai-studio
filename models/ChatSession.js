import mongoose from "mongoose";

// A file that was sent with a message, see lib/files/fileRules.js.
const FileSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true, enum: ["image", "text"] },
    name: { type: String, required: true },

    // An image, see models/Image.js. In messages from before that there is
    // data instead, a data URL.
    imageId: { type: mongoose.Schema.Types.ObjectId, ref: "Image" },
    data: { type: String },

    // The text of a text file or PDF.
    text: { type: String },

    // Room it takes in the model's context, as an estimate.
    tokens: { type: Number, default: 0 },

    // Only of a PDF.
    pages: { type: Number },
  },
  {
    _id: false,
  },
);

// A search or a page that was read for an answer.
const WebStepSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true, enum: ["search", "read"] },
    status: { type: String, enum: ["done", "failed"], default: "done" },

    // Why it failed.
    problem: { type: String },

    // Of a search: its words, where it searched and what it found.
    query: { type: String },
    engine: { type: String },
    sources: {
      type: [{ _id: false, title: String, url: String }],
      default: undefined,
    },

    // Of a page.
    url: { type: String },
    title: { type: String },
  },
  {
    _id: false,
  },
);

// A command that the model asked for. Written only by the server.
const CommandStepSchema = new mongoose.Schema(
  {
    // See lib/commands/commandToolset.js.
    tool: {
      type: String,
      enum: ["run_command", "show_picture", "look_at_preview"],
      default: "run_command",
    },

    // Or the path of the picture, or the page of the preview.
    command: { type: String, required: true },

    // Of a preview: the folder it is in, and whether as on a phone.
    dir: { type: String, default: undefined },
    isPhone: { type: Boolean, default: undefined },

    // What the model said about it.
    reason: { type: String },

    // denied: by the admin. stopped: while it ran.
    status: {
      type: String,
      enum: ["done", "failed", "denied", "stopped"],
      default: "done",
    },

    // Ran without being asked about, because the admin chose that.
    isAuto: { type: Boolean },

    // Why it did not run, or did not finish.
    problem: { type: String },

    exitCode: { type: Number },
    output: { type: String },
    seconds: { type: Number },
  },
  {
    _id: false,
  },
);

// What the model reads instead of a message and all messages before it.
const SummarySchema = new mongoose.Schema(
  {
    content: { type: String, required: true },
    engine: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  {
    _id: false,
  },
);

const MessageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      required: true,
      enum: ["user", "assistant", "system"],
    },

    // Can be empty in a message with files or commands.
    content: {
      type: String,
      default: "",
      required() {
        return !this.files?.length && !this.commands?.length;
      },
    },

    files: {
      type: [FileSchema],
      default: [],
    },

    timestamp: {
      type: Date,
      default: Date.now,
    },

    // Only meaningful for assistant messages.
    // Records the engine that actually generated the response.
    engine: {
      type: String,
      default: null,
    },

    reasoning: {
      type: String,
      default: "",
    },

    web: {
      type: [WebStepSchema],
      default: [],
    },

    commands: {
      type: [CommandStepSchema],
      default: [],
    },

    // Why an answer is not complete: "length", "error",
    // "stopped" when there is only what was run, "interrupted" when the
    // app was stopped, or null.
    cutOff: {
      type: String,
      enum: ["length", "error", "stopped", "interrupted", null],
      default: null,
    },

    // Made by /compact, see lib/llama/compact.js.
    summary: {
      type: SummarySchema,
      default: null,
    },
  },
  {
    _id: true,
  },
);

const ChatSettingsSchema = new mongoose.Schema(
  {
    systemPrompt: {
      type: String,
      default: "",
    },

    temperature: {
      type: Number,
      default: 0.6,
    },

    top_p: {
      type: Number,
      default: 0.95,
    },

    top_k: {
      type: Number,
      default: 40,
    },

    frequency_penalty: {
      type: Number,
      default: 0,
    },

    presence_penalty: {
      type: Number,
      default: 0,
    },

    max_response_tokens: {
      type: Number,
      default: 4096,
    },

    // The context size. null: that of the model.
    max_tokens: {
      type: Number,
      default: null,
    },

    mode: {
      type: String,
      default: "",
    },

    act: {
      type: String,
      default: "",
    },

    // Whether the model should generate reasoning.
    enableThinking: {
      type: Boolean,
      default: true,
    },

    // Whether the model can search the web and read pages.
    webAccess: {
      type: Boolean,
      default: false,
    },

    // Whether the model can ask to run commands. Only works for admins,
    // and while it is allowed in the settings of the app.
    runCommands: {
      type: Boolean,
      default: false,
    },

    // Whether saved reasoning should currently be visible in the UI.
    showReasoning: {
      type: Boolean,
      default: true,
    },
  },
  {
    _id: false,
  },
);

// Where an imported chat comes from.
const SourceSchema = new mongoose.Schema(
  {
    // "claude"
    app: { type: String, required: true },

    // Its id there, to find it again in a newer export.
    id: { type: String, required: true },

    // When it was last used there, and how many messages it had.
    updatedAt: { type: Date, default: null },
    messages: { type: Number, default: 0 },
  },
  {
    _id: false,
  },
);

const ChatSessionSchema = new mongoose.Schema({
  title: {
    type: String,
    default: "New Chat",
  },

  // Kept at the top of the sidebar.
  pinned: {
    type: Boolean,
    default: false,
  },

  // Out of the main list, in the archive.
  archived: {
    type: Boolean,
    default: false,
  },

  // The user it belongs to. null: from before there were accounts, until
  // the first admin gets it, see lib/auth/accounts.js.
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    index: true,
  },

  // null: not in a project.
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    default: null,
    index: true,
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },

  updatedAt: {
    type: Date,
    default: Date.now,
    index: true,
  },

  // Engine selected for the next response.
  currentEngine: {
    type: String,
    required: true,
  },

  settings: {
    type: ChatSettingsSchema,
    default: () => ({}),
  },

  messages: {
    type: [MessageSchema],
    default: [],
  },

  // The answer that is being written, see lib/chat/draft.js. Never sent
  // to the browser.
  draft: {
    type: mongoose.Schema.Types.Mixed,
  },

  // null: started in this app.
  source: {
    type: SourceSchema,
    default: null,
  },
});

ChatSessionSchema.index({ "source.id": 1 });

const ChatSession =
  mongoose.models.ChatSession ||
  mongoose.model("ChatSession", ChatSessionSchema);

export default ChatSession;
