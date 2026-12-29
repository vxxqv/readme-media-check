# Check the documentation tree

Use `readme-media-check --all` when new guides should enter CI automatically.
It checks regular files with a case-insensitive `.md`, `.markdown` or `.mdx`
extension anywhere in the Git index, including staged additions. Output uses
sorted repository-relative paths even when the CLI starts in a subdirectory.

```yaml
- uses: vxxqv/readme-media-check@v0.4.0
  with:
    all: 'true'
```

## Which content is checked?

The index selects names. The scanner reads current worktree contents, so
unstaged edits to tracked files are included. Untracked documents, Git links
and submodules stay out. A conflicted document, an unavailable tracked file
(such as a sparse checkout) or an empty selection stops the run with code 2.
For a partial checkout, list the files you actually checked out instead.
MDX uses the same static scanner. Dynamic JSX expressions are outside its scope.

## Reproduce a failed check

Run `readme-media-check --all --format=json > report.json` and inspect the
`files[].findings` arrays for file and line numbers. A guide in
`docs/setup.md` referencing `assets/board.png` looks for
`docs/assets/board.png`. If the image is at the root under `assets/`,
use `../assets/board.png` from the guide. Use `git ls-files -- assets` to
check the spelling, then rerun on just `docs/setup.md` before the full check.
