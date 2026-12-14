import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReleasedReview } from "@/lib/evaluate/premium";
import type { EvaluationView } from "@/lib/evaluate/view";
import { date, dateTime, integer } from "@/lib/format";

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
  quote: { marginTop: 4, marginBottom: 4, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: BLUE },
  signature: { flexDirection: "row", marginBottom: 3 },
  signatureGate: { width: 28, fontWeight: "bold" },
  signatureName: { flexGrow: 1, flexShrink: 1 },
  signatureDate: { color: MUTE },
  muted: { color: MUTE },
  footer: { position: "absolute", left: 40, right: 40, bottom: 24, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTE },
});

/** The signed review of a released Premium report: verdict, signatures, score changes. */
function ReviewSection({ review, view }: { review: ReleasedReview; view: EvaluationView }) {
  const overrides = view.detail?.overrides ?? [];
  return (
    <>
      <View style={styles.section}>
        <Text style={styles.h2} minPresenceAhead={36}>
          Signed review
        </Text>
        {review.verdictLabel ? <Text style={styles.recommendation}>Partner’s verdict: {review.verdictLabel}</Text> : null}
        {review.recommendation ? (
          <View style={styles.quote}>
            <Text>{review.recommendation}</Text>
          </View>
        ) : null}
        {review.signatures.map((sig) => (
          <View key={sig.gate} style={styles.signature} wrap={false}>
            <Text style={styles.signatureGate}>{sig.gate}</Text>
            <Text style={styles.signatureName}>
              {sig.signerName}, {sig.roleLabel.toLowerCase()} ({sig.name})
            </Text>
            <Text style={styles.signatureDate}>Signed {dateTime(sig.signedAt)}</Text>
          </View>
        ))}
        <Text style={styles.muted}>Released {dateTime(review.releasedAt)}.</Text>
      </View>
      <View style={styles.section}>
        <Text style={styles.h2} minPresenceAhead={36}>
          Score changes by reviewers
        </Text>
        {overrides.length === 0 ? <Text style={styles.muted}>No reviewer changed a score from the AI draft.</Text> : null}
        {overrides.map((o) => (
          <View key={`${o.dimension}-${o.criterionId}-${o.at.getTime()}`} style={styles.line} wrap={false}>
            <Text style={styles.bullet}>-</Text>
            <Text style={styles.lineText}>
              {o.criterionId} {o.criterionName}: {o.from} to {o.to} ({o.gate}, {date(o.at)}). {o.reason}
            </Text>
          </View>
        ))}
      </View>
    </>
  );
}

function MemoDocument({ view, review }: { view: EvaluationView; review: ReleasedReview | null }) {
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

        {review ? <ReviewSection review={review} view={view} /> : null}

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

/** Renders the IC memo of an evaluation view to PDF bytes, with the signed review of a released Premium report. */
export function renderMemoPdf(view: EvaluationView, review: ReleasedReview | null = null): Promise<Buffer> {
  return renderToBuffer(<MemoDocument view={view} review={review} />);
}
