import crypto from "crypto";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { parse as parseYaml } from "yaml";
import { db } from "./db";
import { offlineAdminBootstrap } from "@/lib/offline/paths";

type BootstrapClient = Pick<typeof db, "user">;

interface AdminYmlConfig {
  email: string;
  password: string;
}

/**
 * Where admin.yml lives and the role of the bootstrap row: ./admin.yml and
 * SUPER_ADMIN, or — in the offline profile — the data directory's admin.yml
 * and the local owner's ADMIN (docs/plans/offline-single-binary.md).
 */
function bootstrapTarget(): { ymlPath: string; role: "SUPER_ADMIN" | "ADMIN" } {
  return offlineAdminBootstrap() ?? { ymlPath: path.join(process.cwd(), "admin.yml"), role: "SUPER_ADMIN" };
}

/**
 * The file's text, or null when it is missing. Two separate reads on purpose:
 * the hosted path stays the static `./admin.yml` it always was (traced as
 * before), and the offline data directory's path — known only at run time,
 * never part of a build — is kept out of the build trace. A path computed at
 * run time in one shared call made Turbopack trace the whole project into
 * the hosted standalone and so into the image (docs/plans/offline-single-binary.md,
 * finding 31).
 */
function readAdminYmlText(): string | null {
  const offline = offlineAdminBootstrap();
  if (offline) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ offline.ymlPath)) return null;
    return fs.readFileSync(/*turbopackIgnore: true*/ offline.ymlPath, "utf-8");
  }
  const ymlPath = path.join(process.cwd(), "admin.yml");
  if (!fs.existsSync(ymlPath)) return null;
  return fs.readFileSync(ymlPath, "utf-8");
}

export function readAdminYml(): AdminYmlConfig | null {
  try {
    const text = readAdminYmlText();
    if (text === null) return null;
    const parsed = parseYaml(text);
    const cfg = parsed?.admin ?? parsed;
    if (!cfg?.email || !cfg?.password) return null;
    return { email: String(cfg.email).trim(), password: String(cfg.password) };
  } catch {
    return null;
  }
}

export async function bootstrapAdmin(client: BootstrapClient = db) {
  const { ymlPath, role } = bootstrapTarget();
  const yml = readAdminYml();
  const email = yml?.email ?? process.env.ADMIN_EMAIL ?? "admin@openpairing2.local";

  const existing = await client.user.findUnique({ where: { email } });
  if (existing) {
    // admin.yml is the source of truth: if its password differs from the
    // stored hash (e.g. the user edited the file), sync it back into the DB.
    let needsPasswordSync = false;
    if (yml) {
      if (!existing.passwordHash) {
        needsPasswordSync = true;
      } else {
        try {
          needsPasswordSync = !(await bcrypt.compare(yml.password, existing.passwordHash));
        } catch {
          needsPasswordSync = true;
        }
      }
    }
    // The bootstrap row carries SUPER_ADMIN. Any row with isSystemAdmin=true
    // but role != SUPER_ADMIN gets healed; that catches legacy ADMIN rows
    // from before the role split, and also a manual demotion attempt.
    const needsFlagsHeal =
      !existing.isSystemAdmin || existing.role !== role;
    if (needsPasswordSync || needsFlagsHeal) {
      const data: { isSystemAdmin: true; role: "SUPER_ADMIN" | "ADMIN"; passwordHash?: string } = {
        isSystemAdmin: true,
        role,
      };
      if (needsPasswordSync && yml) {
        data.passwordHash = await bcrypt.hash(yml.password, 12);
      }
      await client.user.update({ where: { email }, data });
      if (needsPasswordSync) {
        console.log(`[Bootstrap] Synced admin password from admin.yml for ${email}`);
      }
    }
    return;
  }

  const password = yml?.password ?? crypto.randomBytes(12).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 12);

  await client.user.create({
    data: {
      email,
      name: "Admin",
      passwordHash,
      // The bootstrap row is the only one that may be created with the
      // SUPER_ADMIN role; every other path requires authenticating as a
      // SUPER_ADMIN first.
      role,
      isSystemAdmin: true,
      // The password came from admin.yml (or auto-generated and written
      // there). Force a self-chosen credential before the admin can
      // navigate beyond /account/change-password.
      mustChangePassword: true,
    },
  });

  if (yml) {
    console.log(`[Bootstrap] Admin account created from admin.yml: ${email}`);
    return;
  }

  const out = `# Auto-generated admin credentials (delete after first login)\nemail: ${email}\npassword: ${password}\n`;

  try {
    fs.writeFileSync(ymlPath, out, "utf-8");
    console.log("[Bootstrap] Admin account created. Credentials written to admin.yml");
  } catch {
    // Never echo the cleartext password to stdout — container/CI logs are
    // routinely searchable and would surrender the system-admin credential.
    // The admin account exists; the operator must set a known password
    // out-of-band (e.g., via ADMIN_PASSWORD env on next boot, or by writing
    // admin.yml with the desired password and restarting).
    console.error(
      "[Bootstrap] Admin account created but admin.yml could not be written. " +
        "Set ADMIN_PASSWORD in the environment (or write admin.yml manually) " +
        "and restart so the password can be re-synced.",
    );
    console.error(`[Bootstrap] Account email: ${email}`);
  }
}
