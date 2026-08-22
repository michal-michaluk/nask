import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/hooks/useI18n";
import { KnowledgeGraphPanel } from "@/components/KnowledgeGraphPanel";
import "@/app/atlas.css";

export default function Home() {
  return (
    <Suspense>
      <I18nProvider>
        <div className="knowledge-explorer-layout">
          <div className="ke-chat-panel">
            <AppShell />
          </div>
          <div className="ke-divider" />
          <KnowledgeGraphPanel />
        </div>
      </I18nProvider>
    </Suspense>
  );
}
