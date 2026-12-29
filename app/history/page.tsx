import { WorkspaceView } from "@/components/workspace-view";

export const metadata = { title: "History", robots: { index: false } };

export default function HistoryPage() {
  return <WorkspaceView view="history" />;
}
