#!/usr/bin/env python3
"""Generate standalone Philippine BIR & PFRS for SMEs Excel/Google Sheets templates.

Uses Python 3 standard library only (no openpyxl/xlsxwriter dependency).
Every formula cell includes both its OOXML <f> expression (universally supported
Excel/Google Sheets functions only) and its exact pre-calculated cached <v> value.

Outputs:
  - integrations/n8n/accounting-period-close/templates/Firm_Masterlist_BIR_Rules.xlsx
  - integrations/n8n/accounting-period-close/templates/Client_Workbook_Template_FY2026.xlsx
"""

from pathlib import Path
from xml.sax.saxutils import escape
import zipfile


ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "templates"


# Style indices matching xl/styles.xml cellXfs
STYLE_DEFAULT = 0
STYLE_HEADER = 1
STYLE_INPUT_TEXT = 2
STYLE_INPUT_CURR = 3
STYLE_INPUT_PCT = 4
STYLE_AUTO_TEXT = 5
STYLE_AUTO_CURR = 6
STYLE_AUTO_PCT = 7
STYLE_BANNER = 8
STYLE_TOTAL_LABEL = 9
STYLE_TOTAL_CURR = 10
STYLE_OK_BADGE = 11
STYLE_CURR = 12
STYLE_PCT = 13
STYLE_BOLD = 14


def col_letter(idx: int) -> str:
    """Convert 1-based column index to Excel column letters (1 -> A, 27 -> AA)."""
    out = []
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out.append(chr(65 + rem))
    return "".join(reversed(out))


def xml_attr(value: str) -> str:
    return escape(str(value), {'"': "&quot;"})


def xml_text(value: str) -> str:
    return escape(str(value))


def build_styles_xml() -> str:
    return """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="&quot;&#x20B1;&quot;#,##0.00;(&quot;&#x20B1;&quot;#,##0.00);&quot;-&quot;"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
  </numFmts>
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F3864"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF1E6B3A"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFF9DB"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF4FA"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEDF2F7"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2F4EA"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD9E1EC"/></left>
      <right style="thin"><color rgb="FFD9E1EC"/></right>
      <top style="thin"><color rgb="FFD9E1EC"/></top>
      <bottom style="thin"><color rgb="FFD9E1EC"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFD9E1EC"/></left>
      <right style="thin"><color rgb="FFD9E1EC"/></right>
      <top style="thin"><color rgb="FF1F3864"/></top>
      <bottom style="double"><color rgb="FF1F3864"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="15">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>
"""


class WorksheetBuilder:
    def __init__(self, name: str, freeze_row: int = 1, col_widths: dict | None = None):
        self.name = name
        self.freeze_row = freeze_row
        self.col_widths = col_widths or {}
        self.rows: dict[int, dict[int, tuple]] = {}
        self.row_heights: dict[int, float] = {}
        self.validations: list[tuple[str, str]] = []
        self.merges: list[str] = []

    def set_cell(self, row: int, col: int, value, style: int = STYLE_DEFAULT, formula: str | None = None):
        self.rows.setdefault(row, {})[col] = (value, style, formula)

    def set_row(self, row: int, values: list, start_col: int = 1, style: int = STYLE_DEFAULT):
        for offset, val in enumerate(values):
            self.set_cell(row, start_col + offset, val, style=style)

    def set_row_height(self, row: int, height: float):
        self.row_heights[row] = height

    def add_dropdown(self, sqref: str, formula1: str):
        self.validations.append((sqref, formula1))

    def merge(self, ref: str):
        self.merges.append(ref)

    def _cell_xml(self, row: int, col: int, entry: tuple) -> str:
        value, style, formula = entry
        ref = f"{col_letter(col)}{row}"
        if formula is not None:
            f_xml = f"<f>{xml_text(formula)}</f>"
            if isinstance(value, bool):
                v_xml = f"<v>{1 if value else 0}</v>"
                return f'<c r="{ref}" s="{style}" t="b">{f_xml}{v_xml}</c>'
            if isinstance(value, (int, float)):
                v_xml = f"<v>{value}</v>"
                return f'<c r="{ref}" s="{style}">{f_xml}{v_xml}</c>'
            s_val = "" if value is None else str(value)
            v_xml = f"<v>{xml_text(s_val)}</v>" if s_val != "" else "<v/>"
            return f'<c r="{ref}" s="{style}" t="str">{f_xml}{v_xml}</c>'

        if value is None or value == "":
            return f'<c r="{ref}" s="{style}"/>'
        if isinstance(value, bool):
            return f'<c r="{ref}" s="{style}" t="b"><v>{1 if value else 0}</v></c>'
        if isinstance(value, (int, float)):
            return f'<c r="{ref}" s="{style}"><v>{value}</v></c>'
        s_val = str(value)
        space_attr = ' xml:space="preserve"' if (s_val.startswith(" ") or s_val.endswith(" ")) else ""
        return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t{space_attr}>{xml_text(s_val)}</t></is></c>'

    def to_xml(self) -> str:
        parts = [
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        ]

        if self.freeze_row and self.freeze_row > 0:
            top_left = f"A{self.freeze_row + 1}"
            parts.append(
                "<sheetViews><sheetView workbookViewId=\"0\">"
                f'<pane ySplit="{self.freeze_row}" topLeftCell="{top_left}" activePane="bottomLeft" state="frozen"/>'
                "</sheetView></sheetViews>"
            )
        else:
            parts.append('<sheetViews><sheetView workbookViewId="0"/></sheetViews>')

        parts.append('<sheetFormatPr defaultRowHeight="18"/>')

        if self.col_widths:
            parts.append("<cols>")
            for idx in sorted(self.col_widths.keys()):
                w = self.col_widths[idx]
                parts.append(f'<col min="{idx}" max="{idx}" width="{w}" customWidth="1"/>')
            parts.append("</cols>")

        parts.append("<sheetData>")
        for r_idx in sorted(self.rows.keys()):
            ht = self.row_heights.get(r_idx)
            ht_attr = f' ht="{ht}" customHeight="1"' if ht is not None else ""
            parts.append(f'<row r="{r_idx}"{ht_attr}>')
            row_map = self.rows[r_idx]
            for c_idx in sorted(row_map.keys()):
                parts.append(self._cell_xml(r_idx, c_idx, row_map[c_idx]))
            parts.append("</row>")
        parts.append("</sheetData>")

        if self.merges:
            parts.append(f'<mergeCells count="{len(self.merges)}">')
            for m in self.merges:
                parts.append(f'<mergeCell ref="{m}"/>')
            parts.append("</mergeCells>")

        if self.validations:
            parts.append(f'<dataValidations count="{len(self.validations)}">')
            for sqref, f1 in self.validations:
                parts.append(
                    f'<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="{xml_attr(sqref)}">'
                    f"<formula1>{xml_text(f1)}</formula1>"
                    "</dataValidation>"
                )
            parts.append("</dataValidations>")

        parts.append("</worksheet>")
        return "".join(parts)


class XlsxBuilder:
    def __init__(self):
        self.sheets: list[WorksheetBuilder] = []

    def add_sheet(self, name: str, freeze_row: int = 1, col_widths: dict | None = None) -> WorksheetBuilder:
        ws = WorksheetBuilder(name, freeze_row=freeze_row, col_widths=col_widths)
        self.sheets.append(ws)
        return ws

    def save(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("[Content_Types].xml", self._content_types_xml())
            zf.writestr("_rels/.rels", self._root_rels_xml())
            zf.writestr("xl/workbook.xml", self._workbook_xml())
            zf.writestr("xl/_rels/workbook.xml.rels", self._workbook_rels_xml())
            zf.writestr("xl/styles.xml", build_styles_xml())
            for i, ws in enumerate(self.sheets, start=1):
                zf.writestr(f"xl/worksheets/sheet{i}.xml", ws.to_xml())

    def _content_types_xml(self) -> str:
        overrides = [
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
        ]
        for i in range(1, len(self.sheets) + 1):
            overrides.append(
                f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
                'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            )
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            + "".join(overrides)
            + "</Types>"
        )

    def _root_rels_xml(self) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>"
        )

    def _workbook_xml(self) -> str:
        sheet_tags = [
            f'<sheet name="{xml_attr(ws.name)}" sheetId="{i}" r:id="rId{i}"/>'
            for i, ws in enumerate(self.sheets, start=1)
        ]
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{''.join(sheet_tags)}</sheets>"
            '<calcPr calcId="191029" fullCalcOnLoad="1"/>'
            "</workbook>"
        )

    def _workbook_rels_xml(self) -> str:
        rels = [
            f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(self.sheets) + 1)
        ]
        rels.append(
            f'<Relationship Id="rId{len(self.sheets) + 1}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        )
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels)
            + "</Relationships>"
        )


