import { listAiModels } from "../utils/llm.js";
import { sendControllerError } from "../../../../shared/src/http/controllerHelpers.js";

export const listModels = async (req, res) => {
  try {
    const { models } = await listAiModels();
    return res.status(200).json({ models });
  } catch (error) {
    return sendControllerError(res, "Could not load the AI model catalog.", error);
  }
};
