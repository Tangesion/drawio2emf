#!/usr/bin/env python3
"""
Watch a spool folder for *.toemf.job.json and convert input PDF to requested EMF.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path


def resolve_inkscape(explicit_path: str | None) -> str:
    candidates = []

    if explicit_path:
        candidates.append(explicit_path)

    candidates.extend([
        r"D:\inkscape\bin\inkscape.exe",
        r"C:\Program Files\Inkscape\bin\inkscape.exe",
        r"C:\Program Files\Inkscape\inkscape.exe",
    ])

    for c in candidates:
        if Path(c).exists():
            return c

    from_path = shutil.which("inkscape")
    if from_path:
        return from_path

    raise FileNotFoundError("Cannot find Inkscape executable. Use --inkscape to set it.")


def convert_pdf_to_emf(inkscape: str, input_pdf: Path, output_emf: Path) -> tuple[bool, str]:
    output_emf.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        inkscape,
        str(input_pdf),
        "--export-type=emf",
        f"--export-filename={output_emf}",
    ]

    proc = subprocess.run(cmd, capture_output=True)

    if proc.returncode == 0 and output_emf.exists():
        return True, str(output_emf)

    raw_err = proc.stderr or proc.stdout or b"unknown error"
    err = raw_err.decode("utf-8", errors="ignore").strip()
    return False, err


def wait_until_stable(path: Path, checks: int = 3, interval: float = 0.3) -> bool:
    prev = None

    for _ in range(checks):
        if not path.exists():
            return False

        st = path.stat()
        cur = (st.st_size, st.st_mtime_ns)

        if prev is not None and cur == prev:
            time.sleep(interval)
        else:
            prev = cur
            time.sleep(interval)

    return path.exists()


def process_job(inkscape: str, job_file: Path, delete_pdf: bool) -> None:
    try:
        payload = json.loads(job_file.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"[ERR] Invalid job file {job_file.name}: {e}")
        return

    input_pdf = Path(payload.get("input_pdf", ""))
    output_emf = Path(payload.get("output_emf", ""))

    if not input_pdf or not output_emf:
        print(f"[ERR] Job missing fields: {job_file.name}")
        return

    if not wait_until_stable(input_pdf):
        print(f"[ERR] Input PDF not ready: {input_pdf}")
        return

    print(f"[INFO] Converting: {input_pdf.name} -> {output_emf}")
    ok, msg = convert_pdf_to_emf(inkscape, input_pdf, output_emf)

    if ok:
        print(f"[OK] {msg}")

        try:
            job_file.unlink(missing_ok=True)
        except Exception:
            pass

        if delete_pdf:
            try:
                input_pdf.unlink(missing_ok=True)
            except Exception:
                pass
    else:
        print(f"[ERR] {input_pdf.name}: {msg}")


def write_heartbeat(path: Path) -> None:
    payload = {
        "pid": os.getpid(),
        "time": time.time(),
        "iso_time": time.strftime("%Y-%m-%dT%H:%M:%S"),
    }

    path.write_text(json.dumps(payload), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--watch-dir", required=True, help="Spool folder used by plugin")
    parser.add_argument("--inkscape", default=None, help="Path to inkscape executable")
    parser.add_argument("--interval", type=float, default=1.0, help="Polling interval seconds")
    parser.add_argument("--delete-pdf", action="store_true", help="Delete source PDF after success")
    parser.add_argument("--once", action="store_true", help="Process current jobs once and exit")
    args = parser.parse_args()

    watch_dir = Path(args.watch_dir)
    watch_dir.mkdir(parents=True, exist_ok=True)

    try:
        inkscape = resolve_inkscape(args.inkscape)
    except Exception as e:
        print(f"[ERR] {e}")
        return 3

    print(f"[INFO] Watching: {watch_dir}")
    print(f"[INFO] Inkscape: {inkscape}")
    print("[INFO] Waiting for *.toemf.job.json ...")
    heartbeat_file = watch_dir / ".emf_watcher.heartbeat.json"

    stable_state: dict[Path, tuple[int, int, int]] = {}

    if args.once:
        for job_file in sorted(watch_dir.glob("*.toemf.job.json")):
            process_job(inkscape, job_file, args.delete_pdf)
        return 0

    write_heartbeat(heartbeat_file)

    while True:
        try:
            jobs = sorted(watch_dir.glob("*.toemf.job.json"))

            for job_file in jobs:
                try:
                    st = job_file.stat()
                except FileNotFoundError:
                    continue

                sig = (st.st_size, st.st_mtime_ns)
                old = stable_state.get(job_file)

                if old is None or old[0] != sig[0] or old[1] != sig[1]:
                    stable_state[job_file] = (sig[0], sig[1], 1)
                    continue

                stable_count = old[2] + 1
                stable_state[job_file] = (sig[0], sig[1], stable_count)

                if stable_count < 2:
                    continue

                process_job(inkscape, job_file, args.delete_pdf)

            existing = set(jobs)
            for p in list(stable_state.keys()):
                if p not in existing:
                    stable_state.pop(p, None)

            write_heartbeat(heartbeat_file)
            time.sleep(args.interval)
        except KeyboardInterrupt:
            print("\n[INFO] Stopped.")
            return 0


if __name__ == "__main__":
    sys.exit(main())
