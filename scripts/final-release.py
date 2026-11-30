"""Build an encrypted handover and restore it only to a dedicated Compose project."""
import argparse
import gzip
import hashlib
import io
import os
from pathlib import Path
import re
import secrets
import subprocess
import zipfile
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

AAD = b"RentFlow final handover v1"
BASE = "compose.demo-v10.yml"
PRIVATE = ("20261130230000_replace_demo_vietqr", "20261130233000_default_demo_vietqr")

def run(args, *, cwd, data=None, capture=False):
    return subprocess.run(args, cwd=cwd, input=data, stdout=subprocess.PIPE if capture else None,
                          check=True).stdout

def compose(repo, args, *, project=None, overlay=None, data=None, capture=False):
    prefix = ["docker", "compose"]
    if project:
        prefix += ["-p", project]
    prefix += ["-f", BASE]
    if overlay:
        prefix += ["-f", str(overlay)]
    return run(prefix + args, cwd=repo, data=data, capture=capture)

def sql(repo, query, **options):
    return compose(repo, ["exec", "-T", "mysql", "sh", "-c",
        'MYSQL_PWD=$MYSQL_PASSWORD mysql --batch --skip-column-names -u rentflow rentflow_v10_demo'],
        data=query.encode("utf-8"), capture=True, **options)

def add_bytes(archive, name, data):
    archive.writestr(name, data)

def package(repo, output, key):
    if output.exists() or key.exists():
        raise SystemExit("Output or key already exists.")
    payees = sql(repo, "SELECT bankAccountNo FROM Property WHERE bankAccountNo IS NOT NULL;").splitlines()
    names = run(["git","ls-files","-z","--cached","--others","--exclude-standard"],cwd=repo,capture=True)
    paths = sorted(set(name for name in names.decode("utf-8").split("\0") if name))
    files = []
    for name in paths:
        path = repo / name
        if not path.is_file():
            continue
        if any(part in (".git","node_modules","uploads","dist",".next") for part in Path(name).parts):
            raise SystemExit("Unexpected generated path in source: " + name)
        if (path.name.startswith(".env") and not path.name.endswith(".example")) or path.suffix.lower() in {".pem",".pfx",".key",".mp4",".mov",".zip"}:
            raise SystemExit("Unexpected private or media path in source: " + name)
        content = path.read_bytes()
        if any(len(account) >= 6 and re.search(rb"(?<![0-9])" + re.escape(account) + rb"(?![0-9])", content) for account in payees):
            raise SystemExit("Account number found in source file: " + name)
        if re.search(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:ghp_|github_pat_|sk_live_)[A-Za-z0-9_]{16,}", content):
            raise SystemExit("Credential signature found in source file: " + name)
        files.append((name,path))

    dump = compose(repo, ["exec","-T","mysql","sh","-c",
        'MYSQL_PWD=$MYSQL_PASSWORD mysqldump --single-transaction --no-tablespaces --hex-blob --set-gtid-purged=OFF -u rentflow rentflow_v10_demo'], capture=True)
    assert b"-- Dump completed" in dump
    uploads = compose(repo, ["exec","-T","api","tar","-cf","-","-C","/app/uploads","."], capture=True)
    inner = io.BytesIO()
    with zipfile.ZipFile(inner,"w",zipfile.ZIP_DEFLATED) as archive:
        add_bytes(archive,"database.sql",dump)
        add_bytes(archive,"uploads.tar",uploads)
        for migration in PRIVATE:
            relative = f"prisma/migrations/{migration}/migration.sql"
            add_bytes(archive,relative,(repo/"backend"/relative).read_bytes())
    key.parent.mkdir(parents=True,exist_ok=True)
    secret = secrets.token_bytes(32)
    with key.open("xb") as stream:
        stream.write(secret.hex().encode("ascii") + b"\n")
    nonce = secrets.token_bytes(12)
    sealed = nonce + AESGCM(secret).encrypt(nonce,inner.getvalue(),AAD)
    with zipfile.ZipFile(output,"x",zipfile.ZIP_DEFLATED) as archive:
        for name,path in files:
            archive.write(path,"source/"+name)
        add_bytes(archive,"private-data.aesgcm",sealed)
    print(f"PASS validated {len(files)} source files and encrypted SQL, uploads and local migration history.")
    print("ZIP SHA-256",hashlib.sha256(output.read_bytes()).hexdigest())

def restore(repo, archive_path, key_path, project):
    if not re.fullmatch(r"rentflow-restore-[a-z0-9-]+",project):
        raise SystemExit("Use a fresh rentflow-restore-* project name.")
    if run(["docker","ps","-aq","--filter","label=com.docker.compose.project="+project],cwd=repo,capture=True).strip() or run(["docker","volume","ls","-q","--filter","label=com.docker.compose.project="+project],cwd=repo,capture=True).strip():
        raise SystemExit("The restore project already exists. Existing containers and volumes are protected.")
    overlay = repo/"restore-isolated.yml"
    overlay.write_text("""services:
  mysql:
    mem_limit: 768m
    command: ["--innodb-buffer-pool-size=128M", "--performance-schema=OFF"]
  api:
    mem_limit: 512m
  web:
    image: rentflow-v10-phung-demo-web:latest
    mem_limit: 512m
    ports: !reset []
""",encoding="utf-8")
    options = {"project":project,"overlay":overlay}
    with zipfile.ZipFile(archive_path) as pack:
        blob = pack.read("private-data.aesgcm")
    secret = bytes.fromhex(key_path.read_text(encoding="ascii").strip())
    plaintext = AESGCM(secret).decrypt(blob[:12],blob[12:],AAD)
    assert len(secret) == 32
    with zipfile.ZipFile(io.BytesIO(plaintext)) as backup:
        if backup.testzip():
            raise SystemExit("Private ZIP failed integrity checks.")
        # Save migration history beside the restored source for future deployments.
        for migration in PRIVATE:
            relative = Path(f"prisma/migrations/{migration}/migration.sql")
            output=repo/"backend"/relative
            if not output.exists():
                output.parent.mkdir(parents=True,exist_ok=True)
                output.write_bytes(backup.read(relative.as_posix()))
        compose(repo,["up","-d","--no-deps","--wait","--wait-timeout","150","mysql"],**options)
        compose(repo,["exec","-T","mysql","sh","-c","MYSQL_PWD=$MYSQL_PASSWORD mysql -u rentflow rentflow_v10_demo"],
                data=backup.read("database.sql"),**options)
        compose(repo,["run","--rm","--no-deps","-T","--entrypoint","tar","api","-xf","-","-C","/app/uploads"],
                data=backup.read("uploads.tar"),**options)
    compose(repo,["up","-d","--no-build","--no-deps","--wait","--wait-timeout","150","api","web"],**options)
    print("PASS authenticated backup restored in the independent Compose project",project)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("package","restore"))
    parser.add_argument("repo",type=Path)
    parser.add_argument("zip",type=Path)
    parser.add_argument("key",type=Path)
    parser.add_argument("--project")
    args=parser.parse_args()
    if args.mode=="package":
        package(args.repo.resolve(),args.zip.resolve(),args.key.resolve())
    else:
        restore(args.repo.resolve(),args.zip.resolve(),args.key.resolve(),args.project or "")
if __name__=="__main__":
    main()