# Shared reference tables used in both workbooks
ATC_RATES = [
    ("NONE", "No withholding tax (exempt / below threshold)", "Any", 0.00, "NONE"),
    ("WC158", "Income payments to local suppliers of goods (Corp)", "Corp", 0.01, "1601-EQ"),
    ("WI158", "Income payments to local suppliers of goods (Ind)", "Individual", 0.01, "1601-EQ"),
    ("WC160", "Income payments to local suppliers of services (Corp)", "Corp", 0.02, "1601-EQ"),
    ("WI160", "Income payments to local suppliers of services (Ind)", "Individual", 0.02, "1601-EQ"),
    ("WC100", "Rentals of real/personal properties (Corp)", "Corp", 0.05, "1601-EQ"),
    ("WI100", "Rentals of real/personal properties (Ind)", "Individual", 0.05, "1601-EQ"),
    ("WI010", "Professional fees <= PHP 3M/yr (Individual)", "Individual", 0.05, "1601-EQ"),
    ("WI011", "Professional fees > PHP 3M/yr (Individual)", "Individual", 0.10, "1601-EQ"),
    ("WC010", "Professional fees <= PHP 720k/yr (Corp)", "Corp", 0.10, "1601-EQ"),
    ("WC011", "Professional fees > PHP 720k/yr (Corp)", "Corp", 0.15, "1601-EQ"),
    ("WF010", "Cash/property dividends to domestic individual", "Individual", 0.10, "1601-FQ"),
    ("WF060", "Bank interest / royalties (final withholding)", "Any", 0.20, "1601-FQ"),
]

CHART_OF_ACCOUNTS = [
    ("1010", "Cash in Bank", "BS", "Current_Asset", "DR", "No"),
    ("1020", "Petty Cash Fund", "BS", "Current_Asset", "DR", "No"),
    ("1110", "Accounts Receivable", "BS", "Current_Asset", "DR", "No"),
    ("1120", "Allowance for Doubtful Accounts", "BS", "Current_Asset", "CR", "No"),
    ("1140", "Merchandise Inventory", "BS", "Current_Asset", "DR", "No"),
    ("1150", "Creditable Input VAT", "BS", "Current_Asset", "DR", "No"),
    ("1160", "Creditable Withholding Tax (2307)", "BS", "Current_Asset", "DR", "No"),
    ("1170", "Prepaid Expenses", "BS", "Current_Asset", "DR", "No"),
    ("1510", "Office Equipment", "BS", "Non_Current_Asset", "DR", "No"),
    ("1520", "Accumulated Depreciation", "BS", "Non_Current_Asset", "CR", "No"),
    ("2010", "Accounts Payable", "BS", "Current_Liability", "CR", "No"),
    ("2020", "Accrued Expenses", "BS", "Current_Liability", "CR", "No"),
    ("2110", "Output VAT Payable", "BS", "Current_Liability", "CR", "No"),
    ("2120", "EWT Payable (1601-EQ)", "BS", "Current_Liability", "CR", "No"),
    ("2130", "Comp WT Payable (1601-C)", "BS", "Current_Liability", "CR", "No"),
    ("2140", "SSS / PhilHealth / Pag-IBIG Payable", "BS", "Current_Liability", "CR", "No"),
    ("2150", "Final WT Payable (1601-FQ)", "BS", "Current_Liability", "CR", "No"),
    ("2160", "VAT Payable (2550Q)", "BS", "Current_Liability", "CR", "No"),
    ("2170", "Income Tax Payable (1702Q)", "BS", "Current_Liability", "CR", "No"),
    ("2180", "Percentage Tax Payable (2551Q)", "BS", "Current_Liability", "CR", "No"),
    ("3010", "Share Capital", "Equity", "Equity", "CR", "No"),
    ("3020", "Retained Earnings", "Equity", "Equity", "CR", "No"),
    ("4010", "Sales Revenue - Goods", "IS", "Revenue", "CR", "Yes"),
    ("4020", "Service Revenue", "IS", "Revenue", "CR", "Yes"),
    ("5010", "Cost of Goods Sold", "IS", "COGS", "DR", "Yes"),
    ("6010", "Salaries & Wages Expense", "IS", "OpEx", "DR", "Yes"),
    ("6020", "Rent Expense", "IS", "OpEx", "DR", "Yes"),
    ("6030", "Employer Statutory Benefits", "IS", "OpEx", "DR", "Yes"),
    ("6040", "Representation & Entertainment (EAR)", "IS", "OpEx", "DR", "EAR_Cap"),
    ("6050", "Depreciation Expense", "IS", "OpEx", "DR", "Yes"),
    ("6090", "Income Tax Expense", "IS", "Income_Tax", "DR", "Non_Deductible"),
]


def build_firm_masterlist() -> Path:
    wb = XlsxBuilder()

    # Tab 1: Clients_Registry
    ws_clients = wb.add_sheet(
        "Clients_Registry",
        freeze_row=1,
        col_widths={1: 16, 2: 28, 3: 18, 4: 13, 5: 12, 6: 18, 7: 14, 8: 16, 9: 20, 10: 25, 11: 26, 12: 24},
    )
    ws_clients.set_row_height(1, 26)
    ws_clients.set_row(
        1,
        [
            "Client_ID",
            "Client_Name",
            "TIN",
            "Entity_Type",
            "VAT_Status",
            "Tax_Regime",
            "Business_Type",
            "Fiscal_Year_End",
            "Data_Source",
            "Workbook_Sheet_ID",
            "Assigned_Bookkeeper",
            "Partner_Reviewer",
        ],
        style=STYLE_HEADER,
    )
    sample_clients = [
        [
            "BAYVIEW-01",
            "Bayview Trading Corp.",
            "009-441-882-000",
            "Corp",
            "VAT",
            "MSME_20",
            "Goods",
            "12-31",
            "Google_Sheets",
            "REPLACE_WITH_SHEET_ID_1",
            "bookkeeper1@example.com",
            "partner@example.com",
        ],
        [
            "HARBOURLINE-01",
            "Harbourline Roasters Inc.",
            "009-842-310-000",
            "Corp",
            "VAT",
            "MSME_20",
            "Goods",
            "12-31",
            "QuickBooks_Online",
            "QBO_REALM_SAMPLE_01",
            "bookkeeper2@example.com",
            "partner@example.com",
        ],
        [
            "MANILABEAN-01",
            "Manila Bean Coffee Studio",
            "412-558-901-000",
            "SoleProp",
            "Non-VAT",
            "Graduated_OSD",
            "Services",
            "12-31",
            "Google_Sheets",
            "REPLACE_WITH_SHEET_ID_2",
            "bookkeeper1@example.com",
            "partner@example.com",
        ],
    ]
    for idx, row_vals in enumerate(sample_clients, start=2):
        ws_clients.set_row(idx, row_vals, style=STYLE_INPUT_TEXT)
    for r in range(5, 16):
        for c in range(1, 13):
            ws_clients.set_cell(r, c, "", style=STYLE_INPUT_TEXT)

    ws_clients.add_dropdown("D2:D15", '"Corp,OPC,SoleProp,Partnership"')
    ws_clients.add_dropdown("E2:E15", '"VAT,Non-VAT"')
    ws_clients.add_dropdown("F2:F15", '"MSME_20,Corp_25,Graduated_OSD,Graduated_Itemized,8%_Flat"')
    ws_clients.add_dropdown("G2:G15", '"Goods,Services,Mixed"')
    ws_clients.add_dropdown("I2:I15", '"Google_Sheets,QuickBooks_Online,Xero"')

    # Tab 2: ATC_Rates
    ws_atc = wb.add_sheet("ATC_Rates", freeze_row=1, col_widths={1: 12, 2: 46, 3: 14, 4: 12, 5: 14})
    ws_atc.set_row_height(1, 26)
    ws_atc.set_row(1, ["ATC_Code", "Description", "Payee_Type", "Rate", "BIR_Form"], style=STYLE_HEADER)
    for idx, (code, desc, ptype, rate, form) in enumerate(ATC_RATES, start=2):
        ws_atc.set_cell(idx, 1, code, style=STYLE_DEFAULT)
        ws_atc.set_cell(idx, 2, desc, style=STYLE_DEFAULT)
        ws_atc.set_cell(idx, 3, ptype, style=STYLE_DEFAULT)
        ws_atc.set_cell(idx, 4, rate, style=STYLE_PCT)
        ws_atc.set_cell(idx, 5, form, style=STYLE_DEFAULT)

    # Tab 3: Chart_of_Accounts
    ws_coa = wb.add_sheet(
        "Chart_of_Accounts",
        freeze_row=1,
        col_widths={1: 14, 2: 36, 3: 14, 4: 20, 5: 16, 6: 18},
    )
    ws_coa.set_row_height(1, 26)
    ws_coa.set_row(
        1,
        ["Account_Code", "Account_Name", "FS_Statement", "FS_Group", "Normal_Balance", "Tax_Deductible"],
        style=STYLE_HEADER,
    )
    for idx, row_vals in enumerate(CHART_OF_ACCOUNTS, start=2):
        ws_coa.set_row(idx, list(row_vals), style=STYLE_DEFAULT)

    # Tab 4: BIR_Deadlines
    ws_dl = wb.add_sheet(
        "BIR_Deadlines",
        freeze_row=1,
        col_widths={1: 18, 2: 28, 3: 14, 4: 34, 5: 46},
    )
    ws_dl.set_row_height(1, 26)
    ws_dl.set_row(
        1,
        ["BIR_Form", "Tax_Type", "Frequency", "Statutory_Deadline", "Notes_EOPT_CREATE"],
        style=STYLE_HEADER,
    )
    deadlines = [
        ("1601-C", "Withholding Tax on Compensation", "Monthly", "10th day of following month", "15th for eFPS Group A-D; Dec due Jan 15"),
        ("0619-E", "Expanded Withholding Tax (EWT)", "Months 1 & 2", "10th day of following month", "Skipped on months 3, 6, 9, 12 (covered by 1601-EQ)"),
        ("0619-F", "Final Withholding Tax (FWT)", "Months 1 & 2", "10th day of following month", "Skipped on months 3, 6, 9, 12 (covered by 1601-FQ)"),
        ("1601-EQ", "Quarterly EWT + QAP + 2307", "Quarterly", "Last day of month after quarter", "QAP alphalist & supplier Form 2307 required"),
        ("1601-FQ", "Quarterly FWT + QAP", "Quarterly", "Last day of month after quarter", "Covers dividends, royalties, interest final taxes"),
        ("2550Q", "Value-Added Tax (VAT) + SLSP", "Quarterly", "25th day after quarter end", "EOPT Act (RA 11976): VAT Sales Invoice accrual basis"),
        ("2551Q", "Percentage Tax (3% Non-VAT)", "Quarterly", "25th day after quarter end", "Applies if Non-VAT & gross sales <= PHP 3M"),
        ("1701Q", "Quarterly Income Tax (Ind)", "Quarterly", "May 15 / Aug 15 / Nov 15", "8% flat option vs Graduated OSD / Itemized"),
        ("1702Q", "Quarterly Income Tax (Corp)", "Quarterly", "60 days after quarter end", "CREATE Act: 20% MSME RCIT vs 25% standard vs 2% MCIT"),
        ("1604-C / 2316", "Annual Info Return (Comp)", "Annual", "Jan 31 of following year", "Includes annualization & employee Form 2316"),
        ("1604-E", "Annual Info Return (EWT)", "Annual", "Mar 1 of following year", "Annual alphalist of payees (matches 4x 1601-EQ)"),
        ("1604-F", "Annual Info Return (FWT)", "Annual", "Jan 31 of following year", "Annual alphalist of final tax payees"),
        ("1701 / 1702-RT", "Annual Income Tax Return", "Annual", "Apr 15 (calendar year)", "Requires Audited FS if Corp or sales > PHP 3M"),
    ]
    for idx, row_vals in enumerate(deadlines, start=2):
        ws_dl.set_row(idx, list(row_vals), style=STYLE_DEFAULT)

    out_path = OUT_DIR / "Firm_Masterlist_BIR_Rules.xlsx"
    wb.save(out_path)
    return out_path


