import mongoose from "mongoose";

// A browser that is signed in.
const SessionSchema = new mongoose.Schema({
  // A hash of the token in the cookie, so that a copy of the database
  // does not let anyone in.
  _id: { type: String },

  user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },

  // For the screen lock, see lib/auth/lock.js. pinTries: wrong PINs since
  // it was unlocked last.
  lastActive: { type: Date, default: Date.now },
  lockedAt: { type: Date },
  pinTries: { type: Number, default: 0 },

  // MongoDB deletes it after this.
  expiresAt: { type: Date, required: true, expires: 0 },
});

const Session =
  mongoose.models.Session || mongoose.model("Session", SessionSchema);

export default Session;
