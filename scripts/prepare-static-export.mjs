/**
 * Removes the routes a static export cannot serve.
 *
 * A static export has no server, so the admin editor and the API handlers
 * behind it cannot be rendered — Next.js fails the build on them. There is no
 * supported way to skip a route directory, so this deletes the two before the
 * build and expects the working tree to be a disposable checkout.
 *
 * `src/app/md/route.ts` goes too: it exports a route handler at `/md`, which
 * collides with the `/md/[...slug]` mirror that writes files into `out/md/`.
 * The bare `/md` index only ever served the content-negotiation rewrite, which
 * a static export does not have either.
 *
 * Refuses to run outside CI unless `--force` is passed, because the deletion
 * is not reversible without git.
 */
import { rmSync } from "node:fs";

const SERVER_ONLY_ROUTES = [
  "src/app/admin",
  "src/app/api",
  "src/app/md/route.ts",
];

if (!process.env.CI && !process.argv.includes("--force")) {
  console.error(
    "prepare-static-export: refusing to delete app routes outside CI.\n" +
      "Run it in a disposable checkout, or pass --force if this tree is one.",
  );
  process.exit(1);
}

for (const route of SERVER_ONLY_ROUTES) {
  rmSync(route, { recursive: true, force: true });
}

console.log(`prepare-static-export: removed ${SERVER_ONLY_ROUTES.join(", ")}`);
