# README Media Check

Check GitHub README images before merge. Catch path casing that works on a local machine but fails on GitHub, unstaged screenshots, placeholder alt text, and dark-mode sources hidden by an earlier unconditional source.

## Run it in GitHub Actions

Add the action after checkout. It checks the root `README.md` by default and writes each finding with a file and line number in the job log.

~~~yaml
name: README media
on:
  pull_request:
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: vxxqv/readme-media-check@v0.4.0
        with:
          paths: |
            README.md
            docs/setup.md
~~~

By default the action checks only the root README. Set `all: 'true'` instead of `paths` to check every tracked Markdown document. See [repository-wide checks](docs/discovery.md). If you supply paths, list one Git worktree-relative Markdown file per line. The action reads files from the default checkout location and uses GitHub Actions' Node 24 runtime. It exits `1` for findings and `2` when it cannot complete the check. [Action release](https://github.com/vxxqv/readme-media-check/releases/tag/v0.4.0)

## Run it

Requires Node.js 24 or newer and Git. Clone the tool, then run the CLI from the worktree you want to check. The package has no dependencies.

~~~sh
git clone https://github.com/vxxqv/readme-media-check.git
cd path/to/your-repo
node /path/to/readme-media-check/bin/readme-media-check.mjs
~~~

If you use npm, run `npm link` once from the tool checkout to put `readme-media-check` on your path.

~~~sh
readme-media-check
readme-media-check README.md docs/setup.md
readme-media-check --all
~~~

With no paths, the CLI checks the Git repository’s root `README.md`. Use explicit paths for selected guides or `--all` for tracked `.md`, `.markdown` and `.mdx` files. Combining the two is a usage error.

## Example

This picture uses one description across both themes. The dark source comes before the light fallback. Git needs to track all three files with the case shown here.

~~~html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="docs/board-dark.png, docs/board-dark@2x.png 2x">
  <img src="docs/board-light.png"
       alt="Task board with open issues grouped by priority">
</picture>
~~~

If the fallback is written as `docs/Board-light.png`, the output points to the line and names the path recorded in Git.

~~~text
README.md:5 [wrong-case] "docs/Board-light.png" has different casing in Git. Use "docs/board-light.png".
Checked 1 image embed and 3 local references across 1 file. Skipped 0 external or embedded references. Found 1 issue.
~~~

## JSON output

Use `--format=json` to capture one JSON report on standard output for CI or other tools.

~~~sh
readme-media-check --format=json README.md > media-report.json
~~~

The same example produces this report.

~~~json
{
  "schemaVersion": 1,
  "files": [
    {
      "path": "README.md",
      "images": 1,
      "checked": 3,
      "skipped": 0,
      "findings": [
        {
          "line": 5,
          "code": "wrong-case",
          "message": "\"docs/Board-light.png\" has different casing in Git. Use \"docs/board-light.png\"."
        }
      ]
    }
  ],
  "totals": { "files": 1, "images": 1, "checked": 3, "skipped": 0, "findings": 1 },
  "error": null
}
~~~

Paths are relative to the repository root. Findings use one-based line numbers. The counters distinguish image embeds, checked local references, and skipped external or embedded references.

The exit codes stay the same in JSON mode. Findings appear in the files with exit code `1`. If the check cannot run, exit code `2` sets `error` to an object containing `message` and `code`. The code is `usage` for invalid arguments or `operation` for errors such as unreadable files. Files checked before an error remain in the report. Help output stays in text.

## What it checks

- Inline and reference-style Markdown images, HTML `<img>`, and `srcset` candidates on picture sources and images.
- Repository-root paths starting with `/`, and relative paths resolved from each document. Local files must exist in the worktree and appear in the Git index with matching case. Newly staged images count.
- Empty or generic alt text such as `image` or `screenshot` and alt text that simply repeats the filename. For a decorative HTML image, use `alt="" role="presentation"`.
- A single `<img src="…">` fallback per picture, source tags before the fallback, and theme sources before unconditional sources.

The scanner skips top-level fenced code, inline code, HTML comments, and raw HTML code blocks. It supports common README image syntax, with reference definitions on one line. External HTTP URLs and embedded data URLs are counted and skipped without making requests. The check examines paths and markup, so you can still use GitHub's preview to check how a picture looks.

Exit codes are `0` for a clean check, `1` for findings, and `2` when the tool could not run.

## Contributing

See [Contributing](CONTRIBUTING.md) for the test command and what to include in a bug report.

MIT licensed. [License](LICENSE)
