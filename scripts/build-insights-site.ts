import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildWorkflowInsightsSite } from "../src/insights.js";

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(distRoot, "..");

const result = await buildWorkflowInsightsSite({ workspaceRoot: projectRoot });
console.log(`insights site written: ${result.htmlPath}`);
console.log(`insights data written: ${result.dataPath}`);
console.log(`runs=${result.report.totals.runs} adapters=${result.report.totals.adapters}`);
