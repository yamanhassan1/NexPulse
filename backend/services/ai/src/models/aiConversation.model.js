import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true, maxlength: 20000 },
    mode: { type: String, enum: ["ask", "build", "agent"], required: true },
    turnId: { type: String, default: "" },
    requestHash: { type: String, default: "" },
    model: { type: String, default: "" },
  },
  { timestamps: true },
);

const aiConversationSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    title: { type: String, required: true, default: "New chat", maxlength: 100 },
    mode: { type: String, enum: ["ask", "build", "agent"], default: "ask" },
    model: { type: String, required: true },
    messages: {
      type: [messageSchema],
      default: [],
      validate: (messages) => messages.length <= 100,
    },
  },
  { timestamps: true },
);

aiConversationSchema.index({ owner: 1, projectId: 1, updatedAt: -1 });

const AiConversation = mongoose.model("AiConversation", aiConversationSchema);
export default AiConversation;
