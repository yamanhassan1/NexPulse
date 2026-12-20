import path from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * The set of backend processes to start, derived from the deployment's
 * capabilities. The terminal service is optional because its sandboxes need a
 * Docker daemon, which hosted platforms such as Render do not provide.
 */
export const buildServicePlan = ({
  terminalEnabled = true,
  backendDir = BACKEND_DIR,
} = {}) => {
  const services = [
    { name: "auth", dir: path.join(backendDir, "services", "auth"), readyUrl: "http://127.0.0.1:8001/ready" },
    { name: "file", dir: path.join(backendDir, "services", "file"), readyUrl: "http://127.0.0.1:8003/ready" },
    { name: "project", dir: path.join(backendDir, "services", "project"), readyUrl: "http://127.0.0.1:8002/ready" },
    { name: "ai", dir: path.join(backendDir, "services", "ai"), readyUrl: "http://127.0.0.1:8004/ready" },
  ];
  if (terminalEnabled) {
    services.push({
      name: "terminal",
      dir: path.join(backendDir, "services", "terminal"),
      readyUrl: "http://127.0.0.1:8005/ready",
    });
  }

  return {
    services,
    gateway: {
      name: "gateway",
      dir: path.join(backendDir, "gateway"),
      readyUrl: "http://127.0.0.1:8000/ready",
    },
    // The terminal sandbox image is only needed when the terminal runs.
    requiresTerminalImage: terminalEnabled,
  };
};
