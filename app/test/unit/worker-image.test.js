import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CLAUDE_INTEGRITY, CLAUDE_VERSION } from "../../worker/config.js";
import { ROOT } from "../fixtures/helpers.js";

// REQ-119 criterion 9 (the code design M2WORK, 4.11.1-4.11.3; decisions/0142 Addition 7 for the own network): the
// static rules of app/Dockerfile.worker, its ignore file and the service `worker` of app/compose.yaml. The COPY
// sources of tools/src are the import walk of every file of tools/src/team and of tools/src/pixel-office/mask.js,
// computed here at test time (a copy of the algorithm of F7). Each rule has a damaged copy that is red (WI-2).
// REQ-124 criterion 15 (the code design M3BUILD, 4.14; decisions/0152 Addition 1): the one RUN line of the claude
// CLI, pinned to CLAUDE_VERSION of app/worker/config.js (WI-1, WI-2), and the pins themselves (WI-4).

const read = (/** @type {string} */ rel) =>
  fs.readFileSync(path.join(ROOT, rel), "utf8");
const rel = (/** @type {string} */ p) =>
  path.relative(ROOT, p).split(path.sep).join("/");
const SPEC =
  /(?:^|[^\w$.])(?:import|export)\s*(?:[\w*${},\s]+from\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

/** The files of tools/src outside team/ and mask.js that the relative imports of those reach, sorted. */
function walkOutside() {
  const seen = new Set();
  const outside = new Set();
  const walk = (/** @type {string} */ file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs
      .readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    for (const m of text.matchAll(SPEC)) {
      const s = m[1] ?? m[2];
      if (!s.startsWith(".")) continue;
      const target = path.resolve(path.dirname(file), s);
      const r = rel(target);
      if (
        !r.startsWith("tools/src/team/") &&
        r !== "tools/src/pixel-office/mask.js"
      )
        outside.add(r);
      walk(target);
    }
  };
  const team = path.join(ROOT, "tools", "src", "team");
  for (const f of fs.readdirSync(team, { recursive: true }).map(String))
    if (f.endsWith(".js")) walk(path.join(team, f));
  walk(path.join(ROOT, "tools", "src", "pixel-office", "mask.js"));
  return [...outside].sort();
}

const SECRET_NAME = /TOKEN|KEY|SECRET|PASSWORD|PEPPER|ANTHROPIC/i;

/** The one install line of the claude CLI for a version (pinned text of the code design M3BUILD, 4.14). */
const cliLine = (/** @type {string} */ version) =>
  `RUN npm install --global --ignore-scripts --no-audit --no-fund @anthropic-ai/claude-code@${version} && ln -sf "$(npm root --global)/@anthropic-ai/claude-code/node_modules/@anthropic-ai/claude-code-linux-x64/claude" /usr/local/bin/claude`;

/**
 * The findings of the image rules. `walked`: the files of tools/src the walk reaches outside team/ and mask.js.
 * @param {{ docker: string, base: string, ignore: string, walked: string[] }} o
 * @returns {string[]}
 */
function imageFindings({ docker, base, ignore, walked }) {
  const out = [];
  if (docker.includes("\r")) out.push("LF");
  const lines = docker
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.startsWith("#"));
  if (
    docker.split("\n")[0] !== base.split("\n")[0] ||
    !/^FROM \S+@sha256:[0-9a-f]{64}$/.test(lines[0] ?? "")
  )
    out.push("FROM");
  if (!lines.includes("WORKDIR /sai/app")) out.push("WORKDIR");
  if (!lines.includes("RUN npm ci --omit=dev")) out.push("npm ci");
  const cli = lines.filter(
    (l) => /^RUN\s/i.test(l) && l.includes("claude-code"),
  );
  const cliAt = lines.indexOf(cli[0]);
  if (
    cli.length !== 1 ||
    cli[0] !== cliLine(CLAUDE_VERSION) ||
    lines[cliAt - 1] !== "RUN npm ci --omit=dev" ||
    lines.slice(0, cliAt).some((l) => /^USER\s/i.test(l))
  )
    out.push("CLI line");
  if (lines.some((l) => /^ADD\s/i.test(l))) out.push("ADD");
  const copies = lines
    .filter((l) => l.startsWith("COPY "))
    .map((l) => l.split(/\s+/).slice(1));
  const sources = copies.flatMap((c) => c.slice(0, -1));
  const expected = [
    "app/package.json",
    "app/package-lock.json",
    "app/.npmrc",
    "app/worker",
    "app/public/shared",
    "tools/src/team",
    "tools/src/pixel-office/mask.js",
    ...walked,
  ];
  if (
    JSON.stringify([...sources].sort()) !== JSON.stringify([...expected].sort())
  )
    out.push("COPY sources");
  for (const c of copies) {
    const [to] = c.slice(-1);
    for (const s of c.slice(0, -1)) {
      const ok = s.startsWith("tools/")
        ? to === `/sai/${s}`
        : s === "app/worker"
          ? to === "./worker"
          : s === "app/public/shared"
            ? to === "./public/shared"
            : to === "./";
      if (!ok) out.push(`COPY target ${s}`);
    }
  }
  if (
    !lines.includes(
      "RUN install -d -m 0700 -o node -g node /var/lib/sai-worker",
    )
  )
    out.push("home folder");
  if (!lines.includes("ENV NODE_ENV=production")) out.push("NODE_ENV");
  const users = lines.filter((l) => l.startsWith("USER "));
  if (
    users.length === 0 ||
    users.some((u) => /^USER\s+(root|0)(:|\s|$)/.test(u))
  )
    out.push("USER");
  if (
    lines.at(-1) !== 'CMD ["node", "worker/main.js"]' ||
    lines.filter((l) => /^(CMD|ENTRYPOINT)\b/.test(l)).length !== 1
  )
    out.push("CMD");
  for (const l of lines)
    if (/^(ENV|ARG)\s/.test(l) && SECRET_NAME.test(l)) out.push("secret name");
  const ig = ignore
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.startsWith("#"));
  if (
    ig[0] !== "*" ||
    ig.slice(1).some((l) => !l.startsWith("!")) ||
    JSON.stringify(
      ig
        .slice(1)
        .map((l) => l.slice(1))
        .sort(),
    ) !== JSON.stringify([...expected].sort())
  )
    out.push("ignore");
  return out;
}

