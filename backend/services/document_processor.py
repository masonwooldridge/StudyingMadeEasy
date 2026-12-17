from pypdf import PdfReader
from pypdf.errors import PdfReadError


_PAINTED = {b"S", b"s", b"f", b"F", b"f*", b"B", b"B*", b"b", b"b*", b"sh", b"Do", b"INLINE IMAGE",
            b"Tj", b"TJ", b"'", b'"'}
_INK_ANNOTATIONS = {"/Ink", "/FreeText", "/Stamp", "/Polygon", "/PolyLine", "/Line"}


def _occupied_graphics(page) -> bool:
    content = page.get_contents()
    if content is not None and any(operator in _PAINTED for _, operator in content.operations):
        return True
    return any(annot.get_object().get("/Subtype") in _INK_ANNOTATIONS for annot in page.get("/Annots", []))


def _page_text_and_raster_coverage(page) -> tuple[str, float, bool]:
    """Largest near-full-page raster. Small diagrams are normal in typed slides."""
    resources = page.get("/Resources")
    resources = resources.get_object() if resources is not None else None
    x_objects = resources.get("/XObject") if resources is not None else None
    x_objects = x_objects.get_object() if x_objects is not None else {}
    box = page.cropbox
    page_area = float(box.width * box.height)
    largest = 0.0
    painted_image = False

    def examine(operator, arguments, cm, _tm):
        nonlocal largest, painted_image
        if operator == b"Do" and arguments:
            ref = x_objects.get(arguments[0])
            if ref is None or ref.get_object().get("/Subtype") != "/Image":
                return
        elif operator != b"INLINE IMAGE":
            return
        painted_image = True
        a, b, c, d, x, y = map(float, cm)
        extent_x = (x, x + a, x + c, x + a + c)
        extent_y = (y, y + b, y + d, y + b + d)
        width = max(0.0, min(max(extent_x), float(box.right)) - max(min(extent_x), float(box.left)))
        height = max(0.0, min(max(extent_y), float(box.top)) - max(min(extent_y), float(box.bottom)))
        if page_area > 0:
            largest = max(largest, min(abs(a*d-b*c), width*height) / page_area)

    return (page.extract_text(visitor_operand_before=examine) or "").strip(), largest, painted_image


def extract_pdf_pages(file_path: str, *, max_pages: int | None = None,
                      scanned_pages: list[int] | None = None) -> list[dict]:
    """Return selectable text by physical page; optionally note images with little text."""
    reader = PdfReader(file_path)

    if reader.is_encrypted:
        raise PdfReadError("Unlock the PDF before uploading it.")
    if max_pages is not None and len(reader.pages) > max_pages:
        raise PdfReadError(f"PDFs must have {max_pages} pages or fewer.")

    pages = []

    for page_number, page in enumerate(reader.pages, start=1):
        if scanned_pages is None:
            text = (page.extract_text() or "").strip()
        else:
            text, raster_coverage, painted_image = _page_text_and_raster_coverage(page)
            visible_chars = sum(char.isalnum() for char in text)
            if ((visible_chars < 24 and painted_image)
                or (visible_chars < 80 and raster_coverage >= 0.75)
                or (not text and _occupied_graphics(page))):
                scanned_pages.append(page_number)
                continue
        if text:
            pages.append(
                {
                    "page_number": page_number,
                    "text": text,
                }
            )

    return pages


def chunk_text(
    text: str,
    chunk_size: int = 1000,
    overlap: int = 200,
) -> list[str]:
    if not 0 <= overlap < chunk_size:
        raise ValueError("Overlap must be nonnegative and less than chunk size.")
    chunks = []

    start = 0

    while start < len(text):
        end = start + chunk_size

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(text):
            break

        start = end - overlap

    return chunks
