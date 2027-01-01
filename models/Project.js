import mongoose from "mongoose";

// A group of chats. Each chat points to its project.
const ProjectSchema = new mongoose.Schema({
  // The user it belongs to. null: from before there were accounts, until
  // the first admin gets it, see lib/auth/accounts.js.
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    index: true,
  },

  name: {
    type: String,
    required: true,
  },

  // Keys from lib/projects/projectOptions.js.
  icon: {
    type: String,
    required: true,
  },

  color: {
    type: String,
    required: true,
  },

  // Added to the system prompt of every chat in the project.
  instructions: {
    type: String,
    default: "",
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },

  // Set for an imported project: { app: "claude", id }.
  source: {
    type: new mongoose.Schema(
      { app: String, id: String },
      { _id: false }
    ),
    default: null,
  },
});

const Project =
  mongoose.models.Project ||
  mongoose.model("Project", ProjectSchema);

export default Project;