/** The block of a service of compose.yaml (its lines after `  <name>:` up to the next service or top-level key). */
function serviceBlock(
  /** @type {string} */ compose,
  /** @type {string} */ name,
) {
  const lines = compose.split("\n");
  const at = lines.indexOf(`  ${name}:`);
  if (at < 0) return null;
  const block = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() === "" || /^\s*#/.test(l)) continue;
    if (!l.startsWith("   ")) break;
    block.push(l);
  }
  return block;
}

/** The lines of a top-level key of compose.yaml. */
function topLevel(/** @type {string} */ compose, /** @type {string} */ key) {
  const lines = compose.split("\n");
  const at = lines.indexOf(`${key}:`);
  if (at < 0) return null;
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (l !== "" && !l.startsWith(" ")) break;
    if (l.trim() !== "") out.push(l);
  }
  return out;
}

/** The sub-block of a key of a service block (the lines indented deeper than the key). */
function subBlock(/** @type {string[]} */ block, /** @type {string} */ key) {
  const at = block.indexOf(`    ${key}:`);
  if (at < 0) return null;
  const out = [];
  for (const l of block.slice(at + 1)) {
    if (!l.startsWith("      ")) break;
    out.push(l);
  }
  return out;
}

const WORKER_ENV = [
  "SAI_APP_URL",
  "SAI_WORKER_MODE",
  "SAI_WORKER_HOME",
  "SAI_WORKER_TOKEN_FILE",
  "SAI_ANTHROPIC_API_KEY_FILE",
  "SAI_MODEL",
];

