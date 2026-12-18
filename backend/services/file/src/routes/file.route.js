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
import {
  abortGitMerge,
  checkoutGitBranch,
  commitGitChanges,
  createGitBranch,
  deleteGitBranch,
  deleteGitRemote,
  fetchGitRemote,
  getGitBranches,
  getGitDiff,
  getGitHistory,
  getGitRemotes,
  getGitStatus,
  initGitRepo,
  mergeGitBranch,
  pullGitRemote,
  pushGitRemote,
  resolveGitConflict,
  setGitRemote,
  stageGitPaths,
  unstageGitPaths,
} from "../controllers/git.controller.js";
import { searchProjectFiles, replaceInProjectFiles } from "../controllers/search.controller.js";

const router = express.Router();

// Project-wide search and source control routes must precede "/:id".
router.get("/search/:projectId", searchProjectFiles);
router.post("/search/:projectId/replace", replaceInProjectFiles);
router.get("/git/:projectId/status", getGitStatus);
router.get("/git/:projectId/diff", getGitDiff);
router.get("/git/:projectId/history", getGitHistory);
router.get("/git/:projectId/branches", getGitBranches);
router.post("/git/:projectId/init", initGitRepo);
router.post("/git/:projectId/stage", stageGitPaths);
router.post("/git/:projectId/unstage", unstageGitPaths);
router.post("/git/:projectId/commit", commitGitChanges);
router.post("/git/:projectId/branches", createGitBranch);
router.post("/git/:projectId/checkout", checkoutGitBranch);
router.post("/git/:projectId/merge", mergeGitBranch);
router.post("/git/:projectId/merge/abort", abortGitMerge);
router.get("/git/:projectId/remotes", getGitRemotes);
router.post("/git/:projectId/remotes", setGitRemote);
router.delete("/git/:projectId/remotes/:name", deleteGitRemote);
router.post("/git/:projectId/conflicts/resolve", resolveGitConflict);
router.post("/git/:projectId/fetch", fetchGitRemote);
router.post("/git/:projectId/push", pushGitRemote);
router.post("/git/:projectId/pull", pullGitRemote);
router.delete("/git/:projectId/branches/:branchName", deleteGitBranch);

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
