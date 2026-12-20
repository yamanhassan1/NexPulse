// Builds the user-facing text when a turn ends without any assistant text.
// Never returns a placeholder like "Done": the message states what actually
// happened and what the user can do next.
export const emptyResponseMessage = ({
  proposalCreated = false,
  toolCallCount = 0,
} = {}) => {
  if (proposalCreated) {
    return "I prepared a change proposal. Review the changes below before applying them.";
  }
  if (toolCallCount > 0) {
    return "I inspected the project but could not produce a final answer. Retry the request or choose a different model.";
  }
  return "The model returned an empty response. Retry the request or choose a different model.";
};
