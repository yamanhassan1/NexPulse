import express from "express";
import { chat } from "../controllers/ai.controller.js";
import {
  approveProposal,
  rejectProposal,
  rollbackProposal,
} from "../controllers/proposal.controller.js";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
} from "../controllers/conversation.controller.js";
import { listModels } from "../controllers/models.controller.js";
import { aiChatLimiter } from "../middleware/aiChatLimiter.js";

const router = express.Router();

router.get("/models", listModels);
router.get("/conversations", listConversations);
router.post("/conversations", createConversation);
router.patch("/conversations/:conversationId", renameConversation);
router.delete("/conversations/:conversationId", deleteConversation);
router.get("/conversations/:conversationId", getConversation);
router.post("/chat", aiChatLimiter, chat);
router.post("/proposals/:proposalId/approve", approveProposal);
router.post("/proposals/:proposalId/reject", rejectProposal);
router.post("/proposals/:proposalId/rollback", rollbackProposal);
export default router;
