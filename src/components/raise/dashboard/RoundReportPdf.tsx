import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { date, DASH, integer, money, percent } from "@/lib/format";
import type { RoundReport } from "@/lib/raise/exports";
import type { BoardCard } from "@/lib/raise/pipeline";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";

/*
 * Board-ready round report. Uses the PDF standard fonts (Helvetica), so text stays within
 * the Windows-1252 range: no arrows or other symbols outside it.
 */

const NAVY = "#0F172A";
const BLUE = "#0052FF";
const MUTE = "#475569";
const LINE = "#E2E8F0";
const ZONE = "#F8FAFC";

const styles = StyleSheet.create({
  page: { padding: 40, paddingBottom: 56, fontFamily: "Helvetica", fontSize: 10, color: NAVY },
  eyebrow: { fontSize: 9, color: MUTE, textTransform: "uppercase", letterSpacing: 1 },
  title: { fontWeight: "bold", fontSize: 22, marginTop: 6 },
  subtitle: { fontSize: 10.5, color: MUTE, marginTop: 6 },
  rule: { height: 3, backgroundColor: BLUE, marginTop: 14, marginBottom: 18, width: 64 },
  kpis: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 },
  kpi: { width: "33.33%", paddingHorizontal: 4, marginBottom: 8 },
  kpiBox: { borderWidth: 1, borderColor: LINE, borderRadius: 6, padding: 10 },
  kpiValue: { fontWeight: "bold", fontSize: 16 },
  kpiLabel: { fontSize: 8.5, color: MUTE, marginTop: 2 },
  track: { height: 8, backgroundColor: ZONE, borderRadius: 4, borderWidth: 1, borderColor: LINE, marginTop: 4 },
  fill: { height: 6, backgroundColor: BLUE, borderRadius: 3 },
  progressNote: { fontSize: 9, color: MUTE, marginTop: 4 },
  section: { marginTop: 18 },
  h2: { fontWeight: "bold", fontSize: 12, marginBottom: 6 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE, paddingVertical: 5 },
  head: { flexDirection: "row", backgroundColor: ZONE, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: LINE },
  th: { fontWeight: "bold", fontSize: 8.5, color: MUTE, paddingHorizontal: 4 },
  td: { paddingHorizontal: 4 },
  right: { textAlign: "right" },
  empty: { color: MUTE, paddingVertical: 6 },
  footer: { position: "absolute", left: 40, right: 40, bottom: 24, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTE },
});

type Column<T> = { label: string; width: string; align?: "right"; value: (row: T) => string };

function Table<T>({ columns, rows, empty }: { columns: Column<T>[]; rows: T[]; empty: string }) {
  if (rows.length === 0) return <Text style={styles.empty}>{empty}</Text>;
  return (
    <View>
      <View style={styles.head} fixed>
        {columns.map((c) => (
          <Text key={c.label} style={[styles.th, { width: c.width }, c.align === "right" ? styles.right : {}]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((row, i) => (
        <View key={i} style={styles.row} wrap={false}>
          {columns.map((c) => (
            <Text key={c.label} style={[styles.td, { width: c.width }, c.align === "right" ? styles.right : {}]}>
              {c.value(row)}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function RoundReportDocument({ report }: { report: RoundReport }) {
  const { summary, currency } = report;
  const progress = summary.progress === null ? null : Math.min(summary.progress, 1);
  const kpis = [
    { label: "Target", value: money(summary.target, currency) },
    { label: "Committed", value: money(summary.committed, currency) },
    { label: "Of target committed", value: percent(summary.progress, { ratio: true, digits: 0 }) },
    { label: "Active investors", value: integer(summary.kpis.active) },
    { label: "In meetings or later", value: integer(summary.kpis.meetingOrLater) },
    { label: "Median days to reply", value: integer(summary.medianDaysToReply) },
  ];
  const investorColumns: Column<BoardCard>[] = [
    { label: "Investor", width: "34%", value: (c) => c.name },
    { label: "Stage", width: "16%", value: (c) => RAISE_STAGE_LABEL[c.stage] },
    { label: "Targeted", width: "14%", align: "right", value: (c) => money(c.amountTargeted, currency) },
    { label: "Next step", width: "36%", value: (c) => [c.nextStep, c.dueDate ? `by ${date(c.dueDate)}` : null].filter(Boolean).join(" ") || DASH },
  ];

  return (
    <Document title={`${report.companyName}: ${report.roundName} report`} author="RoundPath" creator="RoundPath" language="en-GB">
      <Page size="A4" style={styles.page}>
        <View style={styles.footer} fixed>
          <Text>
            {report.companyName} · Prepared with RoundPath on {date(report.generatedOn)}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <Text style={styles.eyebrow}>Round report · {date(report.generatedOn)}</Text>
        <Text style={styles.title}>
          {report.companyName}: {report.roundName}
        </Text>
        <Text style={styles.subtitle}>
          {report.targetClose ? `Target close ${date(report.targetClose)}` : "No target close date set"}
        </Text>
        <View style={styles.rule} />

        <View style={styles.kpis}>
          {kpis.map((k) => (
            <View key={k.label} style={styles.kpi}>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiValue}>{k.value}</Text>
                <Text style={styles.kpiLabel}>{k.label}</Text>
              </View>
            </View>
          ))}
        </View>
        {progress !== null ? (
          <View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${progress * 100}%` }]} />
            </View>
            <Text style={styles.progressNote}>Committed counts amounts on investors in the Committed column.</Text>
          </View>
        ) : null}

        <View style={styles.section} wrap={false}>
          <Text style={styles.h2} minPresenceAhead={48}>Pipeline by stage</Text>
          <Table
            columns={[
              { label: "Stage", width: "50%", value: (r) => RAISE_STAGE_LABEL[r.stage] },
              { label: "Investors", width: "20%", align: "right", value: (r) => integer(r.count) },
              { label: "Targeted", width: "30%", align: "right", value: (r) => (r.targeted > 0 ? money(r.targeted, currency) : DASH) },
            ]}
            rows={summary.byStage}
            empty="No investors yet."
          />
        </View>

        <View style={styles.section} wrap={false}>
          <Text style={styles.h2} minPresenceAhead={48}>Conversion between stages</Text>
          <Table
            columns={[
              { label: "From", width: "30%", value: (r) => RAISE_STAGE_LABEL[r.from] },
              { label: "To", width: "30%", value: (r) => RAISE_STAGE_LABEL[r.to] },
              { label: "Reached", width: "13%", align: "right", value: (r) => integer(r.reached) },
              { label: "Advanced", width: "13%", align: "right", value: (r) => integer(r.advanced) },
              { label: "Rate", width: "14%", align: "right", value: (r) => percent(r.rate, { ratio: true, digits: 0 }) },
            ]}
            rows={summary.conversion}
            empty="No investors yet."
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.h2} minPresenceAhead={48}>Committed</Text>
          <Table
            columns={[
              { label: "Investor", width: "60%", value: (c: BoardCard) => c.name },
              { label: "Committed", width: "40%", align: "right", value: (c: BoardCard) => money(c.amountCommitted, currency) },
            ]}
            rows={report.committed}
            empty="No commitments yet."
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.h2} minPresenceAhead={48}>In meetings, diligence and term sheet</Text>
          <Table columns={investorColumns} rows={report.engaged} empty="No investors at these stages yet." />
        </View>

      </Page>
    </Document>
  );
}

/** Renders the round report to PDF bytes. */
export function renderRoundReportPdf(report: RoundReport): Promise<Buffer> {
  return renderToBuffer(<RoundReportDocument report={report} />);
}
