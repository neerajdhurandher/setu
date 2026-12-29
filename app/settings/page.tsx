import { WorkspaceView } from "@/components/workspace-view";

export const metadata = { title: "Settings", robots: { index: false } };

export default function SettingsPage() {
  return <WorkspaceView view="settings" />;
}
