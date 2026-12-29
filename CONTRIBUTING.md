# Contributing

Run `node --test` from the checkout with Node.js 24 and Git. The suite creates temporary Git repositories and tests the same command that users run.

When reporting a parsing problem, include the smallest Markdown example that reproduces it, the expected result, and the actual output. If the issue concerns path casing, list the paths as Git records them with `git ls-files`. A synthetic example is enough to show a problem originally found in a private repository.

Add regressions in `test/check.test.mjs`. New scanner cases should preserve source line numbers. For discovery changes, cover nested invocation and both CLI and action inputs in `test/all.test.mjs`. Run `node bin/readme-media-check.mjs --all` after staging new guides to check the full documentation tree.
