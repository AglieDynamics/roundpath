import { isOrderFileRole, ORDER_FILE_ROLE_LABEL } from "@/lib/evaluate/material";
import type { OrderMaterial } from "@/lib/evaluate/orders";
import { fileSize } from "@/lib/format";
import r from "./review.module.css";

/** The founder's material, opened through the console's audited file route. */
export function MaterialList({ material }: { material: readonly OrderMaterial[] }) {
  if (material.length === 0) return <p className={r.muted}>No files are attached to this order.</p>;
  return (
    <ul className={r.fileList}>
      {material.map((f) => (
        <li key={f.fileId}>
          {f.status === "ready" ? (
            <a href={`/review/files/${f.fileId}`} target="_blank" rel="noopener">
              {f.fileName}
            </a>
          ) : (
            <span>{f.fileName}</span>
          )}
          <span className={`${r.sub} num`}>
            {isOrderFileRole(f.role) ? ORDER_FILE_ROLE_LABEL[f.role] : f.role} · {fileSize(f.sizeBytes)}
            {f.status === "ready" ? "" : " · upload didn’t finish"}
          </span>
        </li>
      ))}
    </ul>
  );
}
