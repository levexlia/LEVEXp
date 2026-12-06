// Prints Hebrew catalog sections that are still draft.
// Exit 1 only when LEVEX_RELEASE=1 and at least one section is not reviewed.
// Run: npm run check:he-release
import { heReleaseExitCode, unreviewedSections } from "../src/i18n/heStatus";

for (const section of unreviewedSections()) console.log(section);
process.exit(heReleaseExitCode());
