export type StatusHubTab =
  | "overview"
  | "workflow"
  | "revenue"
  | "payments"
  | "cod"
  | "delivery"
  | "tasks"
  | "personalTodo";

export const statusManagerPath = "/status-manager";

const TAB_SEGMENTS: Record<StatusHubTab, string> = {
  overview: "overview",
  workflow: "workflow",
  revenue: "revenue",
  payments: "payments",
  cod: "cod",
  delivery: "delivery",
  tasks: "tasks",
  personalTodo: "personal-todo",
};

export const statusManagerUrl = (tab: StatusHubTab = "overview"): string =>
  `${statusManagerPath}/${TAB_SEGMENTS[tab]}`;

export function getTabFromPathname(pathname: string): StatusHubTab {
  const segment = pathname.replace(statusManagerPath, "").replace(/^\/+/, "").split("/")[0];
  const entry = Object.entries(TAB_SEGMENTS).find(([, seg]) => seg === segment);

  return (entry?.[0] as StatusHubTab | undefined) ?? "overview";
}
