export function reviewActions(state: string, dirty: boolean): { approveEnabled: boolean; openEnabled: boolean } {
  const current = dirty ? "draft" : state;
  return {
    approveEnabled: current === "draft" || current === "approved",
    openEnabled: current === "approved",
  };
}
