import mongoose from "mongoose";

const UserSchema = new mongoose.Schema({
  // As the person typed it, and as it is compared, see lib/auth/rules.js.
  name: { type: String, required: true },
  nameKey: { type: String, required: true, unique: true },

  // See lib/auth/passwords.js. Never sent to the browser.
  password: { type: String, required: true },

  // The screen lock: a PIN, hashed like the password, and the minutes
  // without use after which it is asked for. Both or neither.
  pin: { type: String },
  lockAfter: { type: Number },

  role: { type: String, enum: ["admin", "user"], default: "user" },

  // "pending" until an admin lets the person in.
  status: {
    type: String,
    enum: ["pending", "active", "blocked"],
    default: "pending",
  },

  // The roles that the person changed or added, see lib/roles/roles.js.
  roles: [
    {
      _id: false,
      key: { type: String, required: true },
      name: { type: String, required: true },
      text: { type: String, default: "" },
    },
  ],

  // Only on the account that set the app up. The index makes sure that
  // two people at once cannot both become the first admin.
  founder: { type: Boolean, unique: true, sparse: true },

  createdAt: { type: Date, default: Date.now },
});

const User = mongoose.models.User || mongoose.model("User", UserSchema);

export default User;
