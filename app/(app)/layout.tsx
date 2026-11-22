import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { WorkspaceLayout } from "@/components/workspace-layout";
import { QueryProvider } from "@/components/query-provider";
import { GenerationProvider } from "@/components/generation-provider";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <QueryProvider>
      <GenerationProvider>
        <WorkspaceLayout nav={<Nav />} footer={<Footer />}>
          {children}
        </WorkspaceLayout>
      </GenerationProvider>
    </QueryProvider>
  );
}
