import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

type Node = ReturnType<typeof fromMarkdown>['children'][number];
interface Context { id: string; raw: string; start: number; depth: number }
export interface BusinessAnswerBlock { id: string; text: string; raw: string; context: Context[]; start: number }

/** Presentation is never exempt from checking: each heading is included in
 * every block it qualifies. Tables and list items remain atomic, including
 * their conditions, nested content and original Markdown. */
export function businessAnswerBlocks(body: string): BusinessAnswerBlock[] {
  const nodes = fromMarkdown(body, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children;
  const raw = (node: { position?: Node['position'] }) => body.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0);
  const heading = (node: Node) => node.type === 'heading' || (node.type === 'paragraph' && node.children.length > 0
    && node.children.every(child => child.type === 'strong' || (child.type === 'text' && !child.value.trim())));
  const firstHeading = nodes.findIndex(heading);
  const introNodes = firstHeading > 0 && nodes.slice(0, firstHeading).every(node => node.type === 'paragraph') ? nodes.slice(0, firstHeading) : [];
  const intro: Context[] = introNodes.map(node => ({ id: `intro:${node.position!.start.offset}`, raw: raw(node), start: node.position!.start.offset!, depth: 0 }));
  const allHeadings: { context: Context; parents: Context[] }[] = [];
  let path: Context[] = [];
  const blocks: BusinessAnswerBlock[] = [];
  const add = (node: { position?: Node['position'] }, context: Context[]) => {
    const content = raw(node);
    if (content.trim()) blocks.push({ id: '', raw: content, context: [...context], text: [...context.map(part => part.raw), content].join('\n\n'), start: node.position!.start.offset! });
  };
  let lead: Context | undefined;
  for (const [index, node] of nodes.entries()) {
    if (introNodes.includes(node)) continue;
    const next = nodes[index + 1];
    if (!heading(node) && node.type === 'paragraph' && /[:：]\s*$/.test(raw(node)) && (next?.type === 'list' || next?.type === 'table')) {
      lead = { id: `lead:${node.position!.start.offset}`, raw: raw(node), start: node.position!.start.offset!, depth: 0 };
      continue;
    }
    const context = [...intro, ...path, ...(lead ? [lead] : [])];
    if (heading(node)) {
      const depth = node.type === 'heading' ? node.depth : 1;
      path = path.filter(part => part.depth < depth);
      const context = { id: `heading:${node.position!.start.offset}`, raw: raw(node), start: node.position!.start.offset!, depth };
      allHeadings.push({ context, parents: [...intro, ...path] });
      path.push(context);
    } else if (node.type === 'list') {
      for (const item of node.children) add(item, context);
    } else add(node, context);
    lead = undefined;
  }
  // Do not silently omit a standalone heading that might itself make a claim.
  for (const { context, parents } of allHeadings) if (!blocks.some(block => block.context.some(part => part.id === context.id))) {
    blocks.push({ id: '', raw: context.raw, context: parents, text: [...parents.map(part => part.raw), context.raw].join('\n\n'), start: context.start });
  }
  return blocks.sort((a, b) => a.start - b.start).map((block, index) => ({ ...block, id: `s${index}` }));
}

export function renderBusinessAnswer(blocks: BusinessAnswerBlock[]): string {
  const rendered = new Set<string>();
  const pieces: string[] = [];
  for (const block of blocks) {
    for (const context of block.context) if (!rendered.has(context.id)) { pieces.push(context.raw); rendered.add(context.id); }
    pieces.push(block.raw);
  }
  return pieces.join('\n\n');
}
