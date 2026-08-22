import { useMemo, type MouseEvent } from "react";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import { useJourney } from "../atlas/store";

/** "./Tool call.md" / "./Context%20window.md" -> "tool-call" / "context-window" */
function slugifyTarget(target: string): string {
  let decoded = target;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    // malformed percent-encoding — fall back to the raw target
  }
  let s = decoded.toLowerCase();
  while (s.endsWith(".md")) s = s.slice(0, -3);
  return s.replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "") || decoded.toLowerCase();
}

const markdown = new Marked({
  gfm: true,
  renderer: {
    link({ href, text }) {
      const match = href?.match(/^\.\/(.+)$/);
      if (match) {
        const slug = slugifyTarget(match[1] ?? "");
        return `<button type="button" class="md-link" data-slug="${slug}">${text}</button>`;
      }
      return `<a href="${href}" target="_blank" rel="noreferrer">${text}</a>`;
    },
  },
});

function onMarkdownClick(e: MouseEvent<HTMLDivElement>): void {
  const target = (e.target as HTMLElement).closest("button[data-slug]");
  if (!target) return;
  const slug = (target as HTMLElement).dataset.slug;
  if (slug) useJourney.getState().focusNode(slug);
}

export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => {
    const raw = markdown.parse(text, { async: false }) as string;
    return DOMPurify.sanitize(raw);
  }, [text]);

  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} onClick={onMarkdownClick} />;
}
