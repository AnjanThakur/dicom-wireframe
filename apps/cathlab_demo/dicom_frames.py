"""Bounded grayscale DICOM decoding for the local practice tools."""

import io

import numpy as np
from PIL import Image
from pydicom import dcmread
from pydicom.errors import InvalidDicomError
from pydicom.pixels import pixel_array

MAX_BYTES = 32 * 1024 * 1024
MAX_FRAMES = 300
MAX_SIDE = 2048
IMAGE_TAGS = [
    "Rows", "Columns", "NumberOfFrames", "PhotometricInterpretation",
    "SamplesPerPixel", "BitsAllocated",
]


def image_dimensions(data):
    try:
        header = dcmread(io.BytesIO(data), stop_before_pixels=True, specific_tags=IMAGE_TAGS)
    except (InvalidDicomError, ValueError, EOFError) as error:
        raise ValueError("Choose a readable DICOM file.") from error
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
    return rows, columns, count, monochrome


def stretch_grayscale(pixels):
    low, high = np.percentile(pixels, [1, 99])
    if high <= low:
        return None
    return np.clip((pixels.astype(np.float32, copy=False) - low) * (255 / (high - low)), 0, 255)


def decode_grayscale(data, index, dimensions):
    rows, columns, count, monochrome = dimensions
    if not 0 <= index < count:
        raise ValueError("The requested frame is outside this DICOM series.")
    try:
        pixels = pixel_array(io.BytesIO(data), index=index)
    except (AttributeError, EOFError, ImportError, NotImplementedError, OSError,
            RuntimeError, TypeError, ValueError) as error:
        raise ValueError("Cannot decode the pixel data. Try an uncompressed DICOM export.") from error
    if pixels.shape != (rows, columns):
        raise ValueError("The decoded image does not match the DICOM dimensions.")
    normalized = stretch_grayscale(pixels)
    return 255 - normalized if normalized is not None and monochrome == "MONOCHROME1" else normalized


def render_png(data, index, dimensions):
    rows, columns, _, _ = dimensions
    pixels = decode_grayscale(data, index, dimensions)
    image = Image.new("L", (columns, rows), 128) if pixels is None else Image.fromarray(pixels.astype("uint8"))
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()
