"""Local angiogram viewer for a research demonstration."""

import argparse
import base64
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import numpy as np
from PIL import Image
from plotly.offline import get_plotlyjs
from pydicom import dcmread
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.errors import InvalidDicomError
from pydicom.pixels import pixel_array
from pydicom.uid import ExplicitVRLittleEndian, XRayAngiographicImageStorage


ROOT = Path(__file__).resolve().parent
MAX_BYTES = 32 * 1024 * 1024
MAX_FRAMES = 300
MAX_SIDE = 2048
SAMPLE_TRACE = [
    [86, 102], [130, 115], [175, 141], [222, 175], [273, 207],
    [322, 226], [372, 233], [420, 240], [468, 259], [519, 292],
    [564, 331], [607, 366], [650, 383],
]
# Manually marked display coordinates for the Wikimedia Commons teaching image.
PUBLIC_LAD_TRACE = [
    [135, 86], [156, 88], [177, 91], [195, 95], [211, 103], [236, 107],
    [257, 106], [282, 111], [309, 120], [325, 129], [343, 149], [359, 166],
    [372, 180], [387, 196], [397, 218], [405, 244], [414, 271], [425, 299],
    [435, 323], [445, 345], [456, 370], [475, 391],
]


def smooth_path(points):
    """Sample a Catmull–Rom curve through the supplied control points."""
    points = np.asarray(points, dtype=np.float64)
    padded = np.vstack((points[0], points, points[-1]))
    t = np.linspace(0, 1, 22, endpoint=False)[:, None]
    pieces = []
    for i in range(len(points) - 1):
        a, b, c, d = padded[i:i + 4]
        pieces.append(0.5 * ((2 * b) + (-a + c) * t
                            + (2 * a - 5 * b + 4 * c - d) * t**2
                            + (-a + 3 * b - 3 * c + d) * t**3))
    return np.vstack((*pieces, points[-1]))


@lru_cache(maxsize=2)
def demo_dicom(frame_count):
    rows, columns = 480, 736
    yy, xx = np.mgrid[:rows, :columns]
    rng = np.random.default_rng(361)
    texture = rng.normal(0, 2.2, (rows, columns))
    mottling = Image.fromarray(rng.integers(0, 255, (14, 20), dtype=np.uint8))
    texture += (np.asarray(mottling.resize((columns, rows), Image.Resampling.BICUBIC))
                .astype(float) - 125) * 0.12
    background = (168 + 22 * np.exp(-((xx - 270)**2 + (yy - 210)**2) / 66_000)
                  - 22 * np.exp(-((xx - 565)**2 + (yy - 300)**2) / 42_000)
                  - 15 * np.cos((yy + 0.0006 * (xx - 325)**2) / 21)**14
                  - 18 * ((xx - 358)**2 + (yy - 240)**2) / 145_000 + texture)
    segments = [
        (SAMPLE_TRACE, 7.8, 2.45, 109, True),
        ([[224, 177], [233, 220], [224, 267], [191, 318], [153, 353]], 4.0, 2.15, 84, False),
        ([[278, 211], [294, 173], [314, 140], [355, 113], [401, 97]], 3.6, 2.25, 76, False),
        ([[466, 258], [495, 238], [532, 228], [577, 229], [625, 247]], 3.2, 2.0, 76, False),
        ([[566, 333], [575, 372], [570, 409], [557, 441]], 2.5, 1.4, 63, False),
        ([[228, 255], [263, 282], [287, 310], [296, 344]], 1.9, 1.0, 58, False),
        ([[340, 122], [366, 145], [397, 159], [417, 183]], 1.6, 0.9, 60, False),
        ([[169, 138], [182, 108], [206, 82], [236, 66]], 2.1, 1.1, 64, False),
    ]
    paths = []
    for points, width, taper, contrast, main in segments:
        path = smooth_path(points)
        fraction = np.linspace(0, 1, len(path))
        radius = width - fraction * taper
        if main:
            radius -= 4.6 * np.exp(-0.5 * ((fraction - 0.49) / 0.047)**2)
        paths.append((path, radius, contrast))

    frames = []
    for frame in range(frame_count):
        phase = 2 * np.pi * frame / frame_count
        shift_x, shift_y = 6 * np.sin(phase), 5 * (1 - np.cos(phase))
        attenuation = np.zeros((rows, columns))
        for path, radius, contrast in paths:
            for (x, y), r in zip(path, radius):
                x, y = x + shift_x, y + shift_y
                left, right = int(x) - 13, int(x) + 14
                top, bottom = int(y) - 13, int(y) + 14
                distance = np.hypot(yy[top:bottom, left:right] - y, xx[top:bottom, left:right] - x)
                shadow = np.clip((r + 1.8 - distance) / 3.1, 0, 1) * contrast
                patch = attenuation[top:bottom, left:right]
                np.maximum(patch, shadow, out=patch)
        frames.append(np.clip(background - attenuation, 0, 255).astype(np.uint8))

    meta = FileMetaDataset()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    meta.MediaStorageSOPClassUID = XRayAngiographicImageStorage
    meta.MediaStorageSOPInstanceUID = f"2.25.157514818240475317868034004170692{frame_count}"
    dataset = FileDataset(None, {}, file_meta=meta, preamble=b"\0" * 128)
    dataset.SOPClassUID = meta.MediaStorageSOPClassUID
    dataset.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    dataset.Modality = "XA"
    dataset.ImageType = ["DERIVED", "SECONDARY"]
    dataset.Rows, dataset.Columns = rows, columns
    dataset.SamplesPerPixel = 1
    dataset.PhotometricInterpretation = "MONOCHROME2"
    dataset.BitsAllocated = dataset.BitsStored = 8
    dataset.HighBit = 7
    dataset.PixelRepresentation = 0
    if frame_count > 1:
        dataset.NumberOfFrames = frame_count
        dataset.FrameTime = 66.7
    dataset.PixelData = np.asarray(frames).tobytes()
    stream = io.BytesIO()
    dataset.save_as(stream, enforce_file_format=True)
    return stream.getvalue()