/** The findings of the compose rules of the service worker. */
function composeFindings(/** @type {string} */ compose) {
  const out = [];
  const w = serviceBlock(compose, "worker");
  if (w === null) return ["no service worker"];
  for (const line of [
    '    profiles: ["worker"]',
    "    read_only: true",
    "    tmpfs: [/tmp]",
    "    cap_drop: [ALL]",
    '    security_opt: ["no-new-privileges:true"]',
    "    pids_limit: 256",
    '    restart: "no"',
    "    stop_grace_period: 120s",
    "    networks: [worker-net]",
  ])
    if (w.filter((l) => l === line).length !== 1) out.push(line.trim());
  const build = subBlock(w, "build");
  if (
    JSON.stringify(build) !==
    JSON.stringify([
      "      context: ..",
      "      dockerfile: app/Dockerfile.worker",
    ])
  )
    out.push("build");
  for (const key of [
    "ports",
    "depends_on",
    "privileged",
    "network_mode",
    "env_file",
    "cap_add",
    "secrets",
    "image",
  ])
    if (w.some((l) => l.startsWith(`    ${key}:`))) out.push(key);
  const env = subBlock(w, "environment") ?? [];
  const names = env.map((l) => l.trim().split(":")[0]);
  if (JSON.stringify(names) !== JSON.stringify(WORKER_ENV))
    out.push("environment");
  for (const n of names)
    if (
      n === "SAI_WORKER_TOKEN" ||
      n.startsWith("ANTHROPIC_") ||
      n === "CLAUDE_CODE_OAUTH_TOKEN"
    )
      out.push(`environment ${n}`);
  if (
    !env.includes("      SAI_WORKER_HOME: /var/lib/sai-worker") ||
    !env.includes(
      "      SAI_WORKER_TOKEN_FILE: /run/secrets/sai/worker_token",
    ) ||
    !env.includes(
      "      SAI_ANTHROPIC_API_KEY_FILE: /run/secrets/sai/anthropic_api_key",
    )
  )
    out.push("environment paths");
  const vols = subBlock(w, "volumes") ?? [];
  if (
    JSON.stringify(vols) !==
    JSON.stringify([
      "      - worker-home:/var/lib/sai-worker",
      "      - type: bind",
      "        source: ${SAI_WORKER_SECRETS_DIR:-/nonexistent-sai-worker-secrets}",
      "        target: /run/secrets/sai",
      "        read_only: true",
      "        bind:",
      "          create_host_path: false",
    ])
  )
    out.push("volumes");
  if (!(topLevel(compose, "volumes") ?? []).includes("  worker-home:"))
    out.push("volume worker-home");
  if (!(topLevel(compose, "networks") ?? []).includes("  worker-net:"))
    out.push("network worker-net");
  for (const name of ["db", "web"]) {
    const b = serviceBlock(compose, name) ?? [];
    if (b.some((l) => l.includes("worker-net")))
      out.push(`${name} joins worker-net`);
  }
  return out;
}

const real = () => ({
  docker: read("app/Dockerfile.worker"),
  base: read("app/Dockerfile"),
  ignore: read("app/Dockerfile.worker.dockerignore"),
  walked: walkOutside(),
});

test("WI-1 the real app/Dockerfile.worker, its ignore file and the service worker of app/compose.yaml keep every rule; the COPY sources of tools/src are the import walk computed now", () => {
  const r = real();
  assert.ok(
    r.walked.length >= 1,
    "the walk reaches files outside team/ and mask.js",
  );
  for (const f of r.walked) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.deepEqual(imageFindings(r), []);
  assert.deepEqual(composeFindings(read("app/compose.yaml")), []);
});

