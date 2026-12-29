// Runs openBrowser with nothing else on the event loop (as a second start does) and prints its answer.
import { openBrowser } from "../../launcher/browser";

const ok = await openBrowser(process.argv[2], "linux", Number(process.argv[3] ?? 5000));
process.stdout.write(`answer ${ok}\n`);
