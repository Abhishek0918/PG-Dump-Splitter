"""Validate a stable release, then package the local Compose file by digest."""
import hashlib
import os
import re
import sys
import tomllib
from pathlib import Path


def metadata(root: Path, tag: str, repository: str) -> tuple[str, str]:
    version = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    if tag != f"v{version}" or not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version):
        raise ValueError("Expected a stable vX.Y.Z tag matching pyproject.toml")
    license_file = root / "LICENSE"
    apache = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"
    if not license_file.is_file() or hashlib.sha256(license_file.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != apache:
        raise ValueError("Add the approved LICENSE before publishing")
    if not re.fullmatch(r"[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+", repository):
        raise ValueError("Invalid repository name")
    return "ghcr.io/" + repository.lower(), version


def package(compose: str, image: str, digest: str) -> str:
    if not re.fullmatch(re.escape(image) + r"@sha256:[a-f0-9]{64}", digest):
        raise ValueError("Expected a SHA-256 digest from the release image")
    build = "    build:\n      context: .\n      dockerfile: deploy/Dockerfile\n"
    if compose.count(build) != 1:
        raise ValueError("Review changes to compose.yaml before publishing")
    return compose.replace(build, f"    image: {digest}\n")


if __name__ == "__main__":
    image, version = metadata(Path.cwd(), os.environ["GITHUB_REF_NAME"], os.environ["GITHUB_REPOSITORY"])
    if len(sys.argv) == 1:
        print(f"IMAGE={image}\nVERSION={version}")
    else:
        content = package(Path("compose.yaml").read_text(encoding="utf-8"), image, sys.argv[1])
        Path("compose.release.yaml").write_text(content, encoding="utf-8", newline="\n")