def stretch_grayscale(pixels):
    low, high = np.percentile(pixels, [1, 99])
    if high <= low:
        return None
    return np.clip((pixels.astype(np.float32, copy=False) - low) * (255 / (high - low)), 0, 255)


def png_data_uri(pixels):
    stream = io.BytesIO()
    Image.fromarray(pixels).save(stream, format="PNG")
    return "data:image/png;base64," + base64.b64encode(stream.getvalue()).decode("ascii")


def load_dicom(data, requested_frame=None):
    try:
        header = dcmread(io.BytesIO(data), stop_before_pixels=True)
    except (InvalidDicomError, ValueError, EOFError) as error:
        raise ValueError("This file is not a readable DICOM file.") from error
    try:
        rows, columns = int(header.Rows), int(header.Columns)
        count = int(getattr(header, "NumberOfFrames", 1))
        monochrome = str(header.PhotometricInterpretation)
        samples = int(header.SamplesPerPixel)
        bits = int(header.BitsAllocated)
    except (AttributeError, TypeError, ValueError) as error:
        raise ValueError("The DICOM file is missing required image metadata.") from error
    if samples != 1 or monochrome not in {"MONOCHROME1", "MONOCHROME2"}:
        raise ValueError("Use a grayscale angiogram DICOM.")
    if bits not in {8, 16}:
        raise ValueError("The demo supports 8-bit or 16-bit grayscale pixels.")
    if not (32 <= rows <= MAX_SIDE and 32 <= columns <= MAX_SIDE and 1 <= count <= MAX_FRAMES):
        raise ValueError(f"Supported dimensions are 32–{MAX_SIDE} px and 1–{MAX_FRAMES} frames.")
    if requested_frame is not None and not 0 <= requested_frame < count:
        raise ValueError("The requested frame is outside this DICOM series.")

    # This ranking measures contrast and detail. It cannot establish clinical suitability.
    indices = [requested_frame] if requested_frame is not None else np.unique(
        np.linspace(0, count - 1, min(count, 5), dtype=int)
    )
    best = None
    for index in indices:
        try:
            pixels = pixel_array(io.BytesIO(data), index=int(index))
        except (AttributeError, EOFError, ImportError, NotImplementedError, OSError,
                RuntimeError, TypeError, ValueError) as error:
            raise ValueError("Cannot decode the pixel data. Try an uncompressed DICOM export.") from error
        normalized = stretch_grayscale(pixels)
        if normalized is None:
            continue
        if monochrome == "MONOCHROME1":
            normalized = 255 - normalized
        thumbnail = normalized[::max(rows // 240, 1), ::max(columns // 240, 1)]
        gradient = (np.abs(np.diff(thumbnail, axis=0)).mean()
                    + np.abs(np.diff(thumbnail, axis=1)).mean()) / 2
        score = float(np.clip(0.55 * normalized.std() / 55 + 0.45 * gradient / 16, 0, 1))
        if best is None or score > best[0]:
            best = score, int(index), normalized.astype(np.uint8)
    if best is None:
        raise ValueError("No usable contrast was found in the selected image or sampled frames.")
    score, index, normalized = best
    return {
        "image": png_data_uri(normalized),
        "width": columns, "height": rows, "frame": index, "frameCount": count,
        "sampledFrames": len(indices), "rank": round(score, 4),
    }


@lru_cache(maxsize=1)
def demo_preview():
    return {**load_dicom(demo_dicom(1)), "trace": SAMPLE_TRACE}


@lru_cache(maxsize=1)
def angiogram_preview():
    with Image.open(ROOT / "samples" / "public-lad.jpg") as source:
        pixels = stretch_grayscale(np.asarray(source.convert("L")))
        return {
            "image": png_data_uri(pixels.astype(np.uint8)),
            "width": source.width, "height": source.height, "frame": 0, "frameCount": 1,
            "trace": PUBLIC_LAD_TRACE, "span": {"start": 10, "end": 35},
        }


@lru_cache(maxsize=1)
def plotly_bundle():
    return get_plotlyjs().encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    # Keep filenames and patient metadata out of server logs.
    def log_message(self, _format, *_arguments):
        return

    def reply(self, status, content, media_type):
        self.send_response(status)
        self.send_header("Content-Type", media_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-eval'; "
                         "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                         "connect-src 'self'; frame-ancestors 'none'; object-src 'none'")
        self.end_headers()
        self.wfile.write(content)

    def reply_json(self, status, payload):
        self.reply(status, json.dumps(payload).encode("utf-8"), "application/json")

    def local_request(self):
        host = self.headers.get("Host", "")
        return host in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}

    def do_GET(self):
        if not self.local_request():
            self.reply_json(403, {"error": "Open this demo from its local address."})
            return
        files = {
            "/": ("index.html", "text/html; charset=utf-8"),
            "/styles.css": ("styles.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "text/javascript; charset=utf-8"),
            "/profile.js": ("profile.js", "text/javascript; charset=utf-8"),
        }
        route = urlsplit(self.path).path
        if route in files:
            filename, media_type = files[route]
            self.reply(200, (ROOT / "web" / filename).read_bytes(), media_type)
        elif route == "/plotly.js":
            self.reply(200, plotly_bundle(), "text/javascript; charset=utf-8")
        elif route == "/api/demo":
            self.reply_json(200, demo_preview())
        elif route == "/api/angiogram":
            self.reply_json(200, angiogram_preview())
        elif route in {"/sample-single.dcm", "/sample-cine.dcm"}:
            self.reply(200, demo_dicom(1 if route == "/sample-single.dcm" else 12), "application/dicom")
        else:
            self.reply_json(404, {"error": "This page was not found."})

    def do_POST(self):
        origin = self.headers.get("Origin")
        if not self.local_request() or origin not in {None, f"http://{self.headers.get('Host', '')}"}:
            self.reply_json(403, {"error": "Uploads are accepted only from the local demo."})
            return
        parsed = urlsplit(self.path)
        if parsed.path != "/api/dicom":
            self.reply_json(404, {"error": "This endpoint was not found."})
            return
        if self.headers.get_content_type() != "application/dicom":
            self.reply_json(415, {"error": "Upload a DICOM image."})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            frame = parse_qs(parsed.query).get("frame", [None])[0]
            frame = int(frame) if frame is not None else None
        except ValueError:
            self.reply_json(400, {"error": "Invalid file size or frame number."})
            return
        if size < 1 or size > MAX_BYTES:
            self.reply_json(413, {"error": "Choose a non-empty DICOM file up to 32 MiB."})
            return
        try:
            self.connection.settimeout(20)
            data = self.rfile.read(size)
            if len(data) != size:
                raise ValueError("The upload was incomplete. Try again.")
            preview = load_dicom(data, frame)
        except TimeoutError:
            self.reply_json(408, {"error": "The upload timed out. Try again."})
        except ValueError as error:
            self.reply_json(422, {"error": str(error)})
        else:
            self.reply_json(200, preview)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"CathLab demo: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
