// The payload of the build job that the docker job seeds (REQ-124 criterion 15; the code design M3BUILD, 4.14,
// step C-5): a CI helper, not product code (no test here; CIW-5 of unit/ci-workflow.test.js checks it). Run by
// node it prints the payload of build-job.sql as one JSON text: the ТЗ body is the build fixture of the worker,
// its sha256 is specSha256 of that body, and the organisation is the owner organisation of worker-job.sql.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { specSha256 } from "../../../public/shared/spec/canonical.js";

const SPEC = new URL(
  "../../../worker/fixtures/build/approved-spec.json",
  import.meta.url,
);

export async function buildPayload() {
  const body = JSON.parse(fs.readFileSync(SPEC, "utf8"));
  return {
    org_id: "c2000000-0000-4000-8000-000000000001",
    start: "start",
    version: 1,
    sha256: await specSha256(body),
    body,
    ceiling_cents: 100,
    run_cap_cents: 50,
  };
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  try {
    process.stdout.write(JSON.stringify(await buildPayload()));
  } catch {
    process.stderr.write("build-payload: the build fixture cannot be read\n");
    process.exitCode = 1;
  }
