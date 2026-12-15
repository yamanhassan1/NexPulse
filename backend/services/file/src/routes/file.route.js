import express from "express";
import {
  copyNode,
  createFile,
  createFolder,
  createRootFolder,
  deleteFile,
  deleteProjectFiles,
  exportProject,
  getFile,
  getRawFile,
  getTree,
  getWorkspaceFile,
  getWorkspaceManifest,
  importFiles,
  moveNode,
  renameProjectRoot,
  restoreDeleted,
  syncWorkspace,
  updateFile,
} from "../controllers/file.controller.js";

const router = express.Router();

router.post("/create-root-folder", createRootFolder);
router.post("/create-folder", createFolder);
router.post("/create-file", createFile);
router.post("/import", importFiles);
router.post("/copy", copyNode);
router.patch("/move", moveNode);
router.patch("/restore/:batchId", restoreDeleted);
router.patch("/project-root/:projectId", renameProjectRoot);
router.patch("/update/:id", updateFile);
router.post("/workspace/:projectId/sync", syncWorkspace);
router.delete("/project/:projectId", deleteProjectFiles);
router.delete("/:id", deleteFile);
router.get("/tree/:projectId", getTree);
router.get("/workspace/:projectId", getWorkspaceManifest);
router.get("/workspace/:projectId/file/:id", getWorkspaceFile);
router.get("/export/:projectId", exportProject);
router.get("/:id/raw", getRawFile);
router.get("/:id", getFile);

export default router;
