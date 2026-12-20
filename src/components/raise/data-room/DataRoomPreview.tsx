import ui from "@/components/ui/ui.module.css";
import { fileSize, integer } from "@/lib/format";
import type { DataRoomFolder, ShareableInvestor } from "@/lib/raise/data-room";
import { DEFAULT_FOLDERS } from "@/lib/raise/data-room-rules";
import s from "./data-room.module.css";

/**
 * What the data room would hold for this founder, from their own data: the folders and files
 * they kept from a trial, else the investors on their raise board they could share it with,
 * else the folders every room starts with.
 */
export function DataRoomPreview({ folders, investors }: { folders: DataRoomFolder[]; investors: ShareableInvestor[] }) {
  if (folders.some((f) => f.files.length > 0)) {
    return (
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col">Folder</th>
              <th scope="col" className="num">
                Files
              </th>
              <th scope="col" className="num">
                Size
              </th>
              <th scope="col" className="num">
                Views
              </th>
            </tr>
          </thead>
          <tbody>
            {folders.map((folder) => (
              <tr key={folder.id}>
                <td>{folder.name}</td>
                <td className="num">{integer(folder.files.length)}</td>
                <td className="num">{fileSize(folder.files.reduce((n, f) => n + f.sizeBytes, 0))}</td>
                <td className="num">{integer(folder.files.reduce((n, f) => n + f.stats.views, 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (investors.length > 0) {
    return (
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <caption className="visually-hidden">Investors on your pipeline you could share the data room with</caption>
          <thead>
            <tr>
              <th scope="col">Who you’d share with</th>
              <th scope="col">Email</th>
              <th scope="col">Folders</th>
            </tr>
          </thead>
          <tbody>
            {investors.slice(0, 8).map((investor) => (
              <tr key={investor.id}>
                <td>{investor.name}</td>
                <td>{investor.contactEmail ?? <span className={s.muted}>Add their email</span>}</td>
                <td className={s.muted}>{DEFAULT_FOLDERS.map((f) => f.name).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">The folders your data room starts with</caption>
        <thead>
          <tr>
            <th scope="col">Folder</th>
            <th scope="col">Shared with</th>
          </tr>
        </thead>
        <tbody>
          {DEFAULT_FOLDERS.map((folder) => (
            <tr key={folder.kind}>
              <td>{folder.name}</td>
              <td className={s.muted}>Investors you choose, each with a verified email</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
