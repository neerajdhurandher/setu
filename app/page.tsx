import { AboutSetu } from "@/components/about-setu";
import { WorkspaceView } from "@/components/workspace-view";

export const metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <>
      <WorkspaceView view="overview" />
      <AboutSetu />
    </>
  );
}
