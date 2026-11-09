import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { WorkspaceLayout } from "@/components/workspace-layout";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <WorkspaceLayout nav={<Nav />} footer={<Footer />}>
      {children}
    </WorkspaceLayout>
  );
}
