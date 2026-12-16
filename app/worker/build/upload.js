// The upload of a built tree (REQ-124; the code design M3BUILD, 4.12): the manifest of the scanned files and its
// sha256, one PUT per file and, only after every file was taken, one request for the artifact. What is sent is what
// the scan saw: every file is read again and hashed, and bytes of another hash are not sent.

import { createHash } from "node:crypto";
import { LIMITS } from "../../public/shared/ai/build-limits.js";
import { canonicalJson } from "../../public/shared/spec/canonical.js";
import { WorkerError } from "../errors.js";

/** @typedef {{ path: string, bytes: number, sha256: string }} ManifestEntry */
/** @typedef {{ ok: false, category: string, reason: string }} UploadFailure */
/**
 * What the upload needs of the context of the handler.
 * @typedef {Pick<import("../jobs/contract.js").HandlerContext, "signal" | "timers" | "send">} UploadContext
 */

/** @param {Uint8Array | string} data a string is hashed as its UTF-8 bytes */
const sha256Of = (data) => createHash("sha256").update(data).digest("hex");

/**
 * The manifest of the files: their path, size and hash, in the code-point order of the paths.
 * @param {ReadonlyArray<ManifestEntry>} files the files of the scan; nothing else of them is taken
 * @returns {ManifestEntry[]}
 */
export function manifestOf(files) {
  return files
    .map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 }))
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

/**
 * The sha256 of the canonical JSON of the manifest, the value `specSha256` gives, at once.
 * @param {ReadonlyArray<ManifestEntry>} manifest
 */
export function manifestSha256(manifest) {
  return sha256Of(canonicalJson(manifest));
}

/** The loop ended the job: the caller throws on with the spend it has not posted. */
const ended = () =>
  new WorkerError("E_ABORTED", "build: the job was ended during the upload");

/**
 * One request of the upload, tried again while the answer is `retry`; null when the app took it.
 * @param {UploadContext} ctx
 * @param {number} attempts
 * @param {() => Promise<import("../jobs/contract.js").HandlerAnswer>} send
 * @returns {Promise<UploadFailure | null>}
 */
async function deliver(ctx, attempts, send) {
  for (let attempt = 1; ; attempt += 1) {
    if (ctx.signal.aborted) throw ended();
    const answer = await send();
    if (answer.kind === "ok") return null;
    if (answer.kind === "aborted") throw ended();
    if (answer.kind === "refused")
      return {
        ok: false,
        category: "invalid_output",
        reason: "upload_refused",
      };
    if (attempt >= attempts)
      return { ok: false, category: "network", reason: "upload_failed" };
    await ctx.timers.sleep(answer.waitMs, ctx.signal);
  }
}

/**
 * Sends the tree: one file request each in the order of the manifest, then the artifact with the status ready. The
 * first failure ends it, so no artifact is asked for while a file is missing. Throws the WorkerError E_ABORTED,
 * without spend, when the job was ended: no request is made after that.
 * @param {UploadContext} ctx
 * @param {object} o
 * @param {ReadonlyArray<ManifestEntry>} o.files the files of the final scan
 * @param {(path: string) => Uint8Array} o.readBytes the bytes of a file of the tree, by its relative path
 * @param {object} o.checks the checks of the tree
 * @param {number} [o.attempts] how often one request is tried
 * @returns {Promise<{ ok: true, manifest_sha256: string, files: number, bytes: number } | UploadFailure>}
 */
export async function uploadTree(
  ctx,
  { files, readBytes, checks, attempts = LIMITS.uploadAttempts },
) {
  const manifest = manifestOf(files);
  let total = 0;
  for (const { path, bytes, sha256 } of manifest) {
    // one copy of the bytes: the one that is hashed is the one that is sent
    let content;
    try {
      content = Buffer.from(readBytes(path));
    } catch {
      content = null;
    }
    // gone, a link now, or changed since the scan
    if (content === null || sha256Of(content) !== sha256)
      return { ok: false, category: "refused", reason: "internal" };
    const body = { path, sha256, content_b64: content.toString("base64") };
    const failure = await deliver(ctx, attempts, () => ctx.send.file(body));
    if (failure !== null) return failure;
    total += bytes;
  }
  const artifact = { manifest, checks, status: "ready" };
  const failure = await deliver(ctx, attempts, () =>
    ctx.send.artifact(artifact),
  );
  if (failure !== null) return failure;
  return {
    ok: true,
    manifest_sha256: manifestSha256(manifest),
    files: manifest.length,
    bytes: total,
  };
}
