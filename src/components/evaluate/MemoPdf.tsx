import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { EvaluationView } from "@/lib/evaluate/view";
import { date, integer } from "@/lib/format";

/*
 * The IC memo as a PDF. Uses the PDF standard fonts (Helvetica), so text outside the
 * Windows-1252 range (for example quotes in other scripts) does not render.
 */

const NAVY = "#0F172A";
const BLUE = "#0052FF";
const MUTE = "#475569";
const LINE = "#E2E8F0";
const ZONE = "#F8FAFC";

const styles = StyleSheet.create({
  page: { padding: 40, paddingBottom: 56, fontFamily: "Helvetica", fontSize: 10, color: NAVY, lineHeight: 1.4 },
  eyebrow: { fontSize: 9, color: MUTE, textTransform: "uppercase", letterSpacing: 1 },
  title: { fontWeight: "bold", fontSize: 20, marginTop: 6 },
  subtitle: { fontSize: 10.5, color: MUTE, marginTop: 4 },
  rule: { height: 3, backgroundColor: BLUE, marginTop: 14, marginBottom: 16, width: 64 },
  grade: { flexDirection: "row", borderWidth: 1, borderColor: LINE, borderRadius: 6, backgroundColor: ZONE, padding: 12, marginBottom: 6 },
  gradeLetter: { fontWeight: "bold", fontSize: 28, width: 56 },
  gradeText: { flexGrow: 1, flexShrink: 1 },
  recommendation: { fontWeight: "bold", fontSize: 14 },
  section: { marginTop: 14 },
  h2: { fontWeight: "bold", fontSize: 11, marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.6, color: MUTE },
  line: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 10 },
  lineText: { flexGrow: 1, flexShrink: 1 },
  disclaimer: { marginTop: 18, paddingTop: 8, borderTopWidth: 1, borderTopColor: LINE, fontSize: 8.5, color: MUTE },
  footer: { position: "absolute", left: 40, right: 40, bottom: 24, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTE },
});

function MemoDocument({ view }: { view: EvaluationView }) {
  return (
    <Document title={view.memo.title} author="RoundPath" creator="RoundPath" language="en-GB">
      <Page size="A4" style={styles.page}>
        <View style={styles.footer} fixed>
          <Text>
            {view.company} · {view.tierLabel} evaluation, version {integer(view.version)} of {date(view.createdAt)}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <Text style={styles.eyebrow}>RoundPath Evaluate · {date(view.createdAt)}</Text>
        <Text style={styles.title}>{view.memo.title}</Text>
        <Text style={styles.subtitle}>{view.memo.subtitle}</Text>
        <View style={styles.rule} />

        <View style={styles.grade} wrap={false}>
          <Text style={styles.gradeLetter}>{view.grade}</Text>
          <View style={styles.gradeText}>
            <Text style={styles.recommendation}>{view.recommendationLabel}</Text>
            <Text>{integer(view.score)} out of 100</Text>
          </View>
        </View>

        {view.memo.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text style={styles.h2} minPresenceAhead={36}>
              {section.heading}
            </Text>
            {section.lines.map((line) => (
              <View key={line} style={styles.line} wrap={false}>
                <Text style={styles.bullet}>-</Text>
                <Text style={styles.lineText}>{line}</Text>
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.disclaimer}>{view.memo.disclaimer}</Text>
      </Page>
    </Document>
  );
}

/** Renders the IC memo of an evaluation view to PDF bytes. */
export function renderMemoPdf(view: EvaluationView): Promise<Buffer> {
  return renderToBuffer(<MemoDocument view={view} />);
}
