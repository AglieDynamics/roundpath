import { HoldingsPreview } from "@/components/portfolio/positions/HoldingsPreview";
import { Stack } from "@/components/ui/Layout";
import { SoftWall } from "@/components/ui/SoftWall";
import type { HoldingsPreview as HoldingsPreviewData } from "@/lib/portfolio/companies";
import type { LpPreview } from "@/lib/lp/preview";
import type { WorkspaceContext } from "@/lib/session";
import { ReportBlocks } from "./ReportBlocks";
import s from "./lp.module.css";

/**
 * LP reporting's paywall: the default quarterly letter filled with the workspace's own
 * figures, or its companies when it has no vehicle yet.
 */
export function LpWall({
  ctx,
  title,
  description,
  preview,
  holdings,
}: {
  ctx: WorkspaceContext;
  title: string;
  description: string;
  preview: LpPreview;
  holdings: HoldingsPreviewData;
}) {
  return (
    <SoftWall
      ctx={ctx}
      feature="lp_reporting"
      title={title}
      description={description}
      preview={
        preview.kind === "letter" ? (
          <Stack tight>
            <p className={s.lead}>
              Your {preview.periodLabel} letter for {preview.vehicleName}, from your own figures:
            </p>
            <div className={s.paper}>
              <ReportBlocks blocks={preview.blocks} label={`Preview of the ${preview.periodLabel} letter`} />
            </div>
          </Stack>
        ) : (
          <HoldingsPreview preview={holdings} columns={["Cost", "Value", "Multiple"]} />
        )
      }
    />
  );
}