test("WI-2 a damaged copy of each rule is red with its finding", () => {
  const r = real();
  const d = r.docker;
  const swap = (/** @type {string} */ from, /** @type {string} */ to) => {
    assert.ok(d.includes(from), from);
    return d.replace(from, to);
  };
  const docker = [
    ["FROM", d.replace(/@sha256:[0-9a-f]{64}/, `@sha256:${"0".repeat(64)}`)],
    ["FROM", d.replace(/^FROM node:22\.23\.4/, "FROM node:22.23.3")],
    ["FROM", d.replace(/@sha256:[0-9a-f]{64}/, "")],
    ["WORKDIR", swap("WORKDIR /sai/app", "WORKDIR /app")],
    ["npm ci", swap("RUN npm ci --omit=dev", "RUN npm ci")],
    ["npm ci", swap("RUN npm ci --omit=dev\n", "")],
    ...[
      swap(`claude-code@${CLAUDE_VERSION}`, "claude-code@latest"),
      swap(`claude-code@${CLAUDE_VERSION}`, "claude-code@next"),
      swap(`claude-code@${CLAUDE_VERSION}`, `claude-code@^${CLAUDE_VERSION}`),
      swap(`claude-code@${CLAUDE_VERSION}`, "claude-code@0.0.1"),
      swap(" --ignore-scripts", ""),
      swap(`${cliLine(CLAUDE_VERSION)}\n`, ""),
      swap(
        "claude-code/node_modules/@anthropic-ai/claude-code-linux-x64/claude",
        "claude-code/bin/claude.exe", // the wrapper's stub, which exits 1
      ),
      // moved after the first COPY of the worker: no longer right after npm ci
      swap(
        `${cliLine(CLAUDE_VERSION)}\nCOPY app/worker ./worker\n`,
        `COPY app/worker ./worker\n${cliLine(CLAUDE_VERSION)}\n`,
      ),
      // moved after USER node
      swap(`${cliLine(CLAUDE_VERSION)}\n`, "").replace(
        "USER node\n",
        `USER node\n${cliLine(CLAUDE_VERSION)}\n`,
      ),
      // a USER line before it, while it still stands right after npm ci
      swap("RUN npm ci --omit=dev\n", "USER node\nRUN npm ci --omit=dev\n"),
      // a second install line
      swap(
        "ENV NODE_ENV=production",
        "RUN npm install --global @anthropic-ai/claude-code@latest\nENV NODE_ENV=production",
      ),
    ].map((copy) => ["CLI line", copy]),
    [
      "COPY sources",
      swap(
        "COPY app/worker ./worker\n",
        "COPY app/worker ./worker\nCOPY tools/package.json /sai/tools/package.json\n",
      ),
    ],
    [
      "COPY sources",
      swap(
        "COPY app/worker ./worker\n",
        "COPY app/worker ./worker\nCOPY app/server ./server\n",
      ),
    ],
    [
      "COPY sources",
      d
        .split("\n")
        .filter((l) => !l.startsWith(`COPY ${r.walked[0]} `))
        .join("\n"),
    ],
    ["COPY sources", swap("COPY app/public/shared ./public/shared\n", "")],
    [
      "COPY target tools/src/team",
      swap(
        "COPY tools/src/team /sai/tools/src/team",
        "COPY tools/src/team /sai/team",
      ),
    ],
    [
      "ADD",
      swap(
        "COPY app/worker ./worker\n",
        "COPY app/worker ./worker\nADD https://example.test/x.tgz /x\n",
      ),
    ],
    [
      "home folder",
      swap(
        "RUN install -d -m 0700 -o node -g node /var/lib/sai-worker",
        "RUN install -d -m 0777 -o node -g node /var/lib/sai-worker",
      ),
    ],
    ["NODE_ENV", swap("ENV NODE_ENV=production\n", "")],
    ["USER", swap("USER node", "USER root")],
    ["USER", swap("USER node", "USER 0")],
    ["USER", swap("USER node", "USER 0:0")],
    ["USER", swap("USER node\n", "")],
    ["USER", swap("USER node\n", "USER node\nUSER root\n")],
    [
      "CMD",
      swap(
        'CMD ["node", "worker/main.js"]',
        'CMD ["node", "server/node-main.js"]',
      ),
    ],
    ["CMD", swap('CMD ["node", "worker/main.js"]', "CMD node worker/main.js")],
    [
      "CMD",
      swap(
        'CMD ["node", "worker/main.js"]',
        'ENTRYPOINT ["sh"]\nCMD ["node", "worker/main.js"]',
      ),
    ],
    [
      "secret name",
      swap(
        "ENV NODE_ENV=production",
        "ENV NODE_ENV=production\nENV ANTHROPIC_API_KEY=sk-ant-x",
      ),
    ],
    [
      "secret name",
      swap(
        "ENV NODE_ENV=production",
        "ENV NODE_ENV=production\nARG SAI_WORKER_TOKEN",
      ),
    ],
    [
      "secret name",
      swap(
        "ENV NODE_ENV=production",
        "ENV NODE_ENV=production\nENV SECRET_PEPPER=x",
      ),
    ],
    ["LF", d.replace(/\n/g, "\r\n")],
  ];
  for (const [rule, copy] of docker) {
    assert.notEqual(copy, d);
    assert.ok(
      imageFindings({ ...r, docker: copy }).includes(rule),
      `${rule}: ${imageFindings({ ...r, docker: copy }).join(", ")}`,
    );
  }
  const ig = r.ignore;
  for (const copy of [
    ig.replace("!app/worker\n", "!app/worker\n!app/server\n"),
    ig.replace("!app/worker\n", ""),
    ig.replace(/^\*\n/m, ""),
    ig.replace("!tools/src/team\n", "tools/src/team\n"),
  ]) {
    assert.notEqual(copy, ig);
    assert.ok(imageFindings({ ...r, ignore: copy }).includes("ignore"));
  }
  // A walk that reaches one more file (a new import of the core) is red until the file is copied.
  assert.ok(
    imageFindings({
      ...r,
      walked: [...r.walked, "tools/src/planted.js"].sort(),
    }).includes("COPY sources"),
  );
  const c = read("app/compose.yaml");
  const cswap = (/** @type {string} */ from, /** @type {string} */ to) => {
    assert.ok(c.includes(from), from);
    return c.replace(from, to);
  };
  const compose = [
    ...[
      '    profiles: ["worker"]\n',
      "    read_only: true\n",
      "    tmpfs: [/tmp]\n",
      "    cap_drop: [ALL]\n",
      '    security_opt: ["no-new-privileges:true"]\n',
      "    pids_limit: 256\n",
      '    restart: "no"\n',
      "    stop_grace_period: 120s\n",
      "    networks: [worker-net]\n",
    ].map((line) => [line.trim(), cswap(line, "")]),
    [
      "read_only: true",
      cswap("    read_only: true\n", "    read_only: false\n"),
    ],
    [
      "pids_limit: 256",
      cswap("    pids_limit: 256\n", "    pids_limit: 4096\n"),
    ],
    [
      "cap_drop: [ALL]",
      cswap("    cap_drop: [ALL]\n", "    cap_drop: [NET_RAW]\n"),
    ],
    [
      'restart: "no"',
      cswap('    restart: "no"\n', "    restart: unless-stopped\n"),
    ],
    [
      "networks: [worker-net]",
      cswap("    networks: [worker-net]\n", "    networks: [default]\n"),
    ],
    [
      "build",
      cswap(
        "      dockerfile: app/Dockerfile.worker\n",
        "      dockerfile: app/Dockerfile\n",
      ),
    ],
    [
      "ports",
      cswap(
        "    read_only: true\n",
        '    read_only: true\n    ports:\n      - "127.0.0.1:9000:9000"\n',
      ),
    ],
    [
      "privileged",
      cswap(
        "    read_only: true\n",
        "    read_only: true\n    privileged: true\n",
      ),
    ],
    [
      "environment SAI_WORKER_TOKEN",
      cswap(
        "      SAI_MODEL: ${SAI_MODEL:-}\n",
        "      SAI_MODEL: ${SAI_MODEL:-}\n      SAI_WORKER_TOKEN: ${SAI_WORKER_TOKEN:-}\n",
      ),
    ],
    [
      "environment ANTHROPIC_API_KEY",
      cswap(
        "      SAI_MODEL: ${SAI_MODEL:-}\n",
        "      SAI_MODEL: ${SAI_MODEL:-}\n      ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY:-}\n",
      ),
    ],
    [
      "environment paths",
      cswap(
        "      SAI_WORKER_TOKEN_FILE: /run/secrets/sai/worker_token\n",
        "      SAI_WORKER_TOKEN_FILE: /var/lib/sai-worker/worker_token\n",
      ),
    ],
    ["volumes", cswap("      - worker-home:/var/lib/sai-worker\n", "")],
    ["volumes", cswap("        read_only: true\n", "")],
    [
      "volumes",
      cswap(
        "          create_host_path: false\n",
        "          create_host_path: true\n",
      ),
    ],
    [
      "volume worker-home",
      cswap("  db-data:\n  worker-home:\n", "  db-data:\n"),
    ],
    ["network worker-net", cswap("networks:\n  worker-net:\n", "")],
    [
      "web joins worker-net",
      cswap(
        "    depends_on:\n      db:\n",
        "    networks: [worker-net]\n    depends_on:\n      db:\n",
      ),
    ],
  ];
  for (const [rule, copy] of compose) {
    assert.notEqual(copy, c);
    assert.ok(
      composeFindings(copy).includes(rule),
      `${rule}: ${composeFindings(copy).join(", ")}`,
    );
  }
  assert.deepEqual(composeFindings(c.replace("  worker:\n", "  helper:\n")), [
    "no service worker",
  ]);
});

