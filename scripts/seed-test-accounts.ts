/**
 * The test accounts of the local test version, run by `npm run dev:local`
 * after the migrations (docs/plans/one-account.md). Creates only what is
 * missing: accounts, tournaments and groups made by hand stay as they are.
 *
 * Never on another database: refused unless in development mode, with the
 * database on this machine.
 */
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { ACCOUNT_ROLE } from "@/lib/roles";

const PASSWORD = "Testtest123!";
const ACCOUNTS = [
  { key: "admin", name: "Test Admin", role: "ADMIN" },
  { key: "leitung", name: "Lena Leitung", role: ACCOUNT_ROLE },
  { key: "schiedsrichter", name: "Simon Schiri", role: ACCOUNT_ROLE },
  { key: "anna", name: "Anna Amsel", role: ACCOUNT_ROLE },
  { key: "ben", name: "Ben Bussard", role: ACCOUNT_ROLE },
  { key: "clara", name: "Clara Drossel", role: ACCOUNT_ROLE },
  { key: "david", name: "David Elster", role: ACCOUNT_ROLE },
] as const;
type Key = (typeof ACCOUNTS)[number]["key"];

function refuseOtherDatabases(): void {
  const host = new URL(process.env.DATABASE_URL ?? "postgresql://none").hostname;
  if (process.env.NODE_ENV !== "development" || !["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    throw new Error("Test accounts are created on a local database in development only.");
  }
}

async function main() {
  refuseOtherDatabases();
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = {} as Record<Key, { id: string; name: string; email: string }>;
  for (const { key, name, role } of ACCOUNTS) {
    const email = `${key}@test.local`;
    user[key] = await db.user.upsert({
      where: { email },
      create: { email, name, role, passwordHash },
      update: {},
      select: { id: true, name: true, email: true },
    });
  }

  const tournament = async (id: string, name: string, owner: Key, players: Key[]) => {
    if (await db.tournament.findUnique({ where: { id }, select: { id: true } })) return;
    await db.tournament.create({
      data: {
        id,
        name,
        publicSlug: id,
        type: "SWISS",
        rounds: 5,
        visibility: "PUBLISHED",
        createdById: user[owner].id,
        players: {
          create: players.map((key, i) => ({
            name: user[key].name,
            email: user[key].email,
            userId: user[key].id,
            startingRank: i + 1,
          })),
        },
      },
    });
  };
  // Lena runs one tournament (Simon is her arbiter) and plays in Anna's.
  await tournament("test-turnier-leitung", "Testturnier von Lena", "leitung", ["anna", "ben", "clara", "david"]);
  await tournament("test-turnier-anna", "Testturnier von Anna", "anna", ["leitung", "ben"]);
  await db.tournamentCollaborator.upsert({
    where: { tournamentId_userId: { tournamentId: "test-turnier-leitung", userId: user.schiedsrichter.id } },
    create: { tournamentId: "test-turnier-leitung", userId: user.schiedsrichter.id, permission: "OPERATIONS" },
    update: {},
  });
  console.log(`Test accounts: ${ACCOUNTS.map((a) => `${a.key}@test.local`).join(", ")}   Password: ${PASSWORD}`);
}

main()
  .then(() => db.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await db.$disconnect();
    process.exit(1);
  });
