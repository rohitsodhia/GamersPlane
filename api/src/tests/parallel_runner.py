"""Run local pytest shards in separate, disposable PostgreSQL databases."""

import argparse
import os
import re
import secrets
import signal
import subprocess
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg import sql


ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT.parent / ".env.test"
WORKER_PREFIX = "gp_pytest_"


def shard_files(node_ids, count):
    """Keep every case from a file together, balancing by collected test count."""
    sizes = Counter(node.split("::", 1)[0] for node in node_ids)
    shards = [[] for _ in range(count)]
    totals = [0] * count
    for name, size in sorted(sizes.items(), key=lambda item: (-item[1], item[0])):
        worker = min(range(count), key=totals.__getitem__)
        shards[worker].append(name)
        totals[worker] += size
    return shards, totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=2, choices=range(2, 9))
    args = parser.parse_args()
    start = time.monotonic()
    os.chdir(ROOT)
    load_dotenv(ENV_FILE, override=True)
    # This tool creates and drops databases. Never point it at an arbitrary host.
    if (os.getenv("DATABASE_HOST"), os.getenv("DATABASE_DATABASE")) != (
        "postgres",
        "gamersplane_test",
    ):
        raise SystemExit(
            "Parallel runner requires the local postgres gamersplane_test setup"
        )

    print("Collecting backend tests for isolated parallel workers...", flush=True)
    collected = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "--collect-only",
            "-q",
        ],
        text=True,
        capture_output=True,
        check=False,
    )
    if collected.returncode:
        print(collected.stdout, collected.stderr, sep="\n", flush=True)
        return collected.returncode
    nodes = [line for line in collected.stdout.splitlines() if ".py::" in line]
    if not nodes:
        raise SystemExit("No test cases collected; refusing to launch empty shards")
    shards, totals = shard_files(nodes, args.workers)
    if any(not shard for shard in shards):
        raise SystemExit("Not enough test files for the requested number of workers")
    test_root = (ROOT / "tests").resolve()
    for shard in shards:
        for index, name in enumerate(shard):
            path = (ROOT.parent / name).resolve()
            if not path.is_relative_to(test_root) or not path.is_file():
                raise SystemExit(f"Unexpected collected test file: {name}")
            shard[index] = str(path)

    token = secrets.token_hex(8)
    names = [f"{WORKER_PREFIX}{token}_{i}" for i in range(args.workers)]
    created = []
    processes = []
    files = []
    caches = []
    results = Counter()
    failed = False

    def interrupt(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupt)
    try:
        with psycopg.connect(
            host=os.environ["DATABASE_HOST"],
            port=int(os.environ.get("DATABASE_PORT", "5432")),
            dbname="gamersplane_test",
            user=os.environ["DATABASE_USER"],
            password=os.environ["DATABASE_PASSWORD"],
            autocommit=True,
        ) as admin:
            try:
                for name in names:
                    admin.execute(
                        sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name))
                    )
                    created.append(name)
                for index, (name, shard) in enumerate(zip(names, shards, strict=True)):
                    output = tempfile.TemporaryFile(mode="w+t", encoding="utf-8")
                    files.append(output)
                    cache = tempfile.TemporaryDirectory(prefix="gp-pytest-cache-")
                    caches.append(cache)
                    env = os.environ.copy()
                    env["GP_PYTEST_DATABASE"] = name
                    command = [
                        sys.executable,
                        "-m",
                        "pytest",
                        "-q",
                        "-o",
                        f"cache_dir={cache.name}",
                        "-W",
                        "error::sqlalchemy.exc.SAWarning",
                        "-W",
                        "error::jwt.warnings.InsecureKeyLengthWarning",
                        "-W",
                        "error::pytest.PytestConfigWarning",
                        *shard,
                    ]
                    processes.append(
                        subprocess.Popen(
                            command, env=env, stdout=output, stderr=subprocess.STDOUT
                        )
                    )
                    print(f"Worker {index + 1}: {totals[index]} tests", flush=True)
                for index, process in enumerate(processes):
                    while True:
                        try:
                            code = process.wait(timeout=20)
                            break
                        except subprocess.TimeoutExpired:
                            print(f"Worker {index + 1} is still running...", flush=True)
                    files[index].seek(0)
                    output = files[index].read()
                    print(f"\nWorker {index + 1} output:\n{output}", flush=True)
                    summaries = re.findall(
                        r"^([^\n]*\b(?:passed|failed|error|skipped|warning)"
                        r"[^\n]*\bin [\d.]+s[^\n]*)$",
                        output,
                        re.M,
                    )
                    summary = summaries[-1] if summaries else ""
                    for label in (
                        "passed",
                        "failed",
                        "skipped",
                        "errors",
                        "warnings",
                        "xfailed",
                        "xpassed",
                    ):
                        pattern = (
                            label.rstrip("s") + "s?"
                            if label in ("errors", "warnings")
                            else label
                        )
                        match = re.search(rf"(\d+) {pattern}\b", summary)
                        results[label] += int(match.group(1)) if match else 0
                    if code or not summary:
                        failed = True
                if sum(
                    results[label]
                    for label in (
                        "passed",
                        "failed",
                        "skipped",
                        "errors",
                        "xfailed",
                        "xpassed",
                    )
                ) != len(nodes):
                    print("Incomplete worker results", flush=True)
                    failed = True
            finally:
                for process in processes:
                    if process.poll() is None:
                        process.terminate()
                for process in processes:
                    process.wait()
                for output in files:
                    output.close()
                for cache in caches:
                    cache.cleanup()
                for name in created:
                    try:
                        admin.execute(
                            sql.SQL("DROP DATABASE {}").format(sql.Identifier(name))
                        )
                    except psycopg.Error as error:
                        print(
                            f"Could not remove disposable database {name}: {error}",
                            flush=True,
                        )
                        failed = True
    except KeyboardInterrupt:
        print("Parallel run interrupted", flush=True)
        return 130

    elapsed = time.monotonic() - start
    print(
        f"=== {results['passed']} passed, {results['failed']} failed, "
        f"{results['skipped']} skipped, {results['errors']} errors, "
        f"{results['warnings']} warnings, {results['xfailed']} xfailed, "
        f"{results['xpassed']} xpassed in {elapsed:.2f}s ===",
        flush=True,
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
