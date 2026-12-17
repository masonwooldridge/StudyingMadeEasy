from pypdf import PdfReader
from pypdf.errors import PdfReadError


def extract_pdf_pages(file_path: str, *, max_pages: int | None = None) -> list[dict]:
    reader = PdfReader(file_path)

    if reader.is_encrypted:
        raise PdfReadError("Unlock the PDF before uploading it.")
    if max_pages is not None and len(reader.pages) > max_pages:
        raise PdfReadError(f"PDFs must have {max_pages} pages or fewer.")

    pages = []

    for page_number, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""

        text = text.strip()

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
