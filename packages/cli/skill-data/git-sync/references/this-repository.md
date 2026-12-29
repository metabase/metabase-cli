# When the sync URL is this repository

When `remote-sync-url` is this working repository itself (a `file://` URL to it, with no remote in between), an export moves the checked-out branch but leaves the index and the working tree where they were: `git status` then shows the export reversed, and a commit made now would undo it. There is no remote to pull from, so instead of the export workflow's `git pull --ff-only`:

1. Before the export, have nothing staged in the repository (`git diff --cached --quiet`): commit or unstage your own changes first.
2. Right after the export, run `git read-tree -m -u "$(git write-tree)" HEAD`. It brings the index and the files up to what the export wrote, and keeps your other uncommitted changes.
3. If it refuses (`Entry '<file>' not uptodate. Cannot merge.`), the export changed a file that also holds an uncommitted change. It changed nothing: stop and ask the user.
4. Check that `git status` shows only your own changes, then read what the export added with `git log --stat`: it can hold format changes and renamed files that `dirty` didn't list.
