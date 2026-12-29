"""Put back an earlier valid copy of one dataset from git history.

python scripts/restore.py donki            list the stored versions
python scripts/restore.py donki <commit>   restore data/donki.json from that commit
"""
import json, subprocess, sys

git = lambda *a: subprocess.check_output(["git", *a], text=True)


def main(name, commit=None):
    path = f"data/{name}.json"
    if not commit:
        print(git("log", "-20", "--format=%h %cd", "--date=iso", "--", path))
        return
    text = git("show", f"{commit}:{path}")
    json.loads(text)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"Restored {path} from {commit}. Commit it to publish; the next good refresh will replace it.")


if __name__ == "__main__":
    main(*sys.argv[1:3]) if len(sys.argv) > 1 else print(__doc__)
