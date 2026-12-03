"""Offline installation check. Prints versions/digests only, never documents.

Run with the same interpreter/environment used by the API and worker.
The parser still independently checks its locked assets on every invocation.
"""
import hashlib
import importlib
import importlib.metadata
import importlib.util
import json
import os
from pathlib import Path
import sys


def main():
    directory = Path(__file__).resolve().parent
    if sys.version_info < (3, 12):
        raise RuntimeError("Parser installation requires Python 3.12 or newer")
    def versions(filename):
        result = {}
        for line in (directory / filename).read_text(encoding="utf-8").splitlines():
            if line.strip() and not line.lstrip().startswith("#"):
                name, version = line.strip().split("==")
                result[name] = version
        return result
    expected = versions("requirements.lock")
    if any(expected.get(name) != version for name, version in versions("requirements.txt").items()):
        raise RuntimeError("Parser complete lock does not match direct requirements")
    actual = {name: importlib.metadata.version(name) for name in expected}
    if actual != expected:
        raise RuntimeError("Parser dependency versions do not match requirements")
    lock = json.loads((directory / "runtime-lock.json").read_text(encoding="utf-8"))
    if any(actual.get(name) != version for name, version in lock["packages"].items()):
        raise RuntimeError("Parser runtime lock does not match requirements")
    tokenizer = Path(os.environ["KNOWLEDGE_TOKENIZER_DIR"]) / "tokenizer.json"
    if hashlib.sha256(tokenizer.read_bytes()).hexdigest() != lock["vocabularyDigest"]:
        raise RuntimeError("Parser tokenizer checksum failed")
    spec = importlib.util.find_spec("rapidocr_onnxruntime")
    ocr = Path(spec.origin).parent / "models"
    for name, digest in lock["ocrWeights"].items():
        if hashlib.sha256((ocr / name).read_bytes()).hexdigest() != digest:
            raise RuntimeError("Parser OCR checksum failed")
    # Import native libraries too: correct package metadata alone is insufficient.
    for name in ("cv2", "numpy", "onnxruntime", "pypdfium2", "PIL.Image", "tokenizers", "rapidocr_onnxruntime"):
        importlib.import_module(name)
    print(json.dumps({"status": "verified", "python": sys.version.split()[0],
                      "packages": actual, "tokenizer": lock["vocabularyDigest"],
                      "ocrWeights": lock["ocrWeights"]}, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Do not print environment values or raw native-library diagnostics.
        print("Parser installation verification failed: " + type(error).__name__, file=sys.stderr)
        sys.exit(1)
