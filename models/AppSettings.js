import mongoose from "mongoose";

// The settings of the app as a whole. There is one document.
const AppSettingsSchema = new mongoose.Schema({
  _id: { type: String, default: "app" },

  // The default model server. Empty: the one in LLAMA_CPP_URL.
  llamaUrl: { type: String, default: "" },

  // The image server, for "/image", and its model. Empty: the image
  // models of the model server, if it has any. canEdit: whether the model
  // also changes images, which most servers don't tell.
  pictures: {
    url: { type: String, default: "" },
    model: { type: String, default: "" },
    canEdit: { type: Boolean, default: false },
  },

  // Whether other computers may use the app. It also has to be started
  // for that, see "start:network" in package.json.
  networkAccess: { type: Boolean, default: false },

  // Whether the model may ask to run commands, in which folder of this
  // computer, and in which Docker image. Empty: DEFAULT_IMAGE.
  commands: {
    enabled: { type: Boolean, default: false },
    folder: { type: String, default: "" },
    image: { type: String, default: "" },
  },
});

const AppSettings =
  mongoose.models.AppSettings ||
  mongoose.model("AppSettings", AppSettingsSchema);

export default AppSettings;