def build_client_workbook() -> Path:
    wb = XlsxBuilder()

    # 1. Client_Profile
    ws_prof = wb.add_sheet("Client_Profile", freeze_row=1, col_widths={1: 28, 2: 26, 3: 48})
    ws_prof.set_row_height(1, 26)
    ws_prof.set_row(1, ["Field", "Value", "Notes"], style=STYLE_HEADER)
    profile_rows = [
        ("Client_ID", "BAYVIEW-01", "Matches Clients_Registry in Firm_Masterlist_BIR_Rules.xlsx", STYLE_INPUT_TEXT, None),
        ("Registered_Name", "Bayview Trading Corp.", "Sample client (pre-loaded Q1 2026 walkthrough)", STYLE_INPUT_TEXT, None),
        ("TIN", "009-441-882-000", "Sample TIN format: 000-000-000-000", STYLE_INPUT_TEXT, None),
        ("RDO_Code", "044", "Sample BIR Revenue District Office code", STYLE_INPUT_TEXT, None),
        ("SEC_or_DTI_No", "CS202204819", "Sample SEC registration number", STYLE_INPUT_TEXT, None),
        ("Entity_Type", "Corp", "Dropdown: Corp / OPC / SoleProp / Partnership", STYLE_INPUT_TEXT, None),
        ("Business_Type", "Goods", "Goods (0.5% EAR cap) or Services (1.0% EAR cap)", STYLE_INPUT_TEXT, None),
        ("VAT_Status", "VAT", "VAT (2550Q) or Non-VAT (2551Q 3%)", STYLE_INPUT_TEXT, None),
        ("Tax_Regime", "MSME_20", "CREATE Act 20% MSME RCIT vs 2% MCIT", STYLE_INPUT_TEXT, None),
        ("VAT_Rate", 0.12, "Standard 12% Philippine VAT rate", STYLE_INPUT_PCT, None),
        ("RCIT_Rate", 0.20, "20% MSME (<= PHP 5M income & <= PHP 100M assets excl. land)", STYLE_INPUT_PCT, None),
        ("MCIT_Rate", 0.02, "2% Minimum Corporate Income Tax on Gross Profit", STYLE_INPUT_PCT, None),
        ("EAR_Cap_Rate", 0.005, "Auto from Business_Type (RR 10-2002)", STYLE_AUTO_PCT, 'IF(B8="Goods",0.005,0.01)'),
        ("Prior_Excess_Input_VAT", 0.0, "Carryover from prior quarter 2550Q", STYLE_INPUT_CURR, None),
        ("Prior_Quarter_Tax_Credits", 0.0, "Carryover / prior 1702Q payments", STYLE_INPUT_CURR, None),
    ]
    for idx, (field, val, note, v_style, formula) in enumerate(profile_rows, start=2):
        ws_prof.set_cell(idx, 1, field, style=STYLE_BOLD)
        ws_prof.set_cell(idx, 2, val, style=v_style, formula=formula)
        ws_prof.set_cell(idx, 3, note, style=STYLE_DEFAULT)
    ws_prof.add_dropdown("B7", '"Corp,OPC,SoleProp,Partnership"')
    ws_prof.add_dropdown("B8", '"Goods,Services"')
    ws_prof.add_dropdown("B9", '"VAT,Non-VAT"')
    ws_prof.add_dropdown("B10", '"MSME_20,Corp_25,Graduated_OSD,Graduated_Itemized,8%_Flat"')

    # 2. Sales_Ledger (A1:O22)
    ws_sales = wb.add_sheet(
        "Sales_Ledger",
        freeze_row=1,
        col_widths={
            1: 12, 2: 11, 3: 12, 4: 22, 5: 17, 6: 13, 7: 16, 8: 13,
            9: 13, 10: 12, 11: 13, 12: 16, 13: 15, 14: 15, 15: 17,
        },
    )
    ws_sales.set_row_height(1, 28)
    ws_sales.set_row(
        1,
        [
            "Date", "Month_Key [Auto]", "Invoice_No", "Customer_Name", "Customer_TIN",
            "Sale_Type", "Gross_Amount", "Account_Code", "CWT_Rate_2307", "Has_2307_PDF",
            "Payment_Status", "Net_Sales_Ex_VAT [Auto]", "Output_VAT [Auto]",
            "CWT_2307_Amount [Auto]", "Net_Receivable_Cash [Auto]",
        ],
        style=STYLE_HEADER,
    )
    # Row 2: Bayview Tx 1
    ws_sales.set_cell(2, 1, "2026-01-15", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 2, "2026-01", STYLE_AUTO_TEXT, 'IF(A2="","",LEFT(A2,7))')
    ws_sales.set_cell(2, 3, "SI-0001", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 4, "Metro Retail Co.", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 5, "123-456-789-000", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 6, "VATable", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 7, 1120000, STYLE_INPUT_CURR)
    ws_sales.set_cell(2, 8, "4010", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 9, 0.01, STYLE_INPUT_PCT)
    ws_sales.set_cell(2, 10, "Yes", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 11, "Paid_Cash", STYLE_INPUT_TEXT)
    ws_sales.set_cell(2, 12, 1000000, STYLE_AUTO_CURR, 'IF(G2="","",IF(F2="VATable",ROUND(G2/(1+Client_Profile!$B$11),2),G2))')
    ws_sales.set_cell(2, 13, 120000, STYLE_AUTO_CURR, 'IF(G2="","",IF(F2="VATable",ROUND(G2-L2,2),0))')
    ws_sales.set_cell(2, 14, 10000, STYLE_AUTO_CURR, 'IF(G2="","",ROUND(L2*I2,2))')
    ws_sales.set_cell(2, 15, 1110000, STYLE_AUTO_CURR, 'IF(G2="","",ROUND(G2-N2,2))')

    for r in range(3, 22):
        for c in (1, 3, 4, 5, 6, 8, 10, 11):
            ws_sales.set_cell(r, c, "", STYLE_INPUT_TEXT)
        ws_sales.set_cell(r, 7, "", STYLE_INPUT_CURR)
        ws_sales.set_cell(r, 9, "", STYLE_INPUT_PCT)
        ws_sales.set_cell(r, 2, "", STYLE_AUTO_TEXT, f'IF(A{r}="","",LEFT(A{r},7))')
        ws_sales.set_cell(r, 12, "", STYLE_AUTO_CURR, f'IF(G{r}="","",IF(F{r}="VATable",ROUND(G{r}/(1+Client_Profile!$B$11),2),G{r}))')
        ws_sales.set_cell(r, 13, "", STYLE_AUTO_CURR, f'IF(G{r}="","",IF(F{r}="VATable",ROUND(G{r}-L{r},2),0))')
        ws_sales.set_cell(r, 14, "", STYLE_AUTO_CURR, f'IF(G{r}="","",ROUND(L{r}*I{r},2))')
        ws_sales.set_cell(r, 15, "", STYLE_AUTO_CURR, f'IF(G{r}="","",ROUND(G{r}-N{r},2))')

    ws_sales.set_cell(22, 1, "TOTAL", STYLE_TOTAL_LABEL)
    for c in (2, 3, 4, 5, 6, 8, 9, 10, 11):
        ws_sales.set_cell(22, c, "", STYLE_TOTAL_LABEL)
    ws_sales.set_cell(22, 7, 1120000, STYLE_TOTAL_CURR, "SUM(G2:G21)")
    ws_sales.set_cell(22, 12, 1000000, STYLE_TOTAL_CURR, "SUM(L2:L21)")
    ws_sales.set_cell(22, 13, 120000, STYLE_TOTAL_CURR, "SUM(M2:M21)")
    ws_sales.set_cell(22, 14, 10000, STYLE_TOTAL_CURR, "SUM(N2:N21)")
    ws_sales.set_cell(22, 15, 1110000, STYLE_TOTAL_CURR, "SUM(O2:O21)")
    ws_sales.add_dropdown("F2:F21", '"VATable,Zero-Rated,VAT-Exempt,Non-VAT"')
    ws_sales.add_dropdown("H2:H21", "Lookup_Rules!$G$2:$G$32")
    ws_sales.add_dropdown("J2:J21", '"Yes,No"')
    ws_sales.add_dropdown("K2:K21", '"Paid_Cash,AR_Open"')

    # 3. Purchases_Expenses (A1:R22)
    ws_pur = wb.add_sheet(
        "Purchases_Expenses",
        freeze_row=1,
        col_widths={
            1: 12, 2: 11, 3: 13, 4: 26, 5: 17, 6: 13, 7: 14, 8: 15, 9: 12,
            10: 11, 11: 13, 12: 13, 13: 28, 14: 16, 15: 15, 16: 11, 17: 14, 18: 17,
        },
    )
    ws_pur.set_row_height(1, 28)
    ws_pur.set_row(
        1,
        [
            "Date", "Month_Key [Auto]", "Bill_or_Inv_No", "Vendor_Name", "Vendor_TIN",
            "VAT_Invoice_Valid", "Purchase_Category", "Gross_Amount", "Account_Code",
            "ATC_Code", "Form_2307_Issued", "Payment_Status", "Receipt_Drive_Link",
            "Net_Expense_Ex_VAT [Auto]", "Valid_Input_VAT [Auto]", "EWT_Rate [Auto]",
            "EWT_Amount [Auto]", "Net_Payable_Vendor [Auto]",
        ],
        style=STYLE_HEADER,
    )
    purchases = [
        (2, "2026-01-20", "2026-01", "INV-881", "Pacific Supply Corp.", "234-567-890-000", "Yes", "Goods", 560000, "5010", "WC158", "Yes", "Paid_Cash", "https://drive.example.com/inv-881", 500000, 60000, 0.01, 5000, 555000),
        (3, "2026-02-01", "2026-02", "RENT-Q1", "Makati Commercial Lessor Inc.", "345-678-901-000", "Yes", "Services", 112000, "6020", "WC100", "Yes", "Paid_Cash", "https://drive.example.com/rent-q1", 100000, 12000, 0.05, 5000, 107000),
        (4, "2026-02-18", "2026-02", "OR-404", "Bayside Grill (Non-VAT)", "456-789-012-000", "No", "Non-VAT", 20000, "6040", "NONE", "No", "Paid_Cash", "https://drive.example.com/or-404", 20000, 0, 0.0, 0, 20000),
    ]
    for (r, dt, mk, inv, vendor, vtin, vinv, cat, gross, acct, atc, f2307, pstat, link, net, vat, rate, ewt, netpay) in purchases:
        ws_pur.set_cell(r, 1, dt, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 2, mk, STYLE_AUTO_TEXT, f'IF(A{r}="","",LEFT(A{r},7))')
        ws_pur.set_cell(r, 3, inv, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 4, vendor, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 5, vtin, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 6, vinv, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 7, cat, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 8, gross, STYLE_INPUT_CURR)
        ws_pur.set_cell(r, 9, acct, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 10, atc, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 11, f2307, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 12, pstat, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 13, link, STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 14, net, STYLE_AUTO_CURR, f'IF(H{r}="","",IF(F{r}="Yes",ROUND(H{r}/(1+Client_Profile!$B$11),2),H{r}))')
        ws_pur.set_cell(r, 15, vat, STYLE_AUTO_CURR, f'IF(H{r}="","",IF(F{r}="Yes",ROUND(H{r}-N{r},2),0))')
        ws_pur.set_cell(r, 16, rate, STYLE_AUTO_PCT, f'IF(J{r}="","",IFERROR(VLOOKUP(J{r},Lookup_Rules!$A$2:$E$14,4,FALSE),0))')
        ws_pur.set_cell(r, 17, ewt, STYLE_AUTO_CURR, f'IF(H{r}="","",ROUND(N{r}*P{r},2))')
        ws_pur.set_cell(r, 18, netpay, STYLE_AUTO_CURR, f'IF(H{r}="","",ROUND(H{r}-Q{r},2))')

    for r in range(5, 22):
        for c in (1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13):
            ws_pur.set_cell(r, c, "", STYLE_INPUT_TEXT)
        ws_pur.set_cell(r, 8, "", STYLE_INPUT_CURR)
        ws_pur.set_cell(r, 2, "", STYLE_AUTO_TEXT, f'IF(A{r}="","",LEFT(A{r},7))')
        ws_pur.set_cell(r, 14, "", STYLE_AUTO_CURR, f'IF(H{r}="","",IF(F{r}="Yes",ROUND(H{r}/(1+Client_Profile!$B$11),2),H{r}))')
        ws_pur.set_cell(r, 15, "", STYLE_AUTO_CURR, f'IF(H{r}="","",IF(F{r}="Yes",ROUND(H{r}-N{r},2),0))')
        ws_pur.set_cell(r, 16, "", STYLE_AUTO_PCT, f'IF(J{r}="","",IFERROR(VLOOKUP(J{r},Lookup_Rules!$A$2:$E$14,4,FALSE),0))')
        ws_pur.set_cell(r, 17, "", STYLE_AUTO_CURR, f'IF(H{r}="","",ROUND(N{r}*P{r},2))')
        ws_pur.set_cell(r, 18, "", STYLE_AUTO_CURR, f'IF(H{r}="","",ROUND(H{r}-Q{r},2))')

    ws_pur.set_cell(22, 1, "TOTAL", STYLE_TOTAL_LABEL)
    for c in (2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 16):
        ws_pur.set_cell(22, c, "", STYLE_TOTAL_LABEL)
    ws_pur.set_cell(22, 8, 692000, STYLE_TOTAL_CURR, "SUM(H2:H21)")
    ws_pur.set_cell(22, 14, 620000, STYLE_TOTAL_CURR, "SUM(N2:N21)")
    ws_pur.set_cell(22, 15, 72000, STYLE_TOTAL_CURR, "SUM(O2:O21)")
    ws_pur.set_cell(22, 17, 10000, STYLE_TOTAL_CURR, "SUM(Q2:Q21)")
    ws_pur.set_cell(22, 18, 682000, STYLE_TOTAL_CURR, "SUM(R2:R21)")
    ws_pur.add_dropdown("F2:F21", '"Yes,No"')
    ws_pur.add_dropdown("G2:G21", '"Goods,Services,Capital_Goods,Non-VAT"')
    ws_pur.add_dropdown("I2:I21", "Lookup_Rules!$G$2:$G$32")
    ws_pur.add_dropdown("J2:J21", "Lookup_Rules!$A$2:$A$14")
    ws_pur.add_dropdown("K2:K21", '"Yes,No"')
    ws_pur.add_dropdown("L2:L21", '"Paid_Cash,AP_Open"')

    # 4. Payroll_Comp (A1:K16)
    ws_pay = wb.add_sheet(
        "Payroll_Comp",
        freeze_row=1,
        col_widths={1: 14, 2: 24, 3: 17, 4: 16, 5: 15, 6: 16, 7: 15, 8: 16, 9: 15, 10: 15, 11: 13},
    )
    ws_pay.set_row_height(1, 28)
    ws_pay.set_row(
        1,
        [
            "Pay_Month", "Employee_Name", "Employee_TIN", "Gross_Comp",
            "Non_Taxable", "EE_Statutory", "ER_Statutory", "Taxable_Comp [Auto]",
            "Tax_Withheld_1601C", "Net_Pay [Auto]", "Paid_Status",
        ],
        style=STYLE_HEADER,
    )
    payroll_rows = [
        (2, "2026-01", "Bayview Staff Pool - Jan", "501-100-200-000", 60000, 0, 2600, 3300, 57400, 4000, 53400, "Paid_Cash"),
        (3, "2026-02", "Bayview Staff Pool - Feb", "501-100-200-000", 60000, 0, 2700, 3300, 57300, 4000, 53300, "Paid_Cash"),
        (4, "2026-03", "Bayview Staff Pool - Mar", "501-100-200-000", 60000, 0, 2700, 3400, 57300, 4000, 53300, "Paid_Cash"),
    ]
    for (r, mk, emp, tin, gross, nontax, ee, er, taxable, wtax, netpay, pstat) in payroll_rows:
        ws_pay.set_cell(r, 1, mk, STYLE_INPUT_TEXT)
        ws_pay.set_cell(r, 2, emp, STYLE_INPUT_TEXT)
        ws_pay.set_cell(r, 3, tin, STYLE_INPUT_TEXT)
        ws_pay.set_cell(r, 4, gross, STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 5, nontax, STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 6, ee, STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 7, er, STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 8, taxable, STYLE_AUTO_CURR, f'IF(D{r}="","",MAX(0,D{r}-E{r}-F{r}))')
        ws_pay.set_cell(r, 9, wtax, STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 10, netpay, STYLE_AUTO_CURR, f'IF(D{r}="","",ROUND(D{r}-F{r}-I{r},2))')
        ws_pay.set_cell(r, 11, pstat, STYLE_INPUT_TEXT)

    for r in range(5, 16):
        for c in (1, 2, 3, 11):
            ws_pay.set_cell(r, c, "", STYLE_INPUT_TEXT)
        for c in (4, 5, 6, 7, 9):
            ws_pay.set_cell(r, c, "", STYLE_INPUT_CURR)
        ws_pay.set_cell(r, 8, "", STYLE_AUTO_CURR, f'IF(D{r}="","",MAX(0,D{r}-E{r}-F{r}))')
        ws_pay.set_cell(r, 10, "", STYLE_AUTO_CURR, f'IF(D{r}="","",ROUND(D{r}-F{r}-I{r},2))')

    ws_pay.set_cell(16, 1, "TOTAL", STYLE_TOTAL_LABEL)
    ws_pay.set_cell(16, 2, "", STYLE_TOTAL_LABEL)
    ws_pay.set_cell(16, 3, "", STYLE_TOTAL_LABEL)
    ws_pay.set_cell(16, 4, 180000, STYLE_TOTAL_CURR, "SUM(D2:D15)")
    ws_pay.set_cell(16, 5, 0, STYLE_TOTAL_CURR, "SUM(E2:E15)")
    ws_pay.set_cell(16, 6, 8000, STYLE_TOTAL_CURR, "SUM(F2:F15)")
    ws_pay.set_cell(16, 7, 10000, STYLE_TOTAL_CURR, "SUM(G2:G15)")
    ws_pay.set_cell(16, 8, 172000, STYLE_TOTAL_CURR, "SUM(H2:H15)")
    ws_pay.set_cell(16, 9, 12000, STYLE_TOTAL_CURR, "SUM(I2:I15)")
    ws_pay.set_cell(16, 10, 160000, STYLE_TOTAL_CURR, "SUM(J2:J15)")
    ws_pay.set_cell(16, 11, "", STYLE_TOTAL_LABEL)
    ws_pay.add_dropdown("K2:K15", '"Paid_Cash,Payable"')

    # 5. Final_WT_Ledger (A1:J12)
    ws_fwt = wb.add_sheet(
        "Final_WT_Ledger",
        freeze_row=1,
        col_widths={1: 12, 2: 12, 3: 26, 4: 17, 5: 16, 6: 11, 7: 15, 8: 12, 9: 15, 10: 15},
    )
    ws_fwt.set_row_height(1, 28)
    ws_fwt.set_row(
        1,
        [
            "Date", "Month_Key [Auto]", "Payee_Name", "Payee_TIN", "Income_Type",
            "ATC_Code", "Gross_Amount", "FWT_Rate [Auto]", "FWT_Amount [Auto]", "Net_Paid [Auto]",
        ],
        style=STYLE_HEADER,
    )
    ws_fwt.set_cell(2, 1, "2026-03-25", STYLE_INPUT_TEXT)
    ws_fwt.set_cell(2, 2, "2026-03", STYLE_AUTO_TEXT, 'IF(A2="","",LEFT(A2,7))')
    ws_fwt.set_cell(2, 3, "Rafael Cruz (Shareholder)", STYLE_INPUT_TEXT)
    ws_fwt.set_cell(2, 4, "601-222-333-000", STYLE_INPUT_TEXT)
    ws_fwt.set_cell(2, 5, "Cash_Dividend", STYLE_INPUT_TEXT)
    ws_fwt.set_cell(2, 6, "WF010", STYLE_INPUT_TEXT)
    ws_fwt.set_cell(2, 7, 50000, STYLE_INPUT_CURR)
    ws_fwt.set_cell(2, 8, 0.10, STYLE_AUTO_PCT, 'IF(F2="","",IFERROR(VLOOKUP(F2,Lookup_Rules!$A$2:$E$14,4,FALSE),0))')
    ws_fwt.set_cell(2, 9, 5000, STYLE_AUTO_CURR, 'IF(G2="","",ROUND(G2*H2,2))')
    ws_fwt.set_cell(2, 10, 45000, STYLE_AUTO_CURR, 'IF(G2="","",ROUND(G2-I2,2))')

    for r in range(3, 12):
        for c in (1, 3, 4, 5, 6):
            ws_fwt.set_cell(r, c, "", STYLE_INPUT_TEXT)
        ws_fwt.set_cell(r, 7, "", STYLE_INPUT_CURR)
        ws_fwt.set_cell(r, 2, "", STYLE_AUTO_TEXT, f'IF(A{r}="","",LEFT(A{r},7))')
        ws_fwt.set_cell(r, 8, "", STYLE_AUTO_PCT, f'IF(F{r}="","",IFERROR(VLOOKUP(F{r},Lookup_Rules!$A$2:$E$14,4,FALSE),0))')
        ws_fwt.set_cell(r, 9, "", STYLE_AUTO_CURR, f'IF(G{r}="","",ROUND(G{r}*H{r},2))')
        ws_fwt.set_cell(r, 10, "", STYLE_AUTO_CURR, f'IF(G{r}="","",ROUND(G{r}-I{r},2))')

    ws_fwt.set_cell(12, 1, "TOTAL", STYLE_TOTAL_LABEL)
    for c in (2, 3, 4, 5, 6, 8):
        ws_fwt.set_cell(12, c, "", STYLE_TOTAL_LABEL)
    ws_fwt.set_cell(12, 7, 50000, STYLE_TOTAL_CURR, "SUM(G2:G11)")
    ws_fwt.set_cell(12, 9, 5000, STYLE_TOTAL_CURR, "SUM(I2:I11)")
    ws_fwt.set_cell(12, 10, 45000, STYLE_TOTAL_CURR, "SUM(J2:J11)")
    ws_fwt.add_dropdown("E2:E11", '"Cash_Dividend,Royalty,Interest"')
    ws_fwt.add_dropdown("F2:F11", "Lookup_Rules!$A$2:$A$14")

    # 6. Opening_TB_Adjustments (A1:H22)
    ws_adj = wb.add_sheet(
        "Opening_TB_Adjustments",
        freeze_row=1,
        col_widths={1: 12, 2: 12, 3: 18, 4: 13, 5: 28, 6: 16, 7: 16, 8: 28},
    )
    ws_adj.set_row_height(1, 26)
    ws_adj.set_row(
        1,
        ["Entry_Date", "Period_Key", "Entry_Type", "Account_Code", "Account_Name [Auto]", "Debit", "Credit", "Memo"],
        style=STYLE_HEADER,
    )
    adj_rows = [
        (2, "2026-01-01", "2026-Q1", "Opening_Balance", "1010", "Cash in Bank", 1000000, 0, "Jan 1 opening cash"),
        (3, "2026-01-01", "2026-Q1", "Opening_Balance", "1510", "Office Equipment", 240000, 0, "5-yr straight line (PHP 12k/qtr)"),
        (4, "2026-01-01", "2026-Q1", "Opening_Balance", "3010", "Share Capital", 0, 1000000, "Issued share capital"),
        (5, "2026-01-01", "2026-Q1", "Opening_Balance", "3020", "Retained Earnings", 0, 240000, "Beginning retained earnings"),
        (6, "2026-03-31", "2026-Q1", "Depreciation", "6050", "Depreciation Expense", 12000, 0, "Q1 depreciation (240k / 5 / 4)"),
        (7, "2026-03-31", "2026-Q1", "Depreciation", "1520", "Accumulated Depreciation", 0, 12000, "Q1 accumulated depreciation"),
    ]
    for (r, dt, pk, etype, acct, aname, dr, cr, memo) in adj_rows:
        ws_adj.set_cell(r, 1, dt, STYLE_INPUT_TEXT)
        ws_adj.set_cell(r, 2, pk, STYLE_INPUT_TEXT)
        ws_adj.set_cell(r, 3, etype, STYLE_INPUT_TEXT)
        ws_adj.set_cell(r, 4, acct, STYLE_INPUT_TEXT)
        ws_adj.set_cell(r, 5, aname, STYLE_AUTO_TEXT, f'IF(D{r}="","",IFERROR(VLOOKUP(D{r},Lookup_Rules!$G$2:$L$32,2,FALSE),"Unknown"))')
        ws_adj.set_cell(r, 6, dr, STYLE_INPUT_CURR)
        ws_adj.set_cell(r, 7, cr, STYLE_INPUT_CURR)
        ws_adj.set_cell(r, 8, memo, STYLE_INPUT_TEXT)
    for r in range(8, 22):
        for c in (1, 2, 3, 4, 8):
            ws_adj.set_cell(r, c, "", STYLE_INPUT_TEXT)
        ws_adj.set_cell(r, 5, "", STYLE_AUTO_TEXT, f'IF(D{r}="","",IFERROR(VLOOKUP(D{r},Lookup_Rules!$G$2:$L$32,2,FALSE),"Unknown"))')
        ws_adj.set_cell(r, 6, "", STYLE_INPUT_CURR)
        ws_adj.set_cell(r, 7, "", STYLE_INPUT_CURR)
    ws_adj.set_cell(22, 1, "TOTAL", STYLE_TOTAL_LABEL)
    for c in (2, 3, 4, 5):
        ws_adj.set_cell(22, c, "", STYLE_TOTAL_LABEL)
    ws_adj.set_cell(22, 6, 1252000, STYLE_TOTAL_CURR, "SUM(F2:F21)")
    ws_adj.set_cell(22, 7, 1252000, STYLE_TOTAL_CURR, "SUM(G2:G21)")
    ws_adj.set_cell(22, 8, "BALANCED", STYLE_OK_BADGE, 'IF(ROUND(F22-G22,2)=0,"BALANCED","OUT OF BALANCE")')
    ws_adj.add_dropdown("C2:C21", '"Opening_Balance,Depreciation,Accrual,Tax_Payment,Inventory_Adj"')
    ws_adj.add_dropdown("D2:D21", "Lookup_Rules!$G$2:$G$32")

    # 7. Period_Status (A1:G10)
    ws_stat = wb.add_sheet(
        "Period_Status",
        freeze_row=1,
        col_widths={1: 12, 2: 12, 3: 16, 4: 18, 5: 24, 6: 22, 7: 34},
    )
    ws_stat.set_row_height(1, 26)
    ws_stat.set_row(
        1,
        ["Period", "Period_Type", "Bank_Reconciled", "Status", "Closed_By", "Partner_Approved_At", "Output_Pack_Drive_URL"],
        style=STYLE_HEADER,
    )
    status_rows = [
        ("2026-01", "month", "Yes", "Locked_Filed", "bookkeeper1@example.com", "2026-02-05T14:20:00+08:00", "https://drive.example.com/bayview-2026-01"),
        ("2026-02", "month", "Yes", "Locked_Filed", "bookkeeper1@example.com", "2026-03-04T16:10:00+08:00", "https://drive.example.com/bayview-2026-02"),
        ("2026-03", "month", "Yes", "Ready_for_Close", "bookkeeper1@example.com", "", ""),
        ("2026-Q1", "quarter", "Yes", "Ready_for_Close", "bookkeeper1@example.com", "", ""),
        ("2026-Q2", "quarter", "No", "Open", "", "", ""),
        ("2026-Q3", "quarter", "No", "Open", "", "", ""),
        ("2026-Q4", "quarter", "No", "Open", "", "", ""),
        ("2026-FY", "year", "No", "Open", "", "", ""),
    ]
    for idx, vals in enumerate(status_rows, start=2):
        ws_stat.set_row(idx, list(vals), style=STYLE_INPUT_TEXT)
    ws_stat.add_dropdown("B2:B9", '"month,quarter,year"')
    ws_stat.add_dropdown("C2:C9", '"Yes,No"')
    ws_stat.add_dropdown("D2:D9", '"Open,Ready_for_Close,Draft_Generated,Locked_Filed"')

    # 8. Auto_BIR_Summary (100% live formulas from Tabs 1-6)
    ws_bir = wb.add_sheet("Auto_BIR_Summary", freeze_row=1, col_widths={1: 38, 2: 18, 3: 34})
    ws_bir.set_row_height(1, 26)
    ws_bir.set_row(1, ["BIR Form / Line Item (Bayview Q1 2026)", "Amount (PHP)", "Source / Rule Note"], style=STYLE_HEADER)

    bir_items = [
        # (row, is_banner, label, value, formula, style, note)
        (2, True, "BIR Form 1601-C - Withholding Tax on Compensation", None, None, STYLE_BANNER, ""),
        (3, False, "Gross Compensation (Q1)", 180000, "Payroll_Comp!D16", STYLE_AUTO_CURR, "Sum of Jan-Mar gross payroll"),
        (4, False, "Taxable Compensation (Q1)", 172000, "Payroll_Comp!H16", STYLE_AUTO_CURR, "Gross less non-taxable & EE statutory"),
        (5, False, "Withholding Tax Payable (1601-C)", 12000, "Payroll_Comp!I16", STYLE_TOTAL_CURR, "Ties to BS account 2130"),

        (7, True, "BIR Form 1601-EQ / 0619-E - Expanded Withholding Tax", None, None, STYLE_BANNER, ""),
        (8, False, "ATC WC158 (1% Corp Goods)", 5000, 'SUMIF(Purchases_Expenses!J2:J21,"WC158",Purchases_Expenses!Q2:Q21)', STYLE_AUTO_CURR, "Pacific Supply Corp. INV-881"),
        (9, False, "ATC WC100 (5% Corp Rental)", 5000, 'SUMIF(Purchases_Expenses!J2:J21,"WC100",Purchases_Expenses!Q2:Q21)', STYLE_AUTO_CURR, "Makati Commercial Lessor RENT-Q1"),
        (10, False, "Other ATC Codes", 0, "Purchases_Expenses!Q22-B8-B9", STYLE_AUTO_CURR, "All remaining EWT lines"),
        (11, False, "Total EWT Payable (1601-EQ)", 10000, "Purchases_Expenses!Q22", STYLE_TOTAL_CURR, "Ties to BS account 2120"),

        (13, True, "BIR Form 1601-FQ / 0619-F - Final Withholding Tax", None, None, STYLE_BANNER, ""),
        (14, False, "Gross Amount Subject to Final WT", 50000, "Final_WT_Ledger!G12", STYLE_AUTO_CURR, "Cash dividend declared (WF010)"),
        (15, False, "Total Final WT Payable (1601-FQ)", 5000, "Final_WT_Ledger!I12", STYLE_TOTAL_CURR, "Ties to BS account 2150"),

        (17, True, "BIR Form 2550Q / 2551Q - VAT or Percentage Tax", None, None, STYLE_BANNER, ""),
        (18, False, "VATable Sales (Ex-VAT)", 1000000, 'SUMIF(Sales_Ledger!F2:F21,"VATable",Sales_Ledger!L2:L21)', STYLE_AUTO_CURR, "Ties to IS Sales Revenue (4010)"),
        (19, False, "Output VAT (12%)", 120000, "Sales_Ledger!M22", STYLE_AUTO_CURR, "EOPT Act accrual basis"),
        (20, False, "Less: Valid Input VAT (12%)", 72000, "Purchases_Expenses!O22", STYLE_AUTO_CURR, "Non-VAT receipts excluded (PHP 0)"),
        (21, False, "Less: Prior Excess Input VAT Carryover", 0, "Client_Profile!B15", STYLE_AUTO_CURR, "From prior quarter 2550Q"),
        (22, False, "Net VAT Payable (2550Q)", 48000, "MAX(0,B19-B20-B21)", STYLE_TOTAL_CURR, "Ties to BS account 2160"),
        (23, False, "Excess Input VAT Carryover (Asset)", 0, "MAX(0,B20+B21-B19)", STYLE_AUTO_CURR, "Rolls into next quarter if > 0"),
        (24, False, "Non-VAT 3% Percentage Tax (2551Q)", 0, 'IF(Client_Profile!B9="Non-VAT",ROUND(Sales_Ledger!L22*0.03,2),0)', STYLE_AUTO_CURR, "Applies only if VAT_Status = Non-VAT"),

        (26, True, "BIR Form 1702Q - Corporate Income Tax (CREATE Act)", None, None, STYLE_BANNER, ""),
        (27, False, "Sales Revenue", 1000000, "Sales_Ledger!L22", STYLE_AUTO_CURR, "Account 4010"),
        (28, False, "Less: Cost of Goods Sold (5010)", 500000, 'SUMIF(Purchases_Expenses!I2:I21,"5010",Purchases_Expenses!N2:N21)', STYLE_AUTO_CURR, "Account 5010"),
        (29, False, "Gross Profit", 500000, "B27-B28", STYLE_AUTO_CURR, "MCIT base (2%)"),
        (30, False, "Less: Book Operating Expenses (6010-6050)", 322000, 'Payroll_Comp!D16+Payroll_Comp!G16+SUMIF(Purchases_Expenses!I2:I21,"6020",Purchases_Expenses!N2:N21)+SUMIF(Purchases_Expenses!I2:I21,"6040",Purchases_Expenses!N2:N21)+SUMIF(Opening_TB_Adjustments!D2:D21,"6050",Opening_TB_Adjustments!F2:F21)', STYLE_AUTO_CURR, "Salaries, Rent, ER Stat, EAR, Dep"),
        (31, False, "Book Net Income Before Tax", 178000, "B29-B30", STYLE_AUTO_CURR, "Ties to Income Statement"),
        (32, False, "Recorded EAR Expense (6040)", 20000, 'SUMIF(Purchases_Expenses!I2:I21,"6040",Purchases_Expenses!N2:N21)', STYLE_AUTO_CURR, "OR-404 Non-VAT client meal"),
        (33, False, "Allowable EAR Cap (RR 10-2002)", 5000, "ROUND(B27*Client_Profile!B14,2)", STYLE_AUTO_CURR, "0.5% Goods / 1.0% Services"),
        (34, False, "Add Back: Disallowed EAR", 15000, "MAX(0,B32-B33)", STYLE_AUTO_CURR, "Permanent book-to-tax difference"),
        (35, False, "Net Taxable Income", 193000, "B31+B34", STYLE_AUTO_CURR, "RCIT base"),
        (36, False, "RCIT (20% MSME)", 38600, "ROUND(MAX(0,B35)*Client_Profile!B12,2)", STYLE_AUTO_CURR, "Regular Corporate Income Tax"),
        (37, False, "MCIT (2% Gross Profit)", 10000, "ROUND(MAX(0,B29)*Client_Profile!B13,2)", STYLE_AUTO_CURR, "Minimum Corporate Income Tax"),
        (38, False, "Income Tax Due (Higher of RCIT / MCIT)", 38600, "MAX(B36,B37)", STYLE_AUTO_CURR, "Ties to IS Income Tax Expense (6090)"),
        (39, False, "Less: Creditable Withholding Tax (2307)", 10000, "Sales_Ledger!N22", STYLE_AUTO_CURR, "Form 2307 from Metro Retail Co."),
        (40, False, "Less: Prior Quarter Tax Credits", 0, "Client_Profile!B16", STYLE_AUTO_CURR, "Carryover credits"),
        (41, False, "Net Income Tax Payable (1702Q)", 28600, "MAX(0,B38-B39-B40)", STYLE_TOTAL_CURR, "Ties to BS account 2170"),
    ]
    for r, is_banner, label, val, formula, st, note in bir_items:
        if is_banner:
            ws_bir.set_cell(r, 1, label, STYLE_BANNER)
            ws_bir.set_cell(r, 2, "", STYLE_BANNER)
            ws_bir.set_cell(r, 3, "", STYLE_BANNER)
            ws_bir.merge(f"A{r}:C{r}")
            ws_bir.set_row_height(r, 22)
        else:
            lbl_st = STYLE_TOTAL_LABEL if st == STYLE_TOTAL_CURR else STYLE_DEFAULT
            ws_bir.set_cell(r, 1, label, lbl_st)
            ws_bir.set_cell(r, 2, val, st, formula)
            ws_bir.set_cell(r, 3, note, lbl_st)

    # 9. Auto_TB_and_FS (Adjusted TB + 4 Statements + BIR-to-FS Tie-Out)
    ws_fs = wb.add_sheet(
        "Auto_TB_and_FS",
        freeze_row=1,
        col_widths={1: 16, 2: 34, 3: 18, 4: 18, 5: 22},
    )
    ws_fs.set_row_height(1, 26)
    ws_fs.set_row(1, ["Code / Ref", "Account / Statement Line", "Debit / Amount", "Credit / Check", "FS Bucket / Status"], style=STYLE_HEADER)

    # Section 1: Adjusted Trial Balance (rows 2..22)
    ws_fs.set_cell(2, 1, "1. Adjusted Trial Balance (March 31, 2026)", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(2, c, "", STYLE_BANNER)
    ws_fs.merge("A2:E2")
    ws_fs.set_row_height(2, 22)

    tb_rows = [
        (3, "1010", "Cash in Bank", 1223000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"1010",Opening_TB_Adjustments!F2:F21)+Sales_Ledger!O22-Purchases_Expenses!R22-Payroll_Comp!J16-Final_WT_Ledger!J12', 0, None, "BS - Current Asset"),
        (4, "1510", "Office Equipment", 240000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"1510",Opening_TB_Adjustments!F2:F21)', 0, None, "BS - Non-Current Asset"),
        (5, "1520", "Accumulated Depreciation", 0, None, 12000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"1520",Opening_TB_Adjustments!G2:G21)', "BS - Contra-Asset"),
        (6, "2120", "EWT Payable (1601-EQ)", 0, None, 10000, "Purchases_Expenses!Q22", "BS - Liability"),
        (7, "2130", "Comp WT Payable (1601-C)", 0, None, 12000, "Payroll_Comp!I16", "BS - Liability"),
        (8, "2140", "SSS / PhilHealth / Pag-IBIG Payable", 0, None, 18000, "Payroll_Comp!F16+Payroll_Comp!G16", "BS - Liability"),
        (9, "2150", "Final WT Payable (1601-FQ)", 0, None, 5000, "Final_WT_Ledger!I12", "BS - Liability"),
        (10, "2160", "VAT Payable (2550Q)", 0, None, 48000, "Auto_BIR_Summary!B22", "BS - Liability"),
        (11, "2170", "Income Tax Payable (1702Q)", 0, None, 28600, "Auto_BIR_Summary!B41", "BS - Liability"),
        (12, "3010", "Share Capital", 0, None, 1000000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"3010",Opening_TB_Adjustments!G2:G21)', "BS - Equity"),
        (13, "3020", "Retained Earnings (pre-close)", 0, None, 190000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"3020",Opening_TB_Adjustments!G2:G21)-Final_WT_Ledger!G12', "Equity Statement"),
        (14, "4010", "Sales Revenue - Goods", 0, None, 1000000, "Sales_Ledger!L22", "IS - Revenue"),
        (15, "5010", "Cost of Goods Sold", 500000, 'SUMIF(Purchases_Expenses!I2:I21,"5010",Purchases_Expenses!N2:N21)', 0, None, "IS - COGS"),
        (16, "6010", "Salaries & Wages Expense", 180000, "Payroll_Comp!D16", 0, None, "IS - OpEx"),
        (17, "6020", "Rent Expense", 100000, 'SUMIF(Purchases_Expenses!I2:I21,"6020",Purchases_Expenses!N2:N21)', 0, None, "IS - OpEx"),
        (18, "6030", "Employer Statutory Benefits", 10000, "Payroll_Comp!G16", 0, None, "IS - OpEx"),
        (19, "6040", "Representation & Entertainment (EAR)", 20000, 'SUMIF(Purchases_Expenses!I2:I21,"6040",Purchases_Expenses!N2:N21)', 0, None, "IS - OpEx"),
        (20, "6050", "Depreciation Expense", 12000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"6050",Opening_TB_Adjustments!F2:F21)', 0, None, "IS - OpEx"),
        (21, "6090", "Income Tax Expense", 38600, "Auto_BIR_Summary!B38", 0, None, "IS - Income Tax"),
    ]
    for r, code, name, dr, dr_f, cr, cr_f, bucket in tb_rows:
        ws_fs.set_cell(r, 1, code, STYLE_DEFAULT)
        ws_fs.set_cell(r, 2, name, STYLE_DEFAULT)
        ws_fs.set_cell(r, 3, dr, STYLE_AUTO_CURR, dr_f)
        ws_fs.set_cell(r, 4, cr, STYLE_AUTO_CURR, cr_f)
        ws_fs.set_cell(r, 5, bucket, STYLE_DEFAULT)

    ws_fs.set_cell(22, 1, "TOTAL", STYLE_TOTAL_LABEL)
    ws_fs.set_cell(22, 2, "Trial Balance Check (DR = CR)", STYLE_TOTAL_LABEL)
    ws_fs.set_cell(22, 3, 2323600, STYLE_TOTAL_CURR, "SUM(C3:C21)")
    ws_fs.set_cell(22, 4, 2323600, STYLE_TOTAL_CURR, "SUM(D3:D21)")
    ws_fs.set_cell(22, 5, "BALANCED", STYLE_OK_BADGE, 'IF(ROUND(C22-D22,2)=0,"BALANCED","OUT OF BALANCE")')

    # Section 2: Statement of Comprehensive Income (rows 24..31)
    ws_fs.set_cell(24, 1, "2. Statement of Comprehensive Income (Q1 2026)", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(24, c, "", STYLE_BANNER)
    ws_fs.merge("A24:E24")
    ws_fs.set_row_height(24, 22)
    is_rows = [
        (25, "IS-1", "Sales Revenue (4010)", 1000000, "D14", STYLE_AUTO_CURR),
        (26, "IS-2", "Less: Cost of Goods Sold (5010)", 500000, "C15", STYLE_AUTO_CURR),
        (27, "IS-3", "Gross Profit", 500000, "C25-C26", STYLE_AUTO_CURR),
        (28, "IS-4", "Less: Operating Expenses (6010-6050)", 322000, "SUM(C16:C20)", STYLE_AUTO_CURR),
        (29, "IS-5", "Net Income Before Tax", 178000, "C27-C28", STYLE_AUTO_CURR),
        (30, "IS-6", "Less: Income Tax Expense (6090)", 38600, "C21", STYLE_AUTO_CURR),
        (31, "IS-7", "Net Income After Tax", 139400, "C29-C30", STYLE_TOTAL_CURR),
    ]
    for r, ref, label, val, f, st in is_rows:
        lbl_st = STYLE_TOTAL_LABEL if st == STYLE_TOTAL_CURR else STYLE_DEFAULT
        ws_fs.set_cell(r, 1, ref, lbl_st)
        ws_fs.set_cell(r, 2, label, lbl_st)
        ws_fs.set_cell(r, 3, val, st, f)
        ws_fs.set_cell(r, 4, "", lbl_st)
        ws_fs.set_cell(r, 5, "PFRS for SMEs", lbl_st)

    # Section 3: Statement of Changes in Equity (rows 33..39)
    ws_fs.set_cell(33, 1, "3. Statement of Changes in Equity (Q1 2026)", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(33, c, "", STYLE_BANNER)
    ws_fs.merge("A33:E33")
    ws_fs.set_row_height(33, 22)
    eq_rows = [
        (34, "EQ-1", "Share Capital (3010)", 1000000, "D12", STYLE_AUTO_CURR),
        (35, "EQ-2", "Beginning Retained Earnings (Jan 1)", 240000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"3020",Opening_TB_Adjustments!G2:G21)', STYLE_AUTO_CURR),
        (36, "EQ-3", "Add: Net Income After Tax", 139400, "C31", STYLE_AUTO_CURR),
        (37, "EQ-4", "Less: Cash Dividends Declared", 50000, "Final_WT_Ledger!G12", STYLE_AUTO_CURR),
        (38, "EQ-5", "Ending Retained Earnings (Mar 31)", 329400, "C35+C36-C37", STYLE_AUTO_CURR),
        (39, "EQ-6", "Total Equity", 1329400, "C34+C38", STYLE_TOTAL_CURR),
    ]
    for r, ref, label, val, f, st in eq_rows:
        lbl_st = STYLE_TOTAL_LABEL if st == STYLE_TOTAL_CURR else STYLE_DEFAULT
        ws_fs.set_cell(r, 1, ref, lbl_st)
        ws_fs.set_cell(r, 2, label, lbl_st)
        ws_fs.set_cell(r, 3, val, st, f)
        ws_fs.set_cell(r, 4, "", lbl_st)
        ws_fs.set_cell(r, 5, "PFRS for SMEs", lbl_st)

    # Section 4: Balance Sheet (rows 41..47)
    ws_fs.set_cell(41, 1, "4. Statement of Financial Position (Balance Sheet)", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(41, c, "", STYLE_BANNER)
    ws_fs.merge("A41:E41")
    ws_fs.set_row_height(41, 22)
    bs_rows = [
        (42, "BS-A1", "Cash in Bank (1010)", 1223000, "C3", STYLE_AUTO_CURR, "Asset"),
        (43, "BS-A2", "Property & Equipment, Net (1510-1520)", 228000, "C4-D5", STYLE_AUTO_CURR, "Asset"),
        (44, "BS-AT", "TOTAL ASSETS", 1451000, "C42+C43", STYLE_TOTAL_CURR, "A = L + E"),
        (45, "BS-L1", "Total Current Liabilities (2120-2170)", 121600, "SUM(D6:D11)", STYLE_AUTO_CURR, "Liability"),
        (46, "BS-E1", "Total Equity", 1329400, "C39", STYLE_AUTO_CURR, "Equity"),
        (47, "BS-LE", "TOTAL LIABILITIES & EQUITY", 1451000, "C45+C46", STYLE_TOTAL_CURR, "CHECK"),
    ]
    for r, ref, label, val, f, st, note in bs_rows:
        lbl_st = STYLE_TOTAL_LABEL if st == STYLE_TOTAL_CURR else STYLE_DEFAULT
        ws_fs.set_cell(r, 1, ref, lbl_st)
        ws_fs.set_cell(r, 2, label, lbl_st)
        ws_fs.set_cell(r, 3, val, st, f)
        if r == 47:
            ws_fs.set_cell(r, 4, 0, STYLE_TOTAL_CURR, "ROUND(C44-C47,2)")
            ws_fs.set_cell(r, 5, "BALANCED", STYLE_OK_BADGE, 'IF(ROUND(C44-C47,2)=0,"BALANCED","OUT OF BALANCE")')
        else:
            ws_fs.set_cell(r, 4, "", lbl_st)
            ws_fs.set_cell(r, 5, note, lbl_st)

    # Section 5: Statement of Cash Flows (rows 49..56)
    ws_fs.set_cell(49, 1, "5. Statement of Cash Flows - Indirect Method (Q1 2026)", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(49, c, "", STYLE_BANNER)
    ws_fs.merge("A49:E49")
    ws_fs.set_row_height(49, 22)
    cf_rows = [
        (50, "CF-1", "Net Income After Tax", 139400, "C31", STYLE_AUTO_CURR, "Operating"),
        (51, "CF-2", "Add: Non-Cash Depreciation", 12000, "C20", STYLE_AUTO_CURR, "Operating"),
        (52, "CF-3", "Increase in Operating & Tax Payables", 116600, "SUM(D6:D8)+D10+D11", STYLE_AUTO_CURR, "Operating"),
        (53, "CF-4", "Cash Flow from Operating Activities", 268000, "C50+C51+C52", STYLE_AUTO_CURR, "Subtotal"),
        (54, "CF-5", "Financing: Net Cash Dividends Paid", -45000, "-Final_WT_Ledger!J12", STYLE_AUTO_CURR, "Financing"),
        (55, "CF-6", "Beginning Cash Balance (Jan 1)", 1000000, 'SUMIF(Opening_TB_Adjustments!D2:D21,"1010",Opening_TB_Adjustments!F2:F21)', STYLE_AUTO_CURR, "Opening"),
        (56, "CF-7", "Ending Cash Balance (Mar 31)", 1223000, "C53+C54+C55", STYLE_TOTAL_CURR, "CHECK"),
    ]
    for r, ref, label, val, f, st, note in cf_rows:
        lbl_st = STYLE_TOTAL_LABEL if st == STYLE_TOTAL_CURR else STYLE_DEFAULT
        ws_fs.set_cell(r, 1, ref, lbl_st)
        ws_fs.set_cell(r, 2, label, lbl_st)
        ws_fs.set_cell(r, 3, val, st, f)
        if r == 56:
            ws_fs.set_cell(r, 4, 0, STYLE_TOTAL_CURR, "ROUND(C56-C42,2)")
            ws_fs.set_cell(r, 5, "TIED", STYLE_OK_BADGE, 'IF(ROUND(C56-C42,2)=0,"TIED","MISMATCH")')
        else:
            ws_fs.set_cell(r, 4, "", lbl_st)
            ws_fs.set_cell(r, 5, note, lbl_st)

    # Section 6: Cross-Form BIR-to-FS Tie-Out (rows 58..64)
    ws_fs.set_cell(58, 1, "6. Cross-Form BIR-to-FS Tie-Out", STYLE_BANNER)
    for c in range(2, 6):
        ws_fs.set_cell(58, c, "", STYLE_BANNER)
    ws_fs.merge("A58:E58")
    ws_fs.set_row_height(58, 22)
    tieouts = [
        (59, "1601-C", "Comp WT Payable vs BS 2130", 12000, "Auto_BIR_Summary!B5", 0, "ROUND(Auto_BIR_Summary!B5-D7,2)"),
        (60, "1601-EQ", "EWT Payable vs BS 2120", 10000, "Auto_BIR_Summary!B11", 0, "ROUND(Auto_BIR_Summary!B11-D6,2)"),
        (61, "1601-FQ", "Final WT Payable vs BS 2150", 5000, "Auto_BIR_Summary!B15", 0, "ROUND(Auto_BIR_Summary!B15-D9,2)"),
        (62, "2550Q Sales", "VATable Sales vs IS 4010", 1000000, "Auto_BIR_Summary!B18", 0, "ROUND(Auto_BIR_Summary!B18-C25,2)"),
        (63, "2550Q Pay", "VAT Payable vs BS 2160", 48000, "Auto_BIR_Summary!B22", 0, "ROUND(Auto_BIR_Summary!B22-D10,2)"),
        (64, "1702Q Pay", "Income Tax Payable vs BS 2170", 28600, "Auto_BIR_Summary!B41", 0, "ROUND(Auto_BIR_Summary!B41-D11,2)"),
    ]
    for r, ref, label, bir_val, bir_f, diff_val, diff_f in tieouts:
        ws_fs.set_cell(r, 1, ref, STYLE_DEFAULT)
        ws_fs.set_cell(r, 2, label, STYLE_DEFAULT)
        ws_fs.set_cell(r, 3, bir_val, STYLE_AUTO_CURR, bir_f)
        ws_fs.set_cell(r, 4, diff_val, STYLE_AUTO_CURR, diff_f)
        ws_fs.set_cell(r, 5, "TIED", STYLE_OK_BADGE, f'IF(D{r}=0,"TIED","MISMATCH")')

    # 10. Lookup_Rules (embedded copy of ATC_Rates + Chart_of_Accounts)
    ws_lu = wb.add_sheet(
        "Lookup_Rules",
        freeze_row=1,
        col_widths={1: 11, 2: 40, 3: 12, 4: 10, 5: 12, 6: 4, 7: 13, 8: 34, 9: 12, 10: 18, 11: 12, 12: 16},
    )
    ws_lu.set_row_height(1, 26)
    ws_lu.set_row(1, ["ATC_Code", "Description", "Payee_Type", "Rate", "BIR_Form"], start_col=1, style=STYLE_HEADER)
    ws_lu.set_row(1, ["Account_Code", "Account_Name", "FS_Statement", "FS_Group", "Normal_Balance", "Tax_Deductible"], start_col=7, style=STYLE_HEADER)

    for idx, (code, desc, ptype, rate, form) in enumerate(ATC_RATES, start=2):
        ws_lu.set_cell(idx, 1, code, STYLE_DEFAULT)
        ws_lu.set_cell(idx, 2, desc, STYLE_DEFAULT)
        ws_lu.set_cell(idx, 3, ptype, STYLE_DEFAULT)
        ws_lu.set_cell(idx, 4, rate, STYLE_PCT)
        ws_lu.set_cell(idx, 5, form, STYLE_DEFAULT)

    for idx, row_vals in enumerate(CHART_OF_ACCOUNTS, start=2):
        ws_lu.set_row(idx, list(row_vals), start_col=7, style=STYLE_DEFAULT)

    out_path = OUT_DIR / "Client_Workbook_Template_FY2026.xlsx"
    wb.save(out_path)
    return out_path


def main():
    p1 = build_firm_masterlist()
    p2 = build_client_workbook()
    print(f"Generated: {p1} ({p1.stat().st_size} bytes)")
    print(f"Generated: {p2} ({p2.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
