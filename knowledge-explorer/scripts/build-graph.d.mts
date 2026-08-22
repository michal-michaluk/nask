export interface GraphNodeInput {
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
}

export interface GraphEdgeInput {
  source: string;
  target: string;
  control?: [number, number, number];
}

export interface GraphSectionInput {
  title: string;
  index: number;
  slugs: string[];
  centroid: [number, number, number];
  radius: number;
}

export interface GraphOutput {
  generatedFrom: string;
  sections: GraphSectionInput[];
  nodes: GraphNodeInput[];
  edges: GraphEdgeInput[];
}

export function buildGraph(
  dictDir: string,
  curriculumPath: string,
  options?: { seed?: number },
): GraphOutput;

export function parseEntry(filePath: string): {
  slug: string;
  title: string;
  description: string;
  aliases: string[];
  body: string;
  links: string[];
};

export function parseCurriculum(filePath: string): Array<{
  index: number;
  title: string;
  slugs: string[];
}>;

export function slugify(stem: string): string;

export function mulberry32(seed: number): () => number;

export function radius(inDegree: number): number;
