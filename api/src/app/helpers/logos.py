import os
from pathlib import Path

from fastapi import UploadFile
from PIL import Image

from app.configs import configs
from app.helpers.images import process_image_upload, read_image_upload, save_image

LOGO_MAX_DIMENSION = 600
LOGO_MAX_BYTES = 2 * 1024 * 1024


def logo_path(system_id: str) -> Path:
    """`system_id` must already be a validated system id, never raw user input."""
    return Path(configs.LOGOS_DIR) / f"{system_id}.png"


async def read_logo_upload(upload: UploadFile) -> bytes:
    return await read_image_upload(upload, LOGO_MAX_BYTES, "Logo")


def process_logo_upload(contents: bytes) -> Image.Image:
    image, _ext = process_image_upload(
        contents, LOGO_MAX_DIMENSION, LOGO_MAX_BYTES, "Logo"
    )
    if image.mode not in ("RGB", "RGBA", "LA", "L", "P"):
        image = image.convert("RGBA")
    image.format = "PNG"
    return image


def save_logo(image: Image.Image, path: Path) -> None:
    """Write via a temp file so a failed save never leaves a half-written logo."""
    temp_path = path.with_name(path.name + ".tmp")
    try:
        save_image(image, temp_path)
        os.replace(temp_path, path)
    finally:
        temp_path.unlink(missing_ok=True)