test("WI-3 the two commands of the criterion print nothing: git ls-files app/worker holds no .sh file, and no file of app/worker, app/Dockerfile.worker or app/compose.yaml holds find-generic-password or security find-/add- (each with a planted line found)", () => {
  const listed = execFileSync("git", ["ls-files", "app/worker"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  assert.ok(listed.length >= 15, "git lists the worker files");
  const shell = (/** @type {string[]} */ names) =>
    names.filter((n) => /\.sh$/.test(n));
  assert.deepEqual(shell(listed), []);
  assert.deepEqual(shell([...listed, "app/worker/bin/start.sh"]), [
    "app/worker/bin/start.sh",
  ]);
  const keychain = /find-generic-password|security +(find|add)-/;
  const files = [...listed, "app/Dockerfile.worker", "app/compose.yaml"];
  const hits = files.flatMap((f) =>
    read(f)
      .split("\n")
      .flatMap((l, i) => (keychain.test(l) ? [`${f}:${i + 1}`] : [])),
  );
  assert.deepEqual(hits, []);
  for (const planted of [
    "security find-generic-password -s sai",
    "security  add-generic-password",
    "find-generic-password",
  ])
    assert.ok(keychain.test(planted), planted);
});

test("WI-4 the pins of the claude CLI: the version of the image line is CLAUDE_VERSION, an exact version; the ln points at the binary of the linux-x64 package; CLAUDE_INTEGRITY holds the two sha512 strings of the wrapper and of that package", () => {
  const lines = read("app/Dockerfile.worker")
    .split("\n")
    .filter((l) => !l.startsWith("#") && l.includes("claude-code"));
  assert.equal(lines.length, 1);
  assert.match(CLAUDE_VERSION, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(
    [...lines[0].matchAll(/@anthropic-ai\/claude-code@(\S+)/g)].map(
      (m) => m[1],
    ),
    [CLAUDE_VERSION],
  );
  assert.ok(
    lines[0].endsWith(
      ' && ln -sf "$(npm root --global)/@anthropic-ai/claude-code/node_modules/@anthropic-ai/claude-code-linux-x64/claude" /usr/local/bin/claude',
    ),
    lines[0],
  );
  const sha512 = /^sha512-[A-Za-z0-9+/]{86}==$/;
  assert.deepEqual(Object.keys(CLAUDE_INTEGRITY).sort(), [
    "linux_x64",
    "wrapper",
  ]);
  for (const value of Object.values(CLAUDE_INTEGRITY))
    assert.match(value, sha512);
  const good = CLAUDE_INTEGRITY.wrapper;
  for (const bad of [
    "",
    good.replace("sha512-", "sha1-"),
    good.slice(0, -3),
    `${good}=`,
    `${good} ${good}`,
  ])
    assert.doesNotMatch(bad, sha512);
});
