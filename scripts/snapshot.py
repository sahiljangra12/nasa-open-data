"""Data pipeline entry point: python scripts/snapshot.py

Collects each public dataset, validates it and writes compact JSON to data/.
Sources fail independently; a failed or invalid download never replaces a good file.
See METHODOLOGY.md and VALIDATION.md.
"""
import sys

from atlas.run import main

if __name__ == "__main__":
    sys.exit(main())
