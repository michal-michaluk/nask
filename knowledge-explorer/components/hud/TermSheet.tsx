import { graph, nodeBySlug, SECTION_COLORS } from "../atlas/data";
import { useJourney } from "../atlas/store";
import { Markdown } from "./Markdown";

/**
 * Term sheet — the slide-up panel showing the focused entry: title,
 * aliases, description, full body (markdown), usage, and related-term
 * chips.
 */
export function TermSheet() {
  const { focusedSlug, focusNode, sheetExpanded, setSheetExpanded } = useJourney();
  const node = focusedSlug ? nodeBySlug.get(focusedSlug) : undefined;

  if (!node) return null;

  return (
    <div
      className={`kg-sheet${sheetExpanded ? " kg-sheet-expanded" : ""}`}
      role="dialog"
      aria-label={node.title}
    >
      <div className="kg-sheet-handle" onClick={() => setSheetExpanded(!sheetExpanded)} />
      <div className="kg-sheet-head">
        <span
          className="kg-sheet-dot"
          style={{ background: SECTION_COLORS[node.section] ?? "#4500b3" }}
        />
        <h2 className="kg-sheet-title">{node.title}</h2>
        <button className="kg-sheet-close" onClick={() => focusNode(null)} aria-label="Close">
          ×
        </button>
      </div>
      {node.aliases.length > 0 && (
        <div className="kg-sheet-aliases">aka {node.aliases.join(", ")}</div>
      )}
      <p className="kg-sheet-desc">{node.description}</p>
      <div className="kg-sheet-body">
        <Markdown text={node.body} />
      </div>
      {node.usage.length > 0 && (
        <div className="kg-sheet-usage">
          {node.usage.map((u) => (
            <blockquote key={u}>
              <Markdown text={u} />
            </blockquote>
          ))}
        </div>
      )}
      <div className="kg-sheet-links">
        {node.links
          .filter((slug) => nodeBySlug.has(slug))
          .map((slug) => (
            <button
              key={slug}
              className="kg-sheet-link"
              onClick={() => useJourney.getState().focusNode(slug)}
            >
              {nodeBySlug.get(slug)?.title ?? slug}
            </button>
          ))}
      </div>
      <footer className="kg-sheet-footer">
        {graph.sections[node.section]?.title} · {node.inDegree} incoming links
      </footer>
    </div>
  );
}
