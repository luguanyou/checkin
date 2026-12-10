from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import UploadFile
from PIL import Image, ImageOps

from attendance_api.config import get_settings
from attendance_api.errors import ApiError


@contextmanager
def prepared_images(files: list[UploadFile]) -> Iterator[list[Path]]:
    settings = get_settings()
    total = 0
    with TemporaryDirectory() as directory:
        paths: list[Path] = []
        for index, file in enumerate(files):
            source = file.file
            source.seek(0, 2)
            size = source.tell()
            total += size
            if size > settings.report_max_image_bytes or total > settings.report_max_upload_bytes:
                raise ApiError(413, "UPLOAD_TOO_LARGE", "照片文件过大，请压缩后重试")
            source.seek(0)
            path = Path(directory) / f"{index}.jpg"
            try:
                with Image.open(source, formats=("JPEG", "PNG", "WEBP")) as image:
                    if image.width * image.height > settings.report_max_pixels:
                        raise ApiError(413, "UPLOAD_TOO_LARGE", "照片分辨率过高，请缩小后重试")
                    upright = ImageOps.exif_transpose(image)
                    if "A" in upright.getbands() or "transparency" in upright.info:
                        rgba = upright.convert("RGBA")
                        rgb = Image.new("RGB", rgba.size, "white")
                        rgb.paste(rgba, mask=rgba.getchannel("A"))
                    else:
                        rgb = upright.convert("RGB")
                    rgb.save(path, "JPEG", quality=90)
            except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
                raise ApiError(
                    400, "INVALID_IMAGE", "照片无法读取，请选择 JPEG、PNG 或 WebP"
                ) from exc
            if path.stat().st_size >= 2**24:
                raise ApiError(413, "UPLOAD_TOO_LARGE", "转换后的照片过大，请缩小后重试")
            paths.append(path)
        yield paths
