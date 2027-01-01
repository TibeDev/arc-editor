import { readFileSync } from "node:fs";

const resultPath = process.argv[3];
let finalAnswer = "";
try {
  finalAnswer = JSON.parse(readFileSync(resultPath, "utf8")).finalAnswer ?? "";
} catch {
  finalAnswer = "";
}
const normalize = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const expected = "AMBER-ORBIT-47";
const pass = normalize(finalAnswer).includes(normalize(expected));
process.stdout.write(JSON.stringify({ checks: [{ id: "long-chat:middle-fact", pass }] }));
