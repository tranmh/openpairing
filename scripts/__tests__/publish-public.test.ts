/**
 * scripts/publish-public.sh: the filtered snapshot, its leak guard and its pushes,
 * in throw-away repositories under a temporary directory (the "public" remote is a
 * local bare one). No network, nothing in this repository is read by git.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.join(__dirname, "..", "publish-public.sh");
const SHIPPED_GUARD = path.join(__dirname, "..", "publish-public.guard");
const GUARD = "scripts/publish-public.guard";
const NOREPLY = "tranmh@users.noreply.github.com";
const FORBIDDEN = "secret.person@example.test";

describe.skipIf(process.platform === "win32")("scripts/publish-public.sh", () => {
  let base: string;
  let repo: string;
  let bare: string;

  /** The caller's git environment (a hook, a user config) must not reach the test repositories. */
  function env(): NodeJS.ProcessEnv {
    const kept = Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("PUBLIC_AUTHOR_"));
    return {
      ...Object.fromEntries(kept),
      NODE_ENV: "test",
      HOME: base,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    };
  }

  function git(...args: string[]): string {
    const run = spawnSync("git", args, { cwd: repo, encoding: "utf8", env: env() });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
    return run.stdout.trim();
  }

  function publish(...args: string[]) {
    const run = spawnSync("bash", [SCRIPT, ...args], { cwd: repo, encoding: "utf8", env: env(), timeout: 60_000 });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, all: `${run.stdout}\n${run.stderr}` };
  }

  function write(file: string, content: string) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  }

  function commitAll(message: string) {
    git("add", "-A");
    git("commit", "-q", "-m", message);
  }

  const candidate = () => git("rev-parse", "refs/public/main-candidate");
  const candidateExists = () => git("for-each-ref", "refs/public") !== "";
  const files = (rev: string) => git("ls-tree", "-r", "--name-only", rev).split("\n");
  const publicHead = () => git("ls-remote", "public", "refs/heads/main").split("\t")[0];

  function addPublicRemote() {
    const init = spawnSync("git", ["init", "-q", "--bare", bare], { env: env(), encoding: "utf8" });
    expect(init.status, init.stderr).toBe(0);
    git("remote", "add", "public", bare);
  }

  /** The first publication: an initial snapshot, pushed by hand. */
  function publishFirst(): string {
    addPublicRemote();
    expect(publish("--initial").status).toBe(0);
    const first = candidate();
    git("push", "-q", "public", `${first}:refs/heads/main`);
    return first;
  }

  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), "publish-public-"));
    repo = path.join(base, "repo");
    bare = path.join(base, "public.git");
    mkdirSync(repo);
    git("init", "-q", "-b", "master");
    git("config", "user.name", "Private Person");
    git("config", "user.email", "private@example.test");
    write(".publicignore", "# private\n\nprivate/\nnotes/one [x].txt\n");
    write(GUARD, "# patterns\nsecret\\.person@example\\.test\tallow:messages/*.json\n");
    write("package.json", '{\n  "name": "x",\n  "version": "1.2.3"\n}\n');
    write("private/children.csv", "names\n");
    write("private/deep/more.csv", "names\n");
    write("notes/one [x].txt", "excluded\n");
    write("notes/two.txt", "kept\n");
    write("privateer.txt", "kept, only shares a prefix\n");
    write("src/über.txt", "export {};\n");
    commitAll("private history");
  });

  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it("builds a parentless commit without the excluded paths, under the public identity", () => {
    const head = git("rev-parse", "HEAD");
    const run = publish();
    expect(run.status, run.all).toBe(0);

    const commit = candidate();
    expect(run.stdout).toContain(commit);
    expect(run.stdout).toContain("none — initial");
    expect(run.stdout).toContain("excluded:  3 files");
    expect(files(commit)).toEqual(
      expect.arrayContaining([".publicignore", "notes/two.txt", "package.json", "privateer.txt"]),
    );
    expect(files(commit)).toHaveLength(files("HEAD").length - 3);
    expect(files(commit).filter((f) => f.startsWith("private/") || f.includes("one"))).toEqual([]);

    expect(git("log", "-1", "--format=%ae %ce", commit)).toBe(`${NOREPLY} ${NOREPLY}`);
    expect(git("log", "-1", "--format=%P", commit)).toBe("");
    expect(git("log", "-1", "--format=%s", commit)).toMatch(/^OpenPairing 1\.2\.3 — snapshot \d{4}-\d\d-\d\d$/);
    expect(git("cat-file", "commit", commit)).not.toContain(head);
    expect(readFileSync(path.join(repo, ".git/public-snapshots.log"), "utf8")).toContain(`${commit} ${head} `);

    expect(git("status", "--porcelain")).toBe("");
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("publishes the committed source, not the working tree or the index", () => {
    write("notes/two.txt", "dirty\n");
    write("staged.txt", "staged\n");
    git("add", "staged.txt");
    const before = git("status", "--porcelain");
    expect(publish().status).toBe(0);
    expect(git("show", `${candidate()}:notes/two.txt`)).toBe("kept");
    expect(files(candidate())).not.toContain("staged.txt");
    expect(git("status", "--porcelain")).toBe(before);
  });

  it("filters a --source that differs from the checked-out commit", () => {
    git("checkout", "-q", "-b", "release");
    write("private/children.csv", "other names\n");
    commitAll("on release");
    git("checkout", "-q", "master");
    write("private/children.csv", "newer names\n");
    commitAll("on master");
    const run = publish("--source", "release");
    expect(run.status, run.all).toBe(0);
    expect(files(candidate()).some((f) => f.startsWith("private/"))).toBe(false);
  });

  it("warns about an entry that matches nothing", () => {
    write(".publicignore", "private/\nno/such/file\n");
    commitAll("stale entry");
    const run = publish();
    expect(run.status, run.all).toBe(0);
    expect(run.stderr).toContain("nothing matches no/such/file");
  });

  it("continues the public history, and has nothing to publish without a change", () => {
    const first = publishFirst();

    const same = publish();
    expect(same.status, same.all).toBe(0);
    expect(same.stdout).toContain("nothing to publish");
    expect(candidate()).toBe(first);

    write("private/children.csv", "only an excluded file changed\n");
    commitAll("private change");
    expect(publish().stdout).toContain("nothing to publish");

    write("notes/two.txt", "changed\n");
    commitAll("public change");
    const next = publish();
    expect(next.status, next.all).toBe(0);
    expect(git("log", "-1", "--format=%P", candidate())).toBe(first);
    expect(next.stdout).toContain(`git push public ${candidate()}:refs/heads/main`);
    expect(publicHead()).toBe(first);
  });

  it("pushes a child commit without force", () => {
    const first = publishFirst();
    write("notes/two.txt", "changed\n");
    commitAll("public change");
    const run = publish("--push");
    expect(run.status, run.all).toBe(0);
    expect(publicHead()).toBe(candidate());
    expect(git("rev-list", "--parents", "-1", publicHead()).split(" ")[1]).toBe(first);
    expect(git("ls-remote", "--heads", "public").split("\n")).toHaveLength(1);
  });

  it("never pushes an initial commit: prints the force push instead", () => {
    const first = publishFirst();
    const run = publish("--initial", "--push");
    expect(run.status, run.all).toBe(4);
    expect(run.stdout).toContain(`git push --force public ${candidate()}:refs/heads/main`);
    expect(git("log", "-1", "--format=%P", candidate())).toBe("");
    expect(publicHead()).toBe(first);
  });

  it("refuses --push without the remote, and an unknown source", () => {
    expect(publish("--push")).toMatchObject({ status: 1, stderr: expect.stringContaining("no git remote named public") });
    expect(publish("--source", "nope").status).toBe(1);
    expect(publish("--nope").status).toBe(2);
    expect(candidateExists()).toBe(false);
  });

  it("stops on forbidden text and names the file; an allowed path passes", () => {
    write("messages/de.json", `{ "mail": "${FORBIDDEN}" }\n`);
    commitAll("allowed");
    expect(publish().status).toBe(0);
    git("update-ref", "-d", "refs/public/main-candidate");

    write("src/contact.txt", `// ${FORBIDDEN}\n`);
    commitAll("leak");
    const run = publish();
    expect(run.status, run.all).toBe(3);
    expect(run.stderr).toContain("src/contact.txt:1:");
    expect(run.stderr).not.toContain("messages/de.json");
    expect(candidateExists()).toBe(false);
  });

  it.each(["docs/x.SWT", "docs/a/list.xlsx", "certs/site.pem", ".env", "app/.env.local", "lib/tool.jar"])(
    "stops on the file %s",
    (file) => {
      write(file, "x\n");
      commitAll("leak");
      const run = publish();
      expect(run.status, run.all).toBe(3);
      expect(run.stderr).toContain(file);
    },
  );

  it("lets .env.example pass", () => {
    write(".env.example", "A=\n");
    commitAll("example");
    expect(publish().status).toBe(0);
  });

  it("fails closed on a broken guard pattern or a missing guard file", () => {
    write(GUARD, "broken(\n");
    commitAll("broken guard");
    expect(publish().status).toBe(1);
    git("rm", "-q", GUARD);
    git("commit", "-q", "-m", "no guard");
    expect(publish()).toMatchObject({ status: 1, stderr: expect.stringContaining(GUARD) });
  });

  // The shipped guard file is not part of the public repository (.publicignore).
  it.skipIf(!existsSync(SHIPPED_GUARD))("runs with the shipped guard patterns", () => {
    copyFileSync(SHIPPED_GUARD, path.join(repo, GUARD));
    commitAll("shipped guard");
    const clean = publish();
    expect(clean.status, clean.all).toBe(0);

    const header = ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ");
    write("src/__tests__/key.txt", header);
    write("src/key.txt", header);
    write("deploy.txt", ["VAPID_PRIVATE_KEY", "a".repeat(43)].join("="));
    commitAll("leaks");
    const run = publish();
    expect(run.status, run.all).toBe(3);
    expect(run.stderr).toContain("src/key.txt:1:");
    expect(run.stderr).toContain("deploy.txt:1:");
    expect(run.stderr).not.toContain("src/__tests__/key.txt");
  });
});
