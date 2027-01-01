import mongoose from "mongoose";

// The settings of the app as a whole. There is one document.
const AppSettingsSchema = new mongoose.Schema({
  _id: { type: String, default: "app" },

  // The default model server. Empty: the one in LLAMA_CPP_URL.
  llamaUrl: { type: String, default: "" },

  // Whether other computers may use the app. It also has to be started
  // for that, see "start:network" in package.json.
  networkAccess: { type: Boolean, default: false },
});

const AppSettings =
  mongoose.models.AppSettings ||
  mongoose.model("AppSettings", AppSettingsSchema);

export default AppSettings;
