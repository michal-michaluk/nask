"use client";

import dynamic from "next/dynamic";

const AtlasCanvas = dynamic(
  () => import("@/components/atlas/AtlasCanvas"),
  { ssr: false },
);

/**
 * KnowledgeGraphPanel — the wrapper that lazy-loads the 3D graph scene.
 *
 * Per spec G5: always loaded, visible on page load, positioned above
 * the chat in the page layout. No interaction with the chat below.
 */
export function KnowledgeGraphPanel() {
  return (
    <section className="knowledge-graph-panel">
      <AtlasCanvas />
    </section>
  );
}
