import ChatSession from "../../models/ChatSession.js";
import Project from "../../models/Project.js";

import { deleteImagesOfChats } from "../images/images.js";
import { stopAnswer } from "../llama/answers.js";
import { checkDeletion } from "./projectDeletion.js";

/*
 * Server only. Deletes a project of the user and its chats, once the person has
 * confirmed that, see checkDeletion. Needs an open database connection.
 *
 * The project goes last: when something fails halfway, it is still there
 * with the chats that are left, and can be deleted again.
 *
 * Returns { chatIds } of the deleted chats, or { status, problem }.
 */
export async function deleteProject(projectId, owner, confirmed) {
  const project = await Project.findOne({ _id: projectId, owner }).lean();

  if (!project) return { status: 404, problem: "Project not found" };

  const chats = await ChatSession.find({ projectId, owner }, { _id: 1 }).lean();
  const chatIds = chats.map((chat) => chat._id.toString());

  const refused = checkDeletion(
    { name: project.name, chatCount: chatIds.length },
    confirmed
  );

  if (refused) return refused;

  // Not a chat that was moved to another project a moment ago.
  await ChatSession.deleteMany({ _id: { $in: chatIds }, projectId, owner });

  // Nobody can read the rest of their answers, and they are not saved.
  chatIds.forEach(stopAnswer);

  await deleteImagesOfChats(chatIds);

  await Project.findByIdAndDelete(projectId);

  // Nobody agreed to delete a chat that was added in the meantime.
  await ChatSession.updateMany({ projectId }, { $set: { projectId: null } });

  return { chatIds };
}
