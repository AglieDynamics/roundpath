import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { date } from "@/lib/format";
import { FIGURE_TABLE } from "@/lib/lp/figures";
import { parsePeriod } from "@/lib/lp/periods";
import { REPORT_KIND_LABEL, formatFigure, toBlocks, type Block, type ReportFigures, type ReportKind } from "@/lib/lp/template";
import { pdfSafeText } from "@/lib/portfolio/ic-memo";

/*
 * LP letter or capital account statement as PDF, rendered on demand from the report's frozen
 * text and figures, so a download always matches what was generated. Uses the PDF standard
 * fonts (Helvetica): every string passes through pdfSafeText.
 */

const NAVY = "#0F172A";
const BLUE = "#0052FF";
const MUTE = "#475569";
const LINE = "#E2E8F0";
const ZONE = "#F8FAFC";

const styles = StyleSheet.create({
  page: { padding: 48, paddingBottom: 64, fontFamily: "Helvetica", fontSize: 10.5, lineHeight: 1.45, color: NAVY },
  eyebrow: { fontSize: 9, color: MUTE, textTransform: "uppercase", letterSpacing: 1 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 19, marginTop: 6, lineHeight: 1.2 },
  subtitle: { fontSize: 10, color: MUTE, marginTop: 6 },
  rule: { height: 3, backgroundColor: BLUE, marginTop: 14, marginBottom: 16, width: 64 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 12.5, marginTop: 12, marginBottom: 5 },
  paragraph: { marginBottom: 7 },
  bullet: { flexDirection: "row", marginBottom: 3, paddingLeft: 4 },
  bulletMark: { width: 12 },
  bulletText: { flex: 1 },
  table: { marginTop: 8, borderTopWidth: 1, borderTopColor: LINE },
  tableHead: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 6, backgroundColor: ZONE, borderBottomWidth: 1, borderBottomColor: LINE },
  row: { flexDirection: "row", paddingVertical: 3, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: LINE },
  label: { width: "62%" },
  labelText: { fontFamily: "Helvetica-Bold" },
  formula: { fontSize: 8, lineHeight: 1.2, color: MUTE },
  value: { width: "38%", textAlign: "right" },
  headText: { fontSize: 9, color: MUTE },
  footer: { position: "absolute", left: 48, right: 48, bottom: 28, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTE },
});

export type ReportPdfInput = {
  kind: ReportKind;
  title: string;
  managerName: string;
  vehicleName: string;
  period: string;
  body: string;
  figures: ReportFigures;
  publishedAt: Date | null;
};

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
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

function ReportDocument({ report }: { report: ReportPdfInput }) {
  const title = pdfSafeText(report.title);
  const currency = typeof report.figures.currency === "string" ? report.figures.currency : "EUR";
  const asOf = typeof report.figures.as_of === "string" ? report.figures.as_of : null;
  const periodLabel = parsePeriod(report.period)?.label ?? report.period;
  const status = report.publishedAt ? `Published ${date(report.publishedAt)}` : "Draft, not published";
  return (
    <Document title={title} author={pdfSafeText(report.managerName)} creator="RoundPath" language="en-GB">
      <Page size="A4" style={styles.page}>
        <View style={styles.footer} fixed>
          <Text>
            {pdfSafeText(report.managerName)} · {status} · Records only: RoundPath never holds or moves money.
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <Text style={styles.eyebrow}>
          {REPORT_KIND_LABEL[report.kind]} · {pdfSafeText(report.managerName)}
        </Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>
          {pdfSafeText(report.vehicleName)} · {periodLabel}
          {asOf ? ` · figures as of ${date(asOf)}` : ""}
        </Text>
        <View style={styles.rule} />
        {toBlocks(report.body).map((block, i) => (
          <BlockView key={i} block={block} />
        ))}
        <View>
          <Text style={styles.h2} minPresenceAhead={80}>
            {report.kind === "capital_account" ? "Capital account" : "Key figures"}
          </Text>
          <View style={styles.table}>
            <View style={styles.tableHead}>
              <Text style={[styles.label, styles.headText]}>Figure</Text>
              <Text style={[styles.value, styles.headText]}>Value ({currency})</Text>
            </View>
            {FIGURE_TABLE[report.kind].map((row) => (
              <View key={row.name} style={styles.row} wrap={false}>
                <View style={styles.label}>
                  <Text style={styles.labelText}>{pdfSafeText(row.label)}</Text>
                  <Text style={styles.formula}>{pdfSafeText(row.formula)}</Text>
                </View>
                <Text style={styles.value}>{pdfSafeText(formatFigure(row.format, report.figures[row.name], currency))}</Text>
              </View>
            ))}
          </View>
        </View>
      </Page>
    </Document>
  );
}

/** Renders a report to PDF bytes from its frozen text and figures. */
export function renderReportPdf(report: ReportPdfInput): Promise<Buffer> {
  return renderToBuffer(<ReportDocument report={report} />);
}
