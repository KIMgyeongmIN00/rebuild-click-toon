import { Nav } from "@/components/nav";
import { WorkspaceLayout } from "@/components/workspace-layout";
import { QueryProvider } from "@/components/query-provider";
import { ServiceSurvey } from "@/components/service-survey";
import { GenerationProvider } from "@/components/generation-provider";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <QueryProvider>
      <GenerationProvider>
        <WorkspaceLayout nav={<Nav />}>
          {children}
        </WorkspaceLayout>
        <ServiceSurvey />
      </GenerationProvider>
    </QueryProvider>
  );
}
