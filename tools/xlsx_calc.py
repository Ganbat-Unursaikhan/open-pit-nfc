"""Helpers that read the team workbook ("tootsoo") and turn cells into display-ready calculation entries.

Every value shown in the web app comes from a workbook cell (cached value), and every formula written in
English is re-computed here from those inputs and compared with the workbook's own result. If the two ever
disagree (for example after the team edits the workbook), the build stops and names the calculation.
"""
import math
import openpyxl

SHEET_EN = {
    "ugugdul": "Input data",
    "Экска сонголт": "Excavator selection",
    "экскаватораар ухаж ачих тооцоо": "Excavator digging and loading",
    "DUMP SONGOLT": "Dump truck selection",
    "HURDD": "Truck speeds",
    "HAUAL BUTEL": "Truck productivity",
    "HAUAL ZARDAL + ZARDAL": "Haulage cost",
    "OVOLG": "Dump and bulldozer",
    "DRAGLINE": "Dragline",
    "tuslah pro": "Grader work",
    "tuslah pro zardal": "Grader cost",
    "niit zardal ": "Total cost summary",
}


class Workbook:
    def __init__(self, path):
        self.path = path
        self.values = openpyxl.load_workbook(path, data_only=True)
        self.formulas = openpyxl.load_workbook(path, data_only=False)

    def v(self, sheet, cell):
        val = self.values[sheet][cell].value
        if val is None:
            raise KeyError(f"{sheet}!{cell} is empty")
        return val

    def f(self, sheet, cell):
        return self.formulas[sheet][cell].value


def fmt(v, dp=None):
    """Format a number for display: thousands separators, sensible decimals."""
    if isinstance(v, str):
        return v
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    a = abs(v)
    if dp is None and a >= 1e9:
        return f"{v/1e9:,.2f}".rstrip("0").rstrip(".") + " bn"
    if dp is None:
        if a == 0 or float(v).is_integer():
            return f"{v:,.0f}"
        if a >= 1000:
            return f"{v:,.0f}"
        if a >= 100:
            return f"{v:,.1f}"
        if 0 < a < 0.001:
            m, e = f"{v:.2e}".split("e")
            sup = str(int(e)).translate(str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"))
            return f"{m}×10{sup}"
        places = 2 if a >= 10 else 3
        s = f"{v:,.{places}f}".rstrip("0").rstrip(".")
        return s
    s = f"{v:,.{dp}f}"
    return s


def money(v):
    """Short money string in tögrög (₮)."""
    a = abs(v)
    if a >= 1e9:
        return f"₮{v/1e9:,.2f} bn"
    if a >= 1e6:
        return f"₮{v/1e6:,.2f} M"
    return f"₮{v:,.0f}"


class Calc:
    """One calculation card: formula, inputs (with cell references), substituted line and result."""

    def __init__(self, wb):
        self.wb = wb

    def ref(self, sheet, cell):
        return {"sheet": sheet, "sheetEn": SHEET_EN.get(sheet, sheet), "cell": cell}

    def inp(self, sym, name, sheet=None, cell=None, unit="", dp=None, value=None, note=None):
        if value is None:
            value = self.wb.v(sheet, cell)
        d = {"sym": sym, "name": name, "value": value, "display": fmt(value, dp), "unit": unit}
        if sheet:
            d["ref"] = self.ref(sheet, cell)
        else:
            d["ref"] = None
        if note:
            d["note"] = note
        return d

    def make(self, title, formula, inputs, result, check=None, steps=None, note=None, explain=None, tol=1e-6):
        vals = {i["sym"]: i["value"] for i in inputs}
        if check is not None:
            got = check(vals)
            want = result["value"]
            if isinstance(want, (int, float)) and not isinstance(want, bool):
                if not math.isclose(got, want, rel_tol=tol, abs_tol=tol):
                    raise AssertionError(f"Check failed for '{title}': formula gives {got!r}, workbook {want!r}")
            else:
                if got != want:
                    raise AssertionError(f"Check failed for '{title}': formula gives {got!r}, workbook {want!r}")
        out = {"title": title, "formula": formula, "inputs": inputs, "result": result}
        if steps:
            disp = {i["sym"]: i["display"] for i in inputs}
            out["steps"] = steps.format(**disp) + " = " + result["display"] + (" " + result["unit"] if result["unit"] else "")
        if explain:
            out["explain"] = explain
        if note:
            out["note"] = note
        out["verified"] = check is not None
        return out

    def res(self, sym, name, sheet=None, cell=None, unit="", dp=None, value=None):
        return self.inp(sym, name, sheet, cell, unit, dp, value)
