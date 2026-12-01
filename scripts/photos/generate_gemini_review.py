import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.error
import urllib.request
import zipfile


MODEL = "gemini-3.1-flash-image"
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
DISHES = (
    ("es", "tortilla-espanola", "Tortilla española", "A thick Spanish potato omelette, sliced to show tender potato and egg layers."),
    ("it", "ossobuco-alla-milanese", "Ossobuco alla milanese", "A braised cross-cut veal shank with visible marrow bone and gremolata, alongside saffron risotto."),
    ("fr", "tarte-tatin", "Tarte Tatin", "An upside-down apple tart with caramelized apple halves and a thin golden pastry base."),
    ("pt", "bacalhau-a-bras", "Bacalhau à Brás", "Shredded salt cod with shoestring potatoes and softly set egg, topped with black olives and parsley."),
    ("at", "wiener-schnitzel", "Wiener Schnitzel", "A thin veal cutlet with a puffed golden breadcrumb crust, a lemon wedge and Austrian potato salad."),
    ("gr", "spanakopita", "Spanakopita", "A cut portion of flaky baked filo pie with a visible spinach and feta filling."),
    ("pl", "pierogi-ruskie", "Pierogi ruskie", "Polish crescent dumplings filled with potato and farmer cheese, topped with browned onions."),
    ("hu", "gulyas", "Gulyás", "Hungarian paprika broth with cubed beef, potatoes and carrots, served in a deep bowl."),
    ("se", "gravlax", "Gravlax", "Thin slices of dill-cured salmon with mustard-dill sauce and rye bread."),
    ("be", "moules-frites", "Moules-frites", "Belgian steamed mussels in open black shells with a separate serving of golden fries."),
)
FORMATS = {"image/png": ("png", b"\x89PNG\r\n\x1a\n"), "image/jpeg": ("jpg", b"\xff\xd8\xff")}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, file, code, message, headers, new_url):
        return None


def request_image(opener, key, prompt):
    request = urllib.request.Request(
        URL,
        data=json.dumps({
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "candidateCount": 1,
                "maxOutputTokens": 2048,
                "responseModalities": ["IMAGE"],
                "imageConfig": {"aspectRatio": "1:1", "imageSize": "1K"},
            },
        }).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    with opener.open(request, timeout=75) as response:
        payload = json.load(response)
    images = [
        part["inlineData"]
        for candidate in payload.get("candidates", [])
        for part in candidate.get("content", {}).get("parts", [])
        if not part.get("thought") and "inlineData" in part
    ]
    if len(images) != 1 or images[0].get("mimeType") not in FORMATS:
        raise ValueError("Expected one PNG or JPEG image")
    extension, signature = FORMATS[images[0]["mimeType"]]
    data = base64.b64decode(images[0]["data"], validate=True)
    if not data.startswith(signature):
        raise ValueError("Image signature mismatch")
    return extension, data


def generate(archive_path, key, dishes):
    opener = urllib.request.build_opener(NoRedirect())
    results = []
    with zipfile.ZipFile(archive_path, "x") as archive:
        for country, slug, dish, details in dishes:
            prompt = (
                f"Create one realistic editorial food photograph of {dish}. {details} "
                "Show a clear, recognizable serving centered in a square crop. Use soft natural "
                "light, restrained styling and a plausible table setting. No text, logos or collage."
            )
            result = {"dish": dish, "country": country, "prompt": prompt, "file": None}
            results.append(result)
            try:
                extension, data = request_image(opener, key, prompt)
            except urllib.error.HTTPError as error:
                result["error"] = f"HTTP {error.code}"
                error.close()
                print(f"{slug}: {result['error']}", flush=True)
                break
            except (OSError, ValueError, KeyError, TypeError):
                result["error"] = "Invalid or incomplete response"
                print(f"{slug}: {result['error']}", flush=True)
                break
            filename = f"{country}-{slug}.{extension}"
            archive.writestr(filename, data)
            result["file"] = filename
            print(f"{slug}: saved", flush=True)
        manifest = {"source": "AI-generated", "status": "pending_review", "model": MODEL,
                    "planned_dishes": len(dishes), "attempts": results}
        archive.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    return len(results), sum(result["file"] is not None for result in results)


def encrypt(certificate, source, destination):
    subprocess.run([
        "openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform", "DER",
        "-in", str(source), "-out", str(destination), str(certificate),
    ], check=True, capture_output=True)


def main(dishes=DISHES):
    if not 1 <= len(dishes) <= 10:
        raise SystemExit("A review batch must contain between 1 and 10 dishes.")
    key = os.environ.pop("GEMINI_API_KEY", "").strip()
    certificate = os.environ.get("REVIEW_CERTIFICATE", "").strip()
    if not key or not certificate.startswith("-----BEGIN CERTIFICATE-----"):
        raise SystemExit("Configure GEMINI_API_KEY and supply a public PEM review certificate.")
    output = Path(os.environ["RUNNER_TEMP"]) / "gemini-dish-review.zip.cms"
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary_dir:
        work = Path(temporary_dir)
        cert_path = work / "review.pem"
        cert_path.write_text(certificate + "\n", encoding="ascii")
        probe = work / "probe"
        probe.write_bytes(b"review")
        try:
            encrypt(cert_path, probe, work / "probe.cms")
        except subprocess.CalledProcessError:
            raise SystemExit("The review certificate could not encrypt an archive.") from None
        archive = work / "review.zip"
        attempted, saved = generate(archive, key, dishes)
        encrypted = work / "review.cms"
        encrypt(cert_path, archive, encrypted)
        with encrypted.open("rb") as source, output.open("xb") as destination:
            destination.write(source.read())

    summary = f"Saved {saved}/{len(dishes)} AI-generated review images across {attempted} requests."
    print(summary)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
        stream.write(summary + " Download the encrypted artifact and open its manifest for details.\n")
    return int(saved != len(dishes))


if __name__ == "__main__":
    raise SystemExit(main())
