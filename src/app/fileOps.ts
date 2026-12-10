import { copyFile, mkdir, readDir } from "@tauri-apps/plugin-fs";
import type { DiskFile } from "../lib/files";

export async function copyTreeEntry(
  source: string,
  destination: string,
  kind: DiskFile["kind"],
) {
  if (kind === "directory") {
    await mkdir(destination);
    for (const child of await readDir(source)) {
      await copyTreeEntry(
        `${source}/${child.name}`,
        `${destination}/${child.name}`,
        child.isDirectory ? "directory" : "file",
      );
    }
  } else {
    await copyFile(source, destination);
  }
}
