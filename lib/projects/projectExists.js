import mongoose from "mongoose";

import Project from "../../models/Project.js";

// Whether the user has this project. Needs an open database connection.
export async function projectExists(projectId, owner) {
  return (
    mongoose.isObjectIdOrHexString(projectId) &&
    Boolean(await Project.exists({ _id: projectId, owner }))
  );
}
