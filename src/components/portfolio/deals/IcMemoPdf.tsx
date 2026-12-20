import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { pdfSafeText, type MemoBlock, type MemoDocument } from "@/lib/portfolio/ic-memo";

/*
 * IC memo as PDF. Uses the PDF standard fonts (Helvetica), so every string passes through
 * pdfSafeText: characters outside Windows-1252 print as "?" instead of garbage.
 */

const NAVY = "#0F172A";
const BLUE = "#0052FF";
const MUTE = "#475569";
const LINE = "#E2E8F0";

const styles = StyleSheet.create({
  page: { padding: 48, paddingBottom: 60, fontFamily: "Helvetica", fontSize: 10.5, lineHeight: 1.45, color: NAVY },
  eyebrow: { fontSize: 9, color: MUTE, textTransform: "uppercase", letterSpacing: 1 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 20, marginTop: 6, lineHeight: 1.2 },
  subtitle: { fontSize: 10, color: MUTE, marginTop: 6 },
  rule: { height: 3, backgroundColor: BLUE, marginTop: 14, marginBottom: 16, width: 64 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 12.5, marginTop: 14, marginBottom: 5 },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 15, marginTop: 16, marginBottom: 6 },
  paragraph: { marginBottom: 7 },
  bullet: { flexDirection: "row", marginBottom: 3, paddingLeft: 4 },
  bulletMark: { width: 12 },
  bulletText: { flex: 1 },
  signoff: { marginTop: 6, borderTopWidth: 1, borderTopColor: LINE },
  signoffRow: { flexDirection: "row", paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: LINE },
  signoffLabel: { width: "40%", fontFamily: "Helvetica-Bold" },
  signoffStatus: { width: "60%", color: MUTE },
  footer: { position: "absolute", left: 48, right: 48, bottom: 28, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTE },
});

function Block({ block }: { block: MemoBlock }) {
  switch (block.kind) {
    case "title":
      return (
        <Text style={styles.h1} minPresenceAhead={40}>
          {pdfSafeText(block.text)}
        </Text>
      );
    case "heading":
      return (
        <Text style={styles.h2} minPresenceAhead={40}>
          {pdfSafeText(block.text)}
        </Text>
      );
    case "paragraph":
      return <Text style={styles.paragraph}>{pdfSafeText(block.text)}</Text>;
    case "bullets":
      return (
        <View style={styles.paragraph}>
          {block.items.map((item, i) => (
            <View key={i} style={styles.bullet} wrap={false}>
              <Text style={styles.bulletMark}>•</Text>
              <Text style={styles.bulletText}>{pdfSafeText(item)}</Text>
            </View>
          ))}
        </View>
      );
  }
}

function IcMemoDocument({ memo }: { memo: MemoDocument }) {
  const title = pdfSafeText(memo.title);
  return (
    <Document title={title} author="RoundPath" creator="RoundPath" language="en-GB">
      <Page size="A4" style={styles.page}>
        <View style={styles.footer} fixed>
          <Text>Confidential · {title}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <Text style={styles.eyebrow}>Investment committee memo</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{pdfSafeText(memo.subtitle)}</Text>
        <View style={styles.rule} />
        {memo.blocks.map((block, i) => (
          <Block key={i} block={block} />
        ))}
        <View>
          <Text style={styles.h2} minPresenceAhead={60}>
            Diligence sign-off
          </Text>
          {memo.signoff.length > 0 ? (
            <View style={styles.signoff}>
              {memo.signoff.map((item, i) => (
                <View key={i} style={styles.signoffRow} wrap={false}>
                  <Text style={styles.signoffLabel}>{pdfSafeText(item.label)}</Text>
                  <Text style={styles.signoffStatus}>{pdfSafeText(item.status)}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.signoffStatus}>No checklist items.</Text>
          )}
        </View>
      </Page>
    </Document>
  );
}

/** Renders the IC memo to PDF bytes. */
export function renderIcMemoPdf(memo: MemoDocument): Promise<Buffer> {
  return renderToBuffer(<IcMemoDocument memo={memo} />);
}
