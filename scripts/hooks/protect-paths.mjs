import { editedFile, readHookInput } from "./read-input.mjs";

const file = editedFile(readHookInput());
const protectedPrefixes = ["dist/", "src-tauri/target/", "src-tauri/gen/", "src-tauri/remote-dist/"];
if (protectedPrefixes.some((prefix) => file.startsWith(prefix))) {
  process.stderr.write(`${file} is build output. Change the source and rebuild instead.\n`);
  process.exit(2);
}
if (file === "package-lock.json") {
  process.stderr.write("package-lock.json changes only through npm install or npm uninstall.\n");
  process.exit(2);
}
