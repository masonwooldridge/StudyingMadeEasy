"""Synthetic PDFs with native text, a blank page, or a placed raster."""
import tempfile
import unittest
from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, DecodedStreamObject, NameObject, NumberObject

from services.document_processor import extract_pdf_pages


def _word(value):
    return NameObject(value)


def sample_pdf(path: Path):
    pdf = PdfWriter()
    image = DecodedStreamObject()
    image.set_data(b"\x00\xff\xff\x00")
    for key, value in {
        "/Type": _word("/XObject"), "/Subtype": _word("/Image"), "/Width": NumberObject(2),
        "/Height": NumberObject(2), "/BitsPerComponent": NumberObject(8), "/ColorSpace": _word("/DeviceGray")
    }.items():
        image[_word(key)] = value
    font = DictionaryObject({
        _word("/Type"): _word("/Font"), _word("/Subtype"): _word("/Type1"), _word("/BaseFont"): _word("/Helvetica")
    })
    imprint = pdf._add_object(image)
    short = b"BT /F1 14 Tf 35 260 Td (Chapter Four materials for classroom review) Tj ET\n"
    for ops in [short, b"q Q", b"q 300 300 0 0 0 0 cm Q q 300 0 0 300 0 0 cm /Im0 Do Q " + short,
                b"q 100 0 0 100 10 10 cm /Im0 Do Q " + short,
                b"q 300 0 0 300 0 0 cm /Im0 Do Q " + short*3]:
        page = pdf.add_blank_page(width=300, height=300)
        page[_word("/Resources")] = DictionaryObject({
            _word("/Font"): DictionaryObject({_word("/F1"): font}),
            _word("/XObject"): DictionaryObject({_word("/Im0"): imprint}),
        })
        layer = DecodedStreamObject()
        layer.set_data(ops)
        page[_word("/Contents")] = pdf._add_object(layer)
    pdf.write(path)


class PDFShapeTest(unittest.TestCase):
    def test_empty_divider_sparse_scan_caption_and_small_diagram(self):
        with tempfile.TemporaryDirectory() as scratch:
            path = Path(scratch) / "layout.pdf"
            sample_pdf(path)
            flagged = []
            pages = extract_pdf_pages(str(path), scanned_pages=flagged)
            self.assertEqual(flagged, [3])
            self.assertEqual([p["page_number"] for p in pages], [1, 4, 5])
