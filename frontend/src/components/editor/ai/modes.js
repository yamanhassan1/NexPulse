import { Code2, MessageCircle, Workflow } from "lucide-react"

/**
 * The three AI modes the backend supports. `permission` explains what each
 * mode may do so Ask, Build and Agent never look interchangeable.
 */
export const AI_MODES = [
  {
    id: "ask",
    label: "Ask",
    icon: MessageCircle,
    description: "Answers questions, explains code and reviews files.",
    permission: "Read-only · project files stay unchanged",
  },
  {
    id: "build",
    label: "Build",
    icon: Code2,
    description: "Generates and edits code as reviewable proposals.",
    permission: "Proposes changes · you approve before anything is written",
  },
  {
    id: "agent",
    label: "Agent",
    icon: Workflow,
    description: "Runs multi-step tasks with project tools, then proposes changes.",
    permission: "Uses project tools · every change still needs approval",
  },
]

export const getAiMode = (id) => AI_MODES.find((mode) => mode.id === id) ?? AI_MODES[0]