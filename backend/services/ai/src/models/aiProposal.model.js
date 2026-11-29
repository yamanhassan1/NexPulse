import mongoose from "mongoose";

const proposalChangeSchema = new mongoose.Schema(
  {
    operation: {
      type: String,
      enum: ["create_file", "create_folder", "update_file", "delete_file"],
      required: true,
    },
    fileId: { type: mongoose.Schema.Types.ObjectId, default: null },
    parentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    parentPath: { type: String, default: "" },
    path: { type: String, required: true },
    previousPath: { type: String, default: "" },
    name: { type: String, required: true },
    beforeName: { type: String, default: "" },
    beforeContent: { type: String, default: "" },
    afterContent: { type: String, default: "" },
    baseRevision: { type: String, default: "" },
    diff: { type: String, default: "" },
  },
  { _id: false },
);

const appliedChangeSchema = new mongoose.Schema(
  {
    changeIndex: { type: Number, required: true },
    operation: {
      type: String,
      enum: ["create_file", "create_folder", "update_file", "delete_file"],
      required: true,
    },
    resourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    parentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    batchId: { type: String, default: "" },
    resultRevision: { type: String, default: "" },
  },
  { _id: false },
);

const aiProposalSchema = new mongoose.Schema(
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
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AiConversation",
      default: null,
      index: true,
    },
    turnId: { type: String, default: "" },
    summary: { type: String, required: true, maxlength: 500 },
    editorContextPath: { type: String, default: "" },
    editorContextFileId: { type: mongoose.Schema.Types.ObjectId, default: null },
    editorContextRevision: { type: String, default: "" },
    changes: {
      type: [proposalChangeSchema],
      required: true,
      validate: (changes) => changes.length > 0 && changes.length <= 20,
    },
    status: {
      type: String,
      enum: [
        "pending",
        "applying",
        "applied",
        "rejected",
        "failed",
        "conflict",
        "rolling_back",
        "rollback_failed",
        "rolled_back",
      ],
      default: "pending",
      index: true,
    },
    appliedChanges: { type: [appliedChangeSchema], default: [] },
    failureMessage: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

aiProposalSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
aiProposalSchema.index({ owner: 1, projectId: 1, createdAt: -1 });
aiProposalSchema.index(
  { owner: 1, projectId: 1, conversationId: 1, turnId: 1 },
  { unique: true, partialFilterExpression: { turnId: { $gt: "" } } },
);

const AiProposal = mongoose.model("AiProposal", aiProposalSchema);
export default AiProposal;
