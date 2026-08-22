export interface GlossaryTerm {
  slug: string;
  name: string;
  aliases: string[];
  section: string;
}

export interface GlossarySection {
  slug: string;
  title: string;
  slugs: string[];
  notes: string[];
}

export function parseTerm(entry: string): { name: string; aliases: string[] } | null;

export function splitTopLevel(text: string, sep: string): string[];

export function parseGlossary(
  filePath: string,
): { sections: GlossarySection[]; terms: GlossaryTerm[] };

export function collectFiles(corpusDir: string, skipFiles?: string[]): string[];

export function findTerms(text: string, terms: GlossaryTerm[]): string[];

export function parseGlossaryTables(corpusDir: string): Map<string, string>;

export function ragOccurrences(
  terms: GlossaryTerm[],
  collection: string,
  topK?: number,
  scoreThreshold?: number,
): Record<string, Record<string, number>>;

export function buildGraphFromGlossary(
  glossaryPath: string,
  corpusDir: string,
  options?: {
    seed?: number;
    maxLinks?: number;
    occurrences?: "exact" | "rag";
    ragCollection?: string;
    skipFiles?: string[];
  },
): {
  generatedFrom: string;
  sections: Array<{
    title: string;
    index: number;
    slugs: string[];
    centroid: [number, number, number];
    radius: number;
  }>;
  nodes: Array<{
    slug: string;
    title: string;
    description: string;
    aliases: string[];
    section: number;
    inDegree: number;
    links: string[];
    layout: [number, number, number];
    body: string;
    usage: string[];
    avoid: string;
  }>;
  edges: Array<{ source: string; target: string; weight: number }>;
};
