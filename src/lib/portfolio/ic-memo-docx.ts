import "server-only";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { MemoBlock, MemoDocument } from "./ic-memo";

const MUTE = "475569";

function blockParagraphs(block: MemoBlock): Paragraph[] {
  switch (block.kind) {
    case "title":
      return [new Paragraph({ text: block.text, heading: HeadingLevel.HEADING_1 })];
    case "heading":
      return [new Paragraph({ text: block.text, heading: HeadingLevel.HEADING_2 })];
    case "paragraph":
      return [new Paragraph({ children: [new TextRun(block.text)], spacing: { after: 160 } })];
    case "bullets":
      return block.items.map((item) => new Paragraph({ children: [new TextRun(item)], bullet: { level: 0 } }));
  }
}

/** The IC memo as a Word document: title, sections as written, then the diligence sign-off. */
export async function renderMemoDocx(memo: MemoDocument): Promise<Buffer> {
  const doc = new Document({
    title: memo.title,
    creator: "RoundPath",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [
      {
        children: [
          new Paragraph({ text: memo.title, heading: HeadingLevel.TITLE }),
          new Paragraph({ children: [new TextRun({ text: memo.subtitle, color: MUTE })], spacing: { after: 240 } }),
          ...memo.blocks.flatMap(blockParagraphs),
          new Paragraph({ text: "Diligence sign-off", heading: HeadingLevel.HEADING_2 }),
          ...(memo.signoff.length > 0
            ? memo.signoff.map(
                (item) =>
                  new Paragraph({
                    bullet: { level: 0 },
                    children: [new TextRun({ text: `${item.label}: `, bold: true }), new TextRun(item.status)],
                  }),
              )
            : [new Paragraph({ children: [new TextRun({ text: "No checklist items.", color: MUTE })] })]),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}
