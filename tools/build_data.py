#!/usr/bin/env python3
"""Build data/nodes.json for the Open Pit Project NFC web app.

Reads the team workbook (tootsoo) "dahij zasav alf.xlsx", re-computes every formula shown in the app from its
input cells, and stops if a result does not match the workbook. Text is plain English.

Usage (from the nfc.web folder):
    python3 tools/build_data.py                       # workbook at ../il uurhai/tootsoo/dahij zasav alf.xlsx
    python3 tools/build_data.py path/to/workbook.xlsx
"""
import json, math, os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_calc import Workbook, Calc, fmt, money, SHEET_EN

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_WB = os.path.join(ROOT, "..", "il uurhai", "tootsoo", "dahij zasav alf.xlsx")
WB_PATH = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else DEFAULT_WB
wb = Workbook(WB_PATH)
C = Calc(wb)
v = wb.v

UG, SEL, EXC, TRK, SPD, TPR, HCO, DMP, DRG, GRW, GRC, SUM = (
    "ugugdul", "Экска сонголт", "экскаватораар ухаж ачих тооцоо", "DUMP SONGOLT", "HURDD", "HAUAL BUTEL",
    "HAUAL ZARDAL + ZARDAL", "OVOLG", "DRAGLINE", "tuslah pro", "tuslah pro zardal", "niit zardal ")

cot = lambda deg: 1 / math.tan(math.radians(deg))
def table(title, columns, rows, note=None, refs=None):
    t = {"type": "table", "title": title, "columns": columns, "rows": rows}
    if note: t["note"] = note
    if refs: t["refs"] = refs
    return t
def group(title, items, intro=None):
    g = {"group": title, "items": items}
    if intro: g["intro"] = intro
    return g
def ref(sheet, cells):
    return {"sheet": sheet, "sheetEn": SHEET_EN.get(sheet, sheet), "cell": cells}

# ---------------------------------------------------------------------------------------------------------------
# Overview: mine plan, annual volumes, total cost
# ---------------------------------------------------------------------------------------------------------------
def overview():
    I = C.inp
    calcs = []
    calcs.append(group("Annual volumes", [
        C.make("Annual coal output",
               "Q = A · h · L_f · n",
               [I("A", "Working area width (truck-shovel)", UG, "E21", "m"),
                I("h", "Coal bench height", UG, "E15", "m"),
                I("L_f", "Length of the mining front", UG, "E20", "m"),
                I("n", "Number of coal seams", UG, "E14", "")],
               C.res("Q", "Coal per year", UG, "E23", "m³/yr"),
               check=lambda d: d["A"] * d["h"] * d["L_f"] * d["n"],
               steps="{A} × {h} × {L_f} × {n}"),
        C.make("Annual coal output in tonnes",
               "Q_t = Q · γ_coal",
               [I("Q", "Coal per year", UG, "E23", "m³/yr"), I("γ_coal", "Coal density", UG, "E6", "t/m³")],
               C.res("Q_t", "Coal per year", UG, "F23", "t/yr"),
               check=lambda d: d["Q"] * d["γ_coal"], steps="{Q} × {γ_coal}"),
        C.make("Stripping by dragline (layer 3)",
               "V_d = H_3 · L_f · A_d",
               [I("H_3", "Waste layer 3 thickness", UG, "E16", "m"), I("L_f", "Front length", UG, "E20", "m"),
                I("A_d", "Working area width (dragline)", UG, "E22", "m")],
               C.res("V_d", "Dragline stripping", UG, "E24", "m³/yr"),
               check=lambda d: d["H_3"] * d["L_f"] * d["A_d"], steps="{H_3} × {L_f} × {A_d}"),
        C.make("Stripping by excavator and trucks (layers 1 and 2)",
               "V_a = A · L_f · H_1 + A · L_f · H_2",
               [I("A", "Working area width", UG, "E21", "m"), I("L_f", "Front length", UG, "E20", "m"),
                I("H_1", "Waste layer 1 thickness", UG, "E18", "m"), I("H_2", "Waste layer 2 thickness", UG, "E17", "m")],
               C.res("V_a", "Truck-shovel stripping", UG, "E27", "m³/yr"),
               check=lambda d: d["A"] * d["L_f"] * d["H_1"] + d["A"] * d["L_f"] * d["H_2"],
               steps="{A} × {L_f} × {H_1} + {A} × {L_f} × {H_2}"),
        C.make("Total stripping",
               "V = V_a + V_d",
               [I("V_a", "Truck-shovel stripping", UG, "E27", "m³/yr"), I("V_d", "Dragline stripping", UG, "E24", "m³/yr")],
               C.res("V", "Total waste per year", UG, "E28", "m³/yr"),
               check=lambda d: d["V_a"] + d["V_d"], steps="{V_a} + {V_d}"),
        C.make("Total rock moved",
               "V_tot = V + Q",
               [I("V", "Total waste", UG, "E28", "m³/yr"), I("Q", "Coal", UG, "E23", "m³/yr")],
               C.res("V_tot", "Coal and waste per year", UG, "E29", "m³/yr"),
               check=lambda d: d["V"] + d["Q"], steps="{V} + {Q}"),
        C.make("Rock moved by trucks",
               "V_truck = V_tot − V_d",
               [I("V_tot", "Coal and waste", UG, "E29", "m³/yr"), I("V_d", "Dragline stripping", UG, "E24", "m³/yr")],
               C.res("V_truck", "Hauled by truck", UG, "E30", "m³/yr"),
               check=lambda d: d["V_tot"] - d["V_d"], steps="{V_tot} − {V_d}"),
        C.make("Stripping ratio",
               "K_sr = V / Q_t",
               [I("V", "Total waste", UG, "E28", "m³/yr"), I("Q_t", "Coal", UG, "F23", "t/yr")],
               C.res("K_sr", "Waste per tonne of coal", UG, "E31", "m³/t"),
               check=lambda d: d["V"] / d["Q_t"], steps="{V} / {Q_t}",
               explain="How many cubic metres of waste must be removed for each tonne of coal."),
    ]))
    rows = []
    for r in range(4, 9):
        rows.append([v(SUM, f"B{r}"), v(SUM, f"C{r}"), fmt(v(SUM, f"D{r}"), 0), fmt(v(SUM, f"E{r}"), 0),
                     fmt(v(SUM, f"F{r}"), 0), money(v(SUM, f"G{r}")), f"{v(SUM, f'H{r}')*100:.1f}%"])
    rows.append(["Total", "", fmt(v(SUM, "D9"), 0), "", "", money(v(SUM, "G9")), "100%"])
    names_en = {"Нүүрс ухаж ачих": "Coal digging and loading", "Хөрс ухаж ачих": "Waste digging and loading",
                "Автотээвэр": "Truck haulage", "Драглайн": "Dragline stripping", "Туслах ажил": "Auxiliary work (grading)"}
    for row in rows:
        row[0] = names_en.get(row[0], row[0])
    calcs.append(group("Total cost summary", [
        table("Cost of each process per year",
              ["Process", "Machine", "Cost per shift, ₮", "Unit cost, ₮/m³", "Volume, m³/yr", "Cost per year", "Share"],
              rows, refs=[ref(SUM, "B4:H9")]),
        C.make("Cost per tonne of coal",
               "c_t = Z_yr / Q_t",
               [C.inp("Z_yr", "Total cost per year", SUM, "G9", "₮/yr"), C.inp("Q_t", "Coal per year", UG, "F23", "t/yr")],
               C.res("c_t", "Cost per tonne of coal", SUM, "G13", "₮/t", dp=0),
               check=lambda d: d["Z_yr"] / d["Q_t"], steps="{Z_yr} / {Q_t}"),
        C.make("Cost per cubic metre of rock moved",
               "c_r = Z_yr / V_tot",
               [C.inp("Z_yr", "Total cost per year", SUM, "G9", "₮/yr"), C.inp("V_tot", "Coal and waste", UG, "E29", "m³/yr")],
               C.res("c_r", "Cost per m³ of rock", SUM, "G11", "₮/m³", dp=0),
               check=lambda d: d["Z_yr"] / d["V_tot"], steps="{Z_yr} / {V_tot}"),
    ]))
    return {
        "id": "overview", "kind": "overview", "badge": "Overview", "aliases": ["home", "all", "0", "start"],
        "title": "Open Pit Project",
        "subtitle": "A 1:12,500 model of an open-pit coal mine with an internal dump",
        "meshes": [],
        "camera": {"target": [0, -55, 40], "dir": [0, 0.62, 0.785], "radius": 1400},
        "summary": "This model shows a surface coal mine that runs two mining systems side by side. The upper "
                   "layers are dug by excavators and carried away by dump trucks. The deep 50 m layer above the "
                   "bottom coal seam is stripped by a walking dragline that throws the rock straight into the "
                   "mined-out space. All waste stays inside the pit as an internal dump, so no outside dump is needed.",
        "howItWorks": [
            "Excavators dig the topsoil, overburden and upper interburden on the stepped benches at the back (east) of the pit and load dump trucks.",
            "Trucks climb the ramps along both end walls and drive along the −20 m road to tip on the internal dump.",
            "Below −50 m a dragline strips the 50 m interburden layer and casts it into the mined-out strip as spoil rows.",
            "The exposed coal seams are dug and loaded by a coal excavator.",
            "As the pit moves east, the dump follows it and fills the empty space behind.",
        ],
        "onTheModel": "The model is 203 × 150 × 18 mm at 1:12,500 (1 mm = 12.5 m), the same scale in plan and height. "
                      "That is 2.54 km × 1.87 km of mine and a pit 112 m deep. North is on the left, the NFC rail is at the "
                      "front (west), and the working benches are at the back (east).",
        "teamContext": {
            "source": "Team presentation (taniltsuulga), slides 1–4 and 'NFC tags'",
            "items": [
                "Combined transport and non-transport mining system with an internal dump.",
                "Transport part, upper layers: soil and upper layers are dug by excavator and carried to the dump by truck.",
                "Non-transport part, lower layer: the soil above the lower seam is stripped by dragline and thrown straight into the strip.",
                "Internal dump: all soil stays inside the mine; the area behind the excavation is filled.",
                "Benefits: short haul distance, no outside dump, cheap dragline stripping, easier reclamation.",
                "One NFC tag per process on the front rail: hold your phone to it and that process's calculations open from the interactive website on GitHub.",
            ]},
        "keyFigures": [
            {"label": "Coal per year", "value": f"{v(UG, 'F23')/1e6:.0f} Mt", "sub": f"{v(UG, 'E23')/1e6:.1f} Mm³"},
            {"label": "Waste per year", "value": f"{v(UG, 'E28')/1e6:.2f} Mm³"},
            {"label": "Stripping ratio", "value": f"{v(UG, 'E31'):.2f} m³/t"},
            {"label": "Cost per tonne of coal", "value": f"₮{v(SUM, 'G13'):,.0f}"},
        ],
        "figures": [
            {"src": "img/team-cross-section.webp", "w": 1140, "h": 455,
             "caption": "Team cross-section drawing (AutoCAD): internal dump on the left, dragline cut in the middle, working benches on the right. Section length 1,417.3 m."},
            {"src": "img/team-plan.webp", "w": 701, "h": 550, "caption": "Team plan drawing (AutoCAD) with the cross-section above it."},
        ],
        "facts": [
            ["Scale", "1:12,500 in plan and height (no vertical exaggeration)"],
            ["Model size", "203.2 × 150.0 × 18.3 mm"],
            ["Real size", "2.54 km × 1.87 km, pit 112 m deep"],
            ["Ground level / pit floor", "Z 14.0 mm / Z 5.0 mm on the print"],
            ["Mesh", "143,720 triangles, one watertight piece, 335 cm³"],
            ["NFC", "4 tags (round 20 mm NTAG213/215) in hidden pockets under the rail pads"],
            ["Light poles", "30 small poles, 15 at each end"],
            ["Orientation", "North on the left, the NFC rail at the front (west)"],
        ],
        "calculations": calcs,
        "sources": ["Workbook tootsoo/dahij zasav alf.xlsx: sheets 'ugugdul' (input data) and 'niit zardal' (total cost)",
                    "Model specs v11 (3d-print-model-specs.md)", "Team presentation Open-Pit-Project-tanilcuulga.html"],
    }

# ---------------------------------------------------------------------------------------------------------------
# NFC 1: digging and loading
# ---------------------------------------------------------------------------------------------------------------
def dig_load():
    I = C.inp
    def sel(col, label):
        return C.make(f"Required total bucket capacity ({label})",
            "E_req = Q · t_c · K_s / (3600 · K_f · K_w · K_m · K_t · T_s · K_u · K_r · n_s · N_d)",
            [I("Q", "Volume to dig per year", SEL, f"{col}4", "m³/yr"),
             I("t_c", "Cycle time", SEL, f"{col}10", "s"),
             I("K_s", "Swell factor in the bucket", SEL, f"{col}11", ""),
             I("K_f", "Bucket fill factor", SEL, f"{col}12", ""),
             I("K_w", "Working-ability factor", SEL, f"{col}13", ""),
             I("K_m", "Face movement factor", SEL, f"{col}14", ""),
             I("K_t", "Truck supply factor", SEL, f"{col}15", ""),
             I("T_s", "Shift length", SEL, f"{col}16", "h"),
             I("K_u", "Time use factor", SEL, f"{col}17", ""),
             I("K_r", "Technical readiness", SEL, f"{col}18", ""),
             I("n_s", "Shifts per day", SEL, f"{col}19", ""),
             I("N_d", "Working days per year", SEL, f"{col}20", "")],
            C.res("E_req", "Bucket capacity needed in total", SEL, f"{col}9", "m³"),
            check=lambda d: d["Q"] * d["t_c"] * d["K_s"] / (3600 * d["K_f"] * d["K_w"] * d["K_m"] * d["K_t"] * d["T_s"] * d["K_u"] * d["K_r"] * d["n_s"] * d["N_d"]),
            steps="{Q} × {t_c} × {K_s} / (3600 × {K_f} × {K_w} × {K_m} × {K_t} × {T_s} × {K_u} × {K_r} × {n_s} × {N_d})")
    def count(col, rcol, label):
        return C.make(f"Number of excavators ({label})",
            "N = E_req / E  → rounded up",
            [I("E_req", "Bucket capacity needed", SEL, f"{col}9", "m³"), I("E", "Bucket of one machine", SEL, f"{col}23", "m³")],
            C.res("N", "Excavators (ratio)", SEL, f"{rcol}22", "", dp=2),
            check=lambda d: d["E_req"] / d["E"], steps="{E_req} / {E}",
            note=f"Rounded up to {v(SEL, col + '22')} machines.")
    cyc_shovel = C.make("Cycle time of the CAT 6040 face shovel (waste)",
        "t_c = 2 · t_sw + t_fill + t_dump ,  t_sw = φ · t_p / φ_p",
        [I("φ", "Actual swing angle", SEL, "M30", "°"), I("t_p", "Rated swing time", SEL, "M29", "s"),
         I("φ_p", "Rated swing angle", SEL, "M31", "°"), I("t_fill", "Bucket fill time", SEL, "E29", "s"),
         I("t_dump", "Dump time", SEL, "E28", "s")],
        C.res("t_c", "Cycle time", SEL, "M27", "s"),
        check=lambda d: 2 * d["φ"] * d["t_p"] / d["φ_p"] + d["t_fill"] + d["t_dump"],
        steps="2 × {φ} × {t_p} / {φ_p} + {t_fill} + {t_dump}")
    cyc_backhoe = C.make("Cycle time of the CAT 6030 backhoe (coal)",
        "t_c = t_fill + 2 · t_sw + t_dump ,  t_fill = 194·d²/E + E/(0.11·E + 0.6) ,  d = 0.2·E^(1/3) ,  t_sw = φ · t_p / φ_p",
        [I("E", "Bucket capacity", SEL, "E23", "m³"), I("d", "Average fragment size", SEL, "E30", "m", dp=3),
         I("φ", "Actual swing angle", SEL, "E33", "°"), I("t_p", "Rated swing time", SEL, "E32", "s"),
         I("φ_p", "Rated swing angle", SEL, "E34", "°"), I("t_dump", "Dump time", SEL, "E28", "s")],
        C.res("t_c", "Cycle time", SEL, "E27", "s"),
        check=lambda d: (194 * d["d"] ** 2 / d["E"] + d["E"] / (0.11 * d["E"] + 0.6)) + 2 * d["φ"] * d["t_p"] / d["φ_p"] + d["t_dump"],
        steps="(194 × {d}² / {E} + {E} / (0.11 × {E} + 0.6)) + 2 × {φ} × {t_p} / {φ_p} + {t_dump}")
    def prod(col, label):
        out = []
        out.append(C.make(f"Hourly output ({label})",
            "Q_h = 3600 · E · K_f · K_m · K_e · K_o / (K_s · t_c)",
            [I("E", "Bucket capacity", EXC, f"{col}3", "m³"), I("K_f", "Bucket fill factor", EXC, f"{col}11", ""),
             I("K_m", "Face condition factor", EXC, f"{col}13", ""), I("K_e", "Excavator type factor", EXC, f"{col}14", ""),
             I("K_o", "Operator skill factor", EXC, f"{col}15", ""), I("K_s", "Swell factor in the bucket", EXC, f"{col}12", ""),
             I("t_c", "Cycle time", EXC, f"{col}7", "s")],
            C.res("Q_h", "Hourly output", EXC, f"{col}10", "m³/h"),
            check=lambda d: 3600 * d["E"] * d["K_f"] * d["K_m"] * d["K_e"] * d["K_o"] / (d["K_s"] * d["t_c"]),
            steps="3600 × {E} × {K_f} × {K_m} × {K_e} × {K_o} / ({K_s} × {t_c})"))
        out.append(C.make(f"Truck supply factor ({label})",
            "K_t = t_l / (t_l + t_x) ,  t_l = 4 · t_c",
            [I("t_c", "Cycle time", EXC, f"{col}7", "s"), I("t_x", "Truck exchange time at the face", EXC, f"{col}23", "s")],
            C.res("K_t", "Truck supply factor", EXC, f"{col}21", ""),
            check=lambda d: 4 * d["t_c"] / (4 * d["t_c"] + d["t_x"]), steps="4 × {t_c} / (4 × {t_c} + {t_x})",
            explain="Four bucket passes fill one truck; while the next truck moves in, the excavator waits."))
        out.append(C.make(f"Shift output ({label})",
            "Q_sh = Q_h · T_s · K_u · K_mv · K_t",
            [I("Q_h", "Hourly output", EXC, f"{col}10", "m³/h"), I("T_s", "Shift length", EXC, f"{col}17", "h"),
             I("K_u", "Time use factor", EXC, f"{col}18", ""), I("K_mv", "Face movement factor", EXC, f"{col}20", ""),
             I("K_t", "Truck supply factor", EXC, f"{col}21", "")],
            C.res("Q_sh", "Shift output", EXC, f"{col}16", "m³/shift"),
            check=lambda d: d["Q_h"] * d["T_s"] * d["K_u"] * d["K_mv"] * d["K_t"],
            steps="{Q_h} × {T_s} × {K_u} × {K_mv} × {K_t}"))
        out.append(C.make(f"Annual output ({label})",
            "Q_yr = 2 · Q_sh · N_d · K_r",
            [I("Q_sh", "Shift output", EXC, f"{col}16", "m³/shift"), I("N_d", "Working days per year", EXC, f"{col}27", ""),
             I("K_r", "Technical readiness", EXC, f"{col}28", "")],
            C.res("Q_yr", "Annual output", EXC, f"{col}25", "m³/yr"),
            check=lambda d: 2 * d["Q_sh"] * d["N_d"] * d["K_r"], steps="2 × {Q_sh} × {N_d} × {K_r}"))
        out.append(C.make(f"Excavators needed ({label})",
            "N = A_yr / Q_yr ,  N′ = N · k_res",
            [I("A_yr", "Volume to dig per year", EXC, f"{col}32", "m³/yr"), I("Q_yr", "Annual output of one machine", EXC, f"{col}25", "m³/yr"),
             I("k_res", "Reserve factor", EXC, f"{col}34", "")],
            C.res("N′", "Excavators incl. reserve", EXC, f"{col}33", "", dp=2),
            check=lambda d: d["A_yr"] / d["Q_yr"] * d["k_res"], steps="{A_yr} / {Q_yr} × {k_res}",
            note=f"Team decision: {v(EXC, ('F' if col == 'E' else 'N') + '33')} machines."))
        out.append(C.make(f"Face advance per shift ({label})",
            "L_sh = Q_sh / (A · H)",
            [I("Q_sh", "Shift output", EXC, f"{col}16", "m³/shift"), I("A", "Cut width", EXC, f"{col}6", "m"),
             I("H", "Bench height", EXC, f"{col}5", "m")],
            C.res("L_sh", "Advance along the face", EXC, f"{col}35", "m/shift"),
            check=lambda d: d["Q_sh"] / (d["A"] * d["H"]), steps="{Q_sh} / ({A} × {H})"))
        out.append(C.make(f"Days to finish one cut along the front ({label})",
            "t_cut = L_f / (2 · L_sh)",
            [I("L_f", "Front length", EXC, f"{col}8", "m"), I("L_sh", "Advance per shift", EXC, f"{col}35", "m/shift")],
            C.res("t_cut", "Days per cut", EXC, f"{col}36", "days"),
            check=lambda d: d["L_f"] / (2 * d["L_sh"]), steps="{L_f} / (2 × {L_sh})"))
        return out
    def cost(col, label, price_col):
        items = []
        items.append(C.make(f"Cost per shift ({label}, 3 machines)",
            "Z = Z_wage + Z_si + Z_dep + Z_el + Z_lub + Z_rep + Z_oth",
            [I("Z_wage", "Operators' wages (3 × monthly wage / 15 shifts)", EXC, f"{col}47", "₮"),
             I("Z_si", "Employer social insurance", EXC, f"{col}50", "₮"),
             I("Z_dep", "Depreciation (3 machines, 10 years, 710 shifts/yr)", EXC, f"{col}52", "₮"),
             I("Z_el", "Electricity", EXC, f"{col}56", "₮"),
             I("Z_lub", "Oil and lubricants (15 % of electricity)", EXC, f"{col}61", "₮"),
             I("Z_rep", "Maintenance and spare parts", EXC, f"{col}62", "₮"),
             I("Z_oth", "Other (1 %)", EXC, f"{col}65", "₮")],
            C.res("Z", "Cost per shift", EXC, f"{col}45", "₮/shift", dp=0),
            check=lambda d: sum(d[k] for k in ["Z_wage", "Z_si", "Z_dep", "Z_el", "Z_lub", "Z_rep", "Z_oth"]),
            steps="{Z_wage} + {Z_si} + {Z_dep} + {Z_el} + {Z_lub} + {Z_rep} + {Z_oth}"))
        items.append(C.make(f"Electricity per shift ({label})",
            "Z_el = c_kWh · P · K_u · T_s",
            [I("c_kWh", "Price of electricity", EXC, f"{col}57", "₮/kWh"), I("P", "Consumption", EXC, f"{col}58", "kWh per hour"),
             I("K_u", "Time use factor", EXC, f"{col}59", ""), I("T_s", "Shift length", EXC, f"{col}60", "h")],
            C.res("Z_el", "Electricity", EXC, f"{col}56", "₮/shift", dp=0),
            check=lambda d: d["c_kWh"] * d["P"] * d["K_u"] * d["T_s"], steps="{c_kWh} × {P} × {K_u} × {T_s}"))
        items.append(C.make(f"Depreciation per shift ({label})",
            "Z_dep = 3 · price / (n_sh · t_dep)",
            [I("price", "Price of one machine (US$ × 3,540 ₮/$)", EXC, f"{col}43", "₮"), I("n_sh", "Shifts per year", EXC, f"{col}54", ""),
             I("t_dep", "Depreciation period", EXC, f"{col}55", "yr")],
            C.res("Z_dep", "Depreciation", EXC, f"{col}52", "₮/shift", dp=0),
            check=lambda d: 3 * d["price"] / (d["n_sh"] * d["t_dep"]), steps="3 × {price} / ({n_sh} × {t_dep})"))
        items.append(C.make(f"Unit cost of digging and loading ({label})",
            "c = Z / (3 · Q_sh)",
            [I("Z", "Cost per shift (3 machines)", EXC, f"{col}45", "₮"), I("Q_sh", "Shift output of one machine", EXC, f"{col}16", "m³")],
            C.res("c", "Cost per m³", EXC, f"{col}44", "₮/m³", dp=1),
            check=lambda d: d["Z"] / (3 * d["Q_sh"]), steps="{Z} / (3 × {Q_sh})"))
        return items
    dims = [[v(EXC, f"B{r}"), str(v(EXC, f"E{r}")), v(EXC, f"C{r}")] for r in range(69, 84)]
    dims_en = ["Bench height", "Bench face angle", "Cut width", "Maximum digging radius", "Digging radius at floor level",
               "Maximum digging height", "Maximum dumping radius", "Dumping radius", "Maximum dumping height", "Dumping height",
               "Tail swing radius", "Truck turning radius", "Safety gap: bench toe to excavator", "Safety gap: truck to excavator",
               "Working area width"]
    units_en = {"м": "m", "град": "°"}
    dims = [[dims_en[i], d[1], units_en.get(d[2], d[2])] for i, d in enumerate(dims)]
    specs_en = ["Bucket capacity", "Cycle time", "Maximum force at the bucket teeth", "Rated engine power", "Travel speed",
                "Bucket mass", "Counterweight mass", "Total machine mass", "Ground pressure (1,200 mm shoes)",
                "Operator eye level", "Digging depth below floor", "Crawler width", "Crawler length", "Crawler height"]
    u2 = {"м3": "m³", "сек": "s", "кН": "kN", "кВт": "kW", "км/цаг": "km/h", "тн": "t", "кПа": "kPa", "м": "m"}
    specs = [[specs_en[i], fmt(v(EXC, f"D{89+i}")), u2.get(v(EXC, f"C{89+i}"), v(EXC, f"C{89+i}"))] for i in range(14)]
    calcs = [
        group("Excavator selection", [sel("M", "waste, CAT 6040"), count("M", "N", "waste"), sel("E", "coal, CAT 6030"), count("E", "F", "coal")],
              intro="How much bucket capacity the mine needs to dig 7.5 million m³ of waste and 7.5 million m³ of coal a year."),
        group("Cycle time", [cyc_shovel, cyc_backhoe],
              intro="One cycle = fill the bucket, swing to the truck, dump, swing back."),
        group("Output of the CAT 6040 (waste)", prod("M", "CAT 6040")),
        group("Output of the CAT 6030 (coal)", prod("E", "CAT 6030")),
        group("Cost", cost("M", "CAT 6040", "N") + cost("E", "CAT 6030", "F")),
        group("Working dimensions and machine data", [
            table("Working dimensions (passport)", ["Parameter", "Value", "Unit"], dims, refs=[ref(EXC, "B69:E83")]),
            table("CAT 6040 main data", ["Parameter", "Value", "Unit"], specs, refs=[ref(EXC, "B89:D102")]),
        ]),
    ]
    return {
        "id": "dig-load", "kind": "nfc", "nfc": 1, "badge": "NFC 1", "padText": "УХАЖ АЧИХ",
        "aliases": ["1", "01", "nfc1", "nfc-1", "nfc-01", "node-01", "tag-1", "dig", "loading", "excavator"],
        "title": "Digging and loading",
        "subtitle": "Excavators: CAT 6040 face shovel for waste, CAT 6030 backhoe for coal",
        "pin": {"label": "1", "position": [-520.0, -30.0, -650.2]},
        "meshes": ["east_benches", "coal_seams", "nfc_pad_1"],
        "camera": {"target": [-400, -40, -600], "dir": [0.12, 0.84, 0.53], "radius": 780},
        "summary": "Excavators cut the rock out of the bench face and load it into dump trucks. The team chose a "
                   "22 m³ CAT 6040 face shovel for the waste layers and a 15 m³ CAT 6030 backhoe for the coal. "
                   "Three of each work the 2.5 km long front.",
        "howItWorks": [
            "The excavator stands on the bench floor and pushes its bucket into the face until the bucket is full.",
            "It swings to the waiting truck, opens the bucket to dump, and swings back to the face.",
            "Four passes of the 22 m³ bucket fill a CAT 785C truck; the next truck then backs in (a 30 s exchange).",
            "As the face is dug away, the excavator moves forward along the front, cutting a strip 25 m wide.",
        ],
        "onTheModel": "The stepped benches along the back (east) wall, from the ground surface down to the −50 m working "
                      "bench. The black bands on the bench floors are coal seams 1 and 2. Pad 1 on the rail carries this tag.",
        "teamContext": {"source": "Team presentation, slide '3D model · transport section'",
                        "items": ["The excavator works in the soil and the upper layers.",
                                  "Load → haul → dump cycle.",
                                  "Along the end-bench roads to the internal dump.",
                                  "On the model, the machines move along road grooves.",
                                  "4 excavators and 9 dump trucks were planned on the model (7 of them moving)."]},
        "keyFigures": [
            {"label": "CAT 6040 output", "value": f"{v(EXC, 'M10'):,.0f} m³/h", "sub": "waste"},
            {"label": "CAT 6030 output", "value": f"{v(EXC, 'E10'):,.0f} m³/h", "sub": "coal"},
            {"label": "Machines", "value": "3 + 3"},
            {"label": "Unit cost", "value": f"₮{v(EXC, 'M44'):,.0f} / ₮{v(EXC, 'E44'):,.0f}", "sub": "per m³, waste / coal"},
        ],
        "calculations": calcs,
        "sources": ["Workbook sheets 'Экска сонголт' (excavator selection) and 'экскаватораар ухаж ачих тооцоо' (digging and loading)"],
    }

# ---------------------------------------------------------------------------------------------------------------
# NFC 2: dragline
# ---------------------------------------------------------------------------------------------------------------
def dragline():
    I = C.inp
    D = DRG
    geo = [
        C.make("Cut width", "A = R · sin 32°",
               [I("R", "Selected dumping radius", D, "E19", "m")],
               C.res("A", "Width of one dragline strip", D, "E15", "m"),
               check=lambda d: d["R"] * math.sin(math.radians(32)), steps="{R} × sin 32°"),
        C.make("Spoil pile height", "H_o = h + H · K_s + 0.5",
               [I("h", "Coal bench height", D, "E5", "m"), I("H", "Overburden bench height", D, "E3", "m"),
                I("K_s", "Swell factor", D, "E9", "")],
               C.res("H_o", "Height of the spoil pile", D, "E16", "m"),
               check=lambda d: d["h"] + d["H"] * d["K_s"] + 0.5, steps="{h} + {H} × {K_s} + 0.5"),
        C.make("Does the spoil fit? (scheme condition)", "H · A · K_s ≤ A · H_o − 0.25 · A² · tan γ",
               [I("H", "Overburden bench height", D, "E3", "m"), I("A", "Cut width", D, "E15", "m"),
                I("K_s", "Swell factor", D, "E9", ""), I("H_o", "Spoil pile height", D, "E16", "m"),
                I("γ", "Spoil slope angle", D, "E8", "°")],
               C.res("S_free", "Room in the spoil section (m² per metre of strip)", D, "E12", "m²"),
               check=lambda d: d["A"] * d["H_o"] - 0.25 * d["A"] ** 2 * math.tan(math.radians(d["γ"])),
               steps="{A} × {H_o} − 0.25 × {A}² × tan {γ}°",
               note=f"Loose rock to place: H · A · K_s = {fmt(v(D, 'E11'), 1)} m². The sheet's check 'needed > room' is {fmt(v(D, 'F12'))}, so the spoil fits."),
        C.make("Limiting height", "H_l = H · K_s − 0.25 · A · tan γ",
               [I("H", "Overburden bench height", D, "E3", "m"), I("K_s", "Swell factor", D, "E9", ""),
                I("A", "Cut width", D, "E15", "m"), I("γ", "Spoil slope angle", D, "E8", "°")],
               C.res("H_l", "Limiting height", D, "E13", "m"),
               check=lambda d: d["H"] * d["K_s"] - 0.25 * d["A"] * math.tan(math.radians(d["γ"])),
               steps="{H} × {K_s} − 0.25 × {A} × tan {γ}°",
               note=f"Sheet checks: dumping height 72 m > 50 m → {fmt(v(D, 'F13'))}; {fmt(v(D, 'E13'), 1)} m < spoil height {fmt(v(D, 'E16'), 1)} m → {fmt(v(D, 'F14'))}."),
        C.make("Required dumping radius",
               "R_req = 0.5·b + B_0 + H·cot α + b_1 + h·cot α_c + B + H_l·cot γ − 30 ,  B_0 = H·(cot α_st − cot α)",
               [I("b", "Crawler (walking base) width", D, "E20", "m"), I("H", "Overburden bench height", D, "E3", "m"),
                I("α_st", "Stable overburden angle", D, "E22", "°"), I("α", "Overburden face angle", D, "E6", "°"),
                I("b_1", "Coal bench crest to overburden toe", D, "E23", "m"), I("h", "Coal bench height", D, "E5", "m"),
                I("α_c", "Coal face angle", D, "E7", "°"), I("B", "Coal toe to spoil toe", D, "E24", "m"),
                I("H_l", "Limiting height", D, "E13", "m"), I("γ", "Spoil slope angle", D, "E8", "°")],
               C.res("R_req", "Dumping radius needed", D, "E18", "m"),
               check=lambda d: 0.5 * d["b"] + d["H"] * (cot(d["α_st"]) - cot(d["α"])) + d["H"] * cot(d["α"]) + d["b_1"] + d["h"] * cot(d["α_c"]) + d["B"] + d["H_l"] * cot(d["γ"]) - 30,
               steps="0.5 × {b} + {H} × (cot {α_st}° − cot {α}°) + {H} × cot {α}° + {b_1} + {h} × cot {α_c}° + {B} + {H_l} × cot {γ}° − 30",
               note=f"Selected dragline dumping radius: {fmt(v(D, 'E19'))} m. The sheet's check 'selected > needed' is {fmt(v(D, 'F19'))}."),
    ]
    cyc = [
        C.make("Bucket fill time", "t_fill = 450 · d² / E + E / (0.09 · E + 0.6)",
               [I("d", "Average fragment size", D, "E29", "m"), I("E", "Bucket capacity", D, "E28", "m³")],
               C.res("t_fill", "Fill time", D, "E26", "s"),
               check=lambda d: 450 * d["d"] ** 2 / d["E"] + d["E"] / (0.09 * d["E"] + 0.6), steps="450 × {d}² / {E} + {E} / (0.09 × {E} + 0.6)"),
        C.make("Average swing time", "t_sw = 0.5 + (2.5 / E) · [ (103·E − 300)^1.6 · ω² / E ]^(1/3)",
               [I("E", "Bucket capacity", D, "E28", "m³"), I("ω", "Swing angle (average of 3 throws: 71°, 117°, 84°)", D, "E30", "rad")],
               C.res("t_sw", "Swing time", D, "E27", "s"),
               check=lambda d: 0.5 + 2.5 / d["E"] * (((103 * d["E"] - 300) ** 1.6 * d["ω"] ** 2) / d["E"]) ** (1 / 3),
               steps="0.5 + (2.5 / {E}) × [ (103 × {E} − 300)^1.6 × {ω}² / {E} ]^(1/3)"),
        C.make("Bucket lift time over the spoil", "t_lift = (0.35 · E² + 5) · H_lift / E²",
               [I("E", "Bucket capacity", D, "E28", "m³"), I("H_lift", "Lift height", D, "E32", "m")],
               C.res("t_lift", "Lift time", D, "E31", "s"),
               check=lambda d: (0.35 * d["E"] ** 2 + 5) * d["H_lift"] / d["E"] ** 2, steps="(0.35 × {E}² + 5) × {H_lift} / {E}²"),
        C.make("Cycle time", "t_c = t_fill + 2 · t_sw + t_lift + t_dump",
               [I("t_fill", "Fill time", D, "E26", "s"), I("t_sw", "Swing time", D, "E27", "s"),
                I("t_lift", "Lift time", D, "E31", "s"), I("t_dump", "Dump time", D, "E33", "s")],
               C.res("t_c", "Cycle time", D, "E25", "s"),
               check=lambda d: d["t_fill"] + 2 * d["t_sw"] + d["t_lift"] + d["t_dump"],
               steps="{t_fill} + 2 × {t_sw} + {t_lift} + {t_dump}"),
    ]
    out = [
        C.make("Rehandling coefficient", "K_rh = S_2 / (S_2 + S_3)",
               [I("S_2", "Bench cross-section", D, "E35", "m²"), I("S_3", "Cross-section of cast spoil", D, "E36", "m²")],
               C.res("K_rh", "Share of rock thrown twice", D, "E37", "", dp=3),
               check=lambda d: d["S_2"] / (d["S_2"] + d["S_3"]), steps="{S_2} / ({S_2} + {S_3})"),
        C.make("Hourly output", "Q_h = 3600 · E · K_f · K_l · K_o / t_c · K_s · K_rh",
               [I("E", "Bucket capacity", D, "E28", "m³"), I("K_f", "Bucket fill factor", D, "E39", ""),
                I("K_l", "Spillage factor", D, "E41", ""), I("K_o", "Operator skill factor", D, "E42", ""),
                I("t_c", "Cycle time", D, "E25", "s"), I("K_s", "Swell factor in the bucket", D, "E40", ""),
                I("K_rh", "Rehandling coefficient", D, "E37", "", dp=3)],
               C.res("Q_h", "Hourly output", D, "E38", "m³/h"),
               check=lambda d: 3600 * d["E"] * d["K_f"] * d["K_l"] * d["K_o"] / d["t_c"] * d["K_s"] * d["K_rh"],
               steps="3600 × {E} × {K_f} × {K_l} × {K_o} / {t_c} × {K_s} × {K_rh}"),
        C.make("Shift output", "Q_sh = Q_h · K_u · T_s · T_b · K_mv",
               [I("Q_h", "Hourly output", D, "E38", "m³/h"), I("K_u", "Time use factor", D, "E44", ""),
                I("T_s", "Shift length", D, "E45", "h"), I("T_b", "Break time per shift", D, "E46", "h"),
                I("K_mv", "Face movement factor", D, "E47", "")],
               C.res("Q_sh", "Shift output", D, "E43", "m³/shift"),
               check=lambda d: d["Q_h"] * d["K_u"] * d["T_s"] * d["T_b"] * d["K_mv"],
               steps="{Q_h} × {K_u} × {T_s} × {T_b} × {K_mv}"),
        C.make("Daily output", "Q_day = Q_sh · n_s · 0.83",
               [I("Q_sh", "Shift output", D, "E43", "m³/shift"), I("n_s", "Shifts per day", D, "E49", "")],
               C.res("Q_day", "Daily output", D, "E48", "m³/day"),
               check=lambda d: d["Q_sh"] * d["n_s"] * 0.83, steps="{Q_sh} × {n_s} × 0.83"),
        C.make("Annual output (by working days)", "Q_yr = Q_day · N_d · K_r · 0.83",
               [I("Q_day", "Daily output", D, "E48", "m³/day"), I("N_d", "Working days per year", D, "E52", ""),
                I("K_r", "Technical readiness", D, "E53", "")],
               C.res("Q_yr", "Annual output", D, "E50", "m³/yr"),
               check=lambda d: d["Q_day"] * d["N_d"] * d["K_r"] * 0.83, steps="{Q_day} × {N_d} × {K_r} × 0.83",
               note=f"Waste the dragline must strip per year: {fmt(v(UG, 'E24'))} m³ (input data), so one dragline is enough."),
        C.make("Annual output (by machine hours)", "Q_yr,h = Q_h · T_mh ,  T_mh = 355 · 24 · 0.83",
               [I("Q_h", "Hourly output", D, "E38", "m³/h"), I("T_mh", "Machine hours per year", D, "E54", "h")],
               C.res("Q_yr,h", "Annual output", D, "E51", "m³/yr"),
               check=lambda d: d["Q_h"] * d["T_mh"], steps="{Q_h} × {T_mh}"),
        C.make("Face advance per shift", "L_sh = Q_sh / (H · A)",
               [I("Q_sh", "Shift output", D, "E43", "m³/shift"), I("H", "Bench height", D, "E57", "m"), I("A", "Cut width", D, "E56", "m")],
               C.res("L_sh", "Advance", D, "E55", "m/shift"),
               check=lambda d: d["Q_sh"] / (d["H"] * d["A"]), steps="{Q_sh} / ({H} × {A})"),
        C.make("Days to finish one strip", "t_strip = A · L · H / Q_day",
               [I("A", "Cut width", D, "E56", "m"), I("L", "Block (front) length", D, "E4", "m"),
                I("H", "Bench height", D, "E3", "m"), I("Q_day", "Daily output", D, "E48", "m³/day")],
               C.res("t_strip", "Days per strip", D, "E58", "days"),
               check=lambda d: d["A"] * d["L"] * d["H"] / d["Q_day"], steps="{A} × {L} × {H} / {Q_day}"),
    ]
    cost = [
        C.make("Cost per shift", "Z = Z_wage + Z_si + Z_dep + Z_el + Z_lub + Z_rep + Z_oth",
               [I("Z_wage", "Wages (operator + assistant, per shift)", D, "E67", "₮"),
                I("Z_si", "Employer social insurance (13 %)", D, "E71", "₮"),
                I("Z_dep", "Depreciation (US$ 50 M × 3,540 ₮/$, 10 years)", D, "E73", "₮"),
                I("Z_el", "Electricity", D, "E77", "₮"), I("Z_lub", "Oil and lubricants (20 % of electricity)", D, "E83", "₮"),
                I("Z_rep", "Maintenance and spare parts", D, "E84", "₮"), I("Z_oth", "Other (1 %)", D, "E87", "₮")],
               C.res("Z", "Cost per shift", D, "E65", "₮/shift", dp=0),
               check=lambda d: sum(d[k] for k in ["Z_wage", "Z_si", "Z_dep", "Z_el", "Z_lub", "Z_rep", "Z_oth"]),
               steps="{Z_wage} + {Z_si} + {Z_dep} + {Z_el} + {Z_lub} + {Z_rep} + {Z_oth}"),
        C.make("Electricity per shift", "Z_el = c_kWh · P · K_u · T_s · cos φ",
               [I("c_kWh", "Price of electricity", D, "E78", "₮/kWh"), I("P", "Consumption", D, "E79", "kWh per hour"),
                I("K_u", "Time use factor", D, "E81", ""), I("T_s", "Shift length", D, "E82", "h"),
                I("cos φ", "Power factor", D, "E80", "")],
               C.res("Z_el", "Electricity", D, "E77", "₮/shift", dp=0),
               check=lambda d: d["c_kWh"] * d["P"] * d["K_u"] * d["T_s"] * d["cos φ"], steps="{c_kWh} × {P} × {K_u} × {T_s} × {cos φ}"),
        C.make("Maintenance per shift", "Z_rep = f · T_s · K_u · price",
               [I("f", "Maintenance factor", D, "E85", "per hour"), I("T_s", "Shift length", D, "E86", "h"),
                I("K_u", "Time use factor", D, "E81", ""), I("price", "Dragline price", D, "E74", "₮")],
               C.res("Z_rep", "Maintenance", D, "E84", "₮/shift", dp=0),
               check=lambda d: d["f"] * d["T_s"] * d["K_u"] * d["price"], steps="{f} × {T_s} × {K_u} × {price}"),
        C.make("Unit cost of dragline stripping", "c = Z / Q_sh",
               [I("Z", "Cost per shift", D, "E65", "₮"), I("Q_sh", "Shift output", D, "E66", "m³")],
               C.res("c", "Cost per m³", D, "E64", "₮/m³", dp=1),
               check=lambda d: d["Z"] / d["Q_sh"], steps="{Z} / {Q_sh}"),
    ]
    throws = [[v(D, f"J{r}"), fmt(v(D, f"K{r}")), fmt(v(D, f"L{r}")), fmt(v(D, f"M{r}")), fmt(v(D, f"N{r}")), fmt(v(D, f"O{r}")), fmt(v(D, f"P{r}"))] for r in (27, 28, 29)]
    for t, en in zip(throws, ["1st throw (A–A)", "2nd throw (B–B)", "3rd throw (C–C)"]):
        t[0] = en
    calcs = [
        group("Strip geometry", geo, intro="Will the stripped rock fit beside the cut, and can the dragline reach far enough?"),
        group("Cycle time", cyc + [table("Cycle time for each throw", ["Throw", "Swing, °", "Swing, rad", "Fill, s", "Swing, s", "Lift, s", "Cycle, s"], throws, refs=[ref(D, "J26:P29")])]),
        group("Output", out),
        group("Cost", cost),
    ]
    return {
        "id": "dragline", "kind": "nfc", "nfc": 2, "badge": "NFC 2", "padText": "ДРАГЛАЙН",
        "aliases": ["2", "02", "nfc2", "nfc-2", "nfc-02", "node-02", "tag-2", "dl"],
        "title": "Dragline stripping",
        "subtitle": "CAT 8200 walking dragline with a 50 m³ bucket",
        "pin": {"label": "2", "position": [-707.5, -112.0, -304.0]},
        "meshes": ["dragline_cut", "spoil_rows", "nfc_pad_2"],
        "camera": {"target": [-560, -80, -300], "dir": [0.12, 0.86, 0.5], "radius": 600},
        "summary": "A dragline is a huge crane-like machine with its bucket hung on steel ropes. It stands on the −50 m "
                   "bench, drags the bucket through the 50 m thick interburden layer, swings, and dumps the rock straight "
                   "into the mined-out strip. No trucks are needed, and the bottom coal seam is uncovered.",
        "howItWorks": [
            "The bucket is thrown out on its ropes and dragged back toward the machine, filling with rock.",
            "The full bucket is hoisted and the machine swings about 91° to the spoil side.",
            "The bucket is lifted over the spoil pile and tipped.",
            "The machine swings back; about 40 % of the rock has to be thrown a second time (rehandling).",
            "When a 54 m wide strip is finished along the block, the dragline walks to the next strip.",
        ],
        "onTheModel": "The long dark trench in the middle of the pit is the dragline strip, from −50 m down to the −112 m "
                      "floor. The black floor is coal seam 3. The ribbed rows on its west (front) side are the dragline's "
                      "spoil. Pad 2 on the rail carries this tag.",
        "teamContext": {"source": "Team presentation, slide '3D model · non-transport section' and the cross-section slide",
                        "items": ["Stands and works on the interburden bench.",
                                  "Dig → hoist → swing → dump cycle.",
                                  "The overburden is thrown straight into the mined-out strip.",
                                  "The exposed lower seam is loaded by an excavator.",
                                  "Stripped layer 50.0 m thick, strip 40.0 m wide (cross-section drawing).",
                                  "Dragline working dimensions on the drawing: 88.8 m and 87.4 m."]},
        "keyFigures": [
            {"label": "Hourly output", "value": f"{v(D, 'E38'):,.0f} m³/h"},
            {"label": "Cycle time", "value": f"{v(D, 'E25'):.1f} s"},
            {"label": "Cut width", "value": f"{v(D, 'E15'):.1f} m"},
            {"label": "Unit cost", "value": f"₮{v(D, 'E64'):,.0f}/m³"},
        ],
        "figures": [{"src": "img/team-cross-section.webp", "w": 1140, "h": 455,
                     "caption": "Team cross-section: the dragline stands on the bench in the middle and casts the rock to the left."}],
        "calculations": calcs,
        "sources": ["Workbook sheet 'DRAGLINE'", "Team presentation, cross-section slide"],
    }

# ---------------------------------------------------------------------------------------------------------------
# NFC 3: haulage
# ---------------------------------------------------------------------------------------------------------------
def haulage():
    I = C.inp
    T = TRK
    sel = [
        C.make("Truck size for the haul distance", "q = (4.5 · E·K_f + a) · L^(1/3)",
               [I("E·K_f", "Rock in one bucket (22 m³ × 0.9)", T, "E24", "m³"), I("a", "Constant", T, "E27", ""),
                I("L", "Haul distance", T, "D6", "km")],
               C.res("q", "Suggested truck payload", T, "E25", "t"),
               check=lambda d: (4.5 * d["E·K_f"] + d["a"]) * d["L"] ** (1 / 3), steps="(4.5 × {E·K_f} + {a}) × {L}^(1/3)"),
        C.make("Bucket passes per truck (CAT 785C)", "n = floor(V_b / (E · K_f))",
               [I("V_b", "Body volume", T, "N7", "m³"), I("E·K_f", "Rock in one bucket", T, "L55", "m³")],
               C.res("n", "Passes (whole, no overflow)", T, "L56", ""),
               check=lambda d: math.floor(d["V_b"] / d["E·K_f"]), steps="floor({V_b} / {E·K_f})"),
        C.make("Body fill (CAT 785C)", "K_t = n · E·K_f / V_b",
               [I("n", "Passes", T, "L56", ""), I("E·K_f", "Rock in one bucket", T, "L55", "m³"), I("V_b", "Body volume", T, "N7", "m³")],
               C.res("K_t", "Body fill factor", T, "L57", ""),
               check=lambda d: d["n"] * d["E·K_f"] / d["V_b"], steps="{n} × {E·K_f} / {V_b}",
               note="The team's rule: a truck qualifies only if the body is at least 95 % full (K_t ≥ 0.95)."),
        C.make("Trip time (CAT 785C)", "T = t_load + t_spot + t_dump + t_loaded + t_empty ,  t_load = n · t_c",
               [I("t_load", "Loading (4 passes × 35.39 s)", T, "L58", "s"), I("t_spot", "Spotting at the excavator", T, "N24", "s"),
                I("t_dump", "Dumping", T, "N25", "s"), I("t_loaded", "Travel loaded (from the speed sheet)", T, "N26", "s"),
                I("t_empty", "Travel empty", T, "N27", "s")],
               C.res("T", "Trip time", T, "L59", "s"),
               check=lambda d: d["t_load"] + d["t_spot"] + d["t_dump"] + d["t_loaded"] + d["t_empty"],
               steps="{t_load} + {t_spot} + {t_dump} + {t_loaded} + {t_empty}",
               note=f"= {v(T, 'L59')/60:.1f} minutes per round trip."),
        C.make("Trucks per excavator", "N_e = round( T / (t_load + t_spot) · k_res )",
               [I("T", "Trip time", T, "L59", "s"), I("t_load", "Loading", T, "L58", "s"), I("t_spot", "Spotting", T, "N24", "s"),
                I("k_res", "Reserve factor", T, "N19", "")],
               C.res("N_e", "Trucks per excavator", T, "L60", ""),
               check=lambda d: round(d["T"] / (d["t_load"] + d["t_spot"]) * d["k_res"]),
               steps="round({T} / ({t_load} + {t_spot}) × {k_res})"),
        C.make("Truck fleet", "N = N_e · N_ex",
               [I("N_e", "Trucks per excavator", T, "L60", ""), I("N_ex", "Working excavators", T, "J52", "")],
               C.res("N", "Trucks in the fleet", T, "L61", ""),
               check=lambda d: d["N_e"] * d["N_ex"], steps="{N_e} × {N_ex}"),
        C.make("Fleet hourly output", "Q = N · 3600 · n · E·K_f / T · K_u",
               [I("N", "Trucks", T, "L61", ""), I("n", "Passes", T, "L56", ""), I("E·K_f", "Rock in one bucket", T, "L55", "m³"),
                I("T", "Trip time", T, "L59", "s"), I("K_u", "Time use factor", T, "J54", "")],
               C.res("Q", "Fleet output", T, "L63", "m³/h"),
               check=lambda d: d["N"] * 3600 * d["n"] * d["E·K_f"] / d["T"] * d["K_u"], steps="{N} × 3600 × {n} × {E·K_f} / {T} × {K_u}"),
        C.make("Fleet operating cost per hour",
               "Z_h = q_f · N · p_f · 1.1 + I_f / 60,000 · 0.1 + I_f / (8,760 · 10) + w_h · N",
               [I("q_f", "Fuel use of one truck", T, "N16", "L/h"), I("N", "Trucks", T, "L61", ""),
                I("p_f", "Diesel price", T, "J53", "₮/L"), I("I_f", "Fleet investment (21 × ₮5.3 bn)", T, "L62", "₮"),
                I("w_h", "Driver wage incl. social insurance", T, "D58", "₮/h")],
               C.res("Z_h", "Fleet cost per hour", T, "L64", "₮/h", dp=0),
               check=lambda d: d["q_f"] * d["N"] * d["p_f"] * 1.1 + d["I_f"] / 60000 * 0.1 + d["I_f"] / (8760 * 10) + d["w_h"] * d["N"],
               steps="{q_f} × {N} × {p_f} × 1.1 + {I_f} / 60,000 × 0.1 + {I_f} / 87,600 + {w_h} × {N}",
               explain="Fuel plus 10 % for oil, spare parts (10 % of the investment over 60,000 h), depreciation over 10 years, and drivers' wages."),
        C.make("Cost per cubic metre (selection)", "c = Z_h / Q",
               [I("Z_h", "Fleet cost per hour", T, "L64", "₮/h"), I("Q", "Fleet output", T, "L63", "m³/h")],
               C.res("c", "Cost per m³", T, "L65", "₮/m³", dp=1),
               check=lambda d: d["Z_h"] / d["Q"], steps="{Z_h} / {Q}"),
    ]
    cols = "JKLMNOPQR"
    rows = []
    for c in cols:
        src = "LMNOPQRST"[cols.index(c)]
        rows.append([v(T, f"{c}51").replace("komatsu", "Komatsu"), fmt(v(T, f"{src}6")), fmt(v(T, f"{src}7")), fmt(v(T, f"{c}56")),
                     f"{v(T, f'{c}57'):.2f}", "yes" if v(T, f"{c}57") >= 0.95 else "no", fmt(v(T, f"{c}60")), fmt(v(T, f"{c}61")),
                     fmt(v(T, f"{c}65"), 0), str(v(T, f"{c}68"))])
    sel.append(table("All nine trucks compared",
                     ["Truck", "Payload, t", "Body, m³", "Passes", "Body fill", "Fill ≥ 0.95", "Per excavator", "Fleet", "₮/m³", "Rank"],
                     rows, refs=[ref(T, "J51:R68")],
                     note=f"Selected: {v(T, 'J70')} — {v(T, 'J71')} passes, body fill {v(T, 'K71'):.2f}, ₮{v(T, 'L71'):,.0f} per m³."))
    speed_rows = []
    for r, dirn in [(4, "loaded"), (5, "loaded"), (6, "loaded"), (7, "loaded"), (8, "loaded"), (10, "empty"), (11, "empty"), (12, "empty"), (13, "empty"), (14, "empty")]:
        name = {"Мөргөцөг": "Face", "Холбоос": "Connector", "Траншейн": "Ramp", "Гадарга": "Surface", "Овоолго": "Dump"}[v(SPD, f"B{r}")]
        speed_rows.append([f"{name} ({dirn})", fmt(v(SPD, f"C{r}")), fmt(v(SPD, f"D{r}")), fmt(v(SPD, f"F{r}")),
                           fmt(v(SPD, f"H{r}")), fmt(v(SPD, f"I{r}")), fmt(v(SPD, f"J{r}")), fmt(v(SPD, f"K{r}"), 2)])
    speeds = [
        table("Speed and time on each road section", ["Section", "Length, km", "Grade, %", "Resistance, %", "Speed limit, km/h", "Speed factor", "Speed, km/h", "Time, min"],
              speed_rows, refs=[ref(SPD, "A2:K14")],
              note="Rolling resistance 2.5 % (compacted snow). Loaded trucks climb out of the pit; empty trucks go back down."),
        C.make("Travel time loaded", "t = Σ L_i / v_i · 60",
               [I("t_1", "Face", SPD, "K4", "min"), I("t_2", "Connector", SPD, "K5", "min"), I("t_3", "Ramp", SPD, "K6", "min"),
                I("t_4", "Surface", SPD, "K7", "min"), I("t_5", "Dump", SPD, "K8", "min")],
               C.res("t", "Loaded travel", SPD, "K9", "min"),
               check=lambda d: d["t_1"] + d["t_2"] + d["t_3"] + d["t_4"] + d["t_5"], steps="{t_1} + {t_2} + {t_3} + {t_4} + {t_5}"),
        C.make("Travel time empty", "t = Σ L_i / v_i · 60",
               [I("t_1", "Face", SPD, "K10", "min"), I("t_2", "Connector", SPD, "K11", "min"), I("t_3", "Ramp", SPD, "K12", "min"),
                I("t_4", "Surface", SPD, "K13", "min"), I("t_5", "Dump", SPD, "K14", "min")],
               C.res("t", "Empty travel", SPD, "L16", "min"),
               check=lambda d: d["t_1"] + d["t_2"] + d["t_3"] + d["t_4"] + d["t_5"], steps="{t_1} + {t_2} + {t_3} + {t_4} + {t_5}"),
        table("Speed limits", ["Area", "Limit, km/h"],
              [["Mine area", "45"], ["Ramp (trench) road", "30"], ["Repair area", "10"], ["Plant and office area", "20"]], refs=[ref(SPD, "K39:M43")]),
        table("Downhill speed by grade", ["Grade, %", "Downhill speed, km/h"],
              [["0–6", "48–56"], ["7–8", "33–40"], ["9–10", "27–32"], ["11–12", "21–25"], ["over 12", "under 21"]], refs=[ref(SPD, "K46:M51")]),
    ]
    H = HCO
    cost = [
        C.make("Cost of one truck per shift", "z = wage + social insurance + depreciation + fuel + oil + spares + tyres + other",
               [I("wage", "Driver wage (₮5.5 M/month ÷ 14 shifts)", H, "E9", "₮"), I("si", "Social insurance (12.5 %)", H, "E15", "₮"),
                I("dep", "Depreciation (₮3.514 bn, 10 years)", H, "E17", "₮"), I("fuel", "Fuel (50 L/h × ₮4,500 × 12 h × 0.83)", H, "E20", "₮"),
                I("oil", "Oil (15 % of fuel)", H, "E24", "₮"), I("spares", "Spare parts", H, "E25", "₮"),
                I("tyres", "Tyres (6 × US$10,000, 16,000 h)", H, "E26", "₮"), I("other", "Other (10 %)", H, "E28", "₮")],
               C.res("z", "One truck per shift", value=sum(v(H, c) for c in ["E9", "E15", "E17", "E20", "E24", "E25", "E26", "E28"]), unit="₮/shift", dp=0),
               check=lambda d: sum(d[k] for k in ["wage", "si", "dep", "fuel", "oil", "spares", "tyres", "other"]),
               steps="{wage} + {si} + {dep} + {fuel} + {oil} + {spares} + {tyres} + {other}"),
        C.make("Haulage cost per cubic metre", "c = Z_sh · n_sh / A_yr",
               [I("Z_sh", "Fleet cost per shift (18 trucks)", H, "E8", "₮"), I("n_sh", "Shifts per year", H, "E7", ""),
                I("A_yr", "Volume per year", H, "E5", "m³")],
               C.res("c", "Haulage cost", H, "E4", "₮/m³", dp=1),
               check=lambda d: d["Z_sh"] * d["n_sh"] / d["A_yr"], steps="{Z_sh} × {n_sh} / {A_yr}",
               note="This is the haulage unit cost used in the total cost summary."),
        table("Tyre options compared", ["Tyre", "Life, h", "Price, US$", "Cost, ₮/shift"],
              [[v(H, f"B{r}"), fmt(v(H, f"C{r}")), fmt(v(H, f"D{r}")), fmt(v(H, f"E{r}"), 0)] for r in range(31, 35)],
              refs=[ref(H, "B30:E34")], note="Chosen: Titan Terra Force RT."),
    ]
    P = TPR
    prod = [
        C.make("Trip time (productivity sheet)", "T_r = t_load + t_travel + t_dump + t_spot",
               [I("t_load", "Loading", P, "E13", "min"), I("t_travel", "Travel loaded and empty", P, "E9", "min"),
                I("t_dump", "Dumping", P, "E23", "min"), I("t_spot", "Spotting", P, "E24", "min")],
               C.res("T_r", "Trip time", P, "E22", "min"),
               check=lambda d: d["t_load"] + d["t_travel"] + d["t_dump"] + d["t_spot"], steps="{t_load} + {t_travel} + {t_dump} + {t_spot}"),
        C.make("Hourly output of one truck", "Q = 60 · q · K_s · K_f / T_r",
               [I("q", "Payload", P, "E14", "t"), I("K_s", "Swell factor", P, "E17", ""), I("K_f", "Bucket fill factor", P, "E18", ""),
                I("T_r", "Trip time", P, "E22", "min")],
               C.res("Q", "Truck output", P, "E26", "t/h"),
               check=lambda d: 60 * d["q"] * d["K_s"] * d["K_f"] / d["T_r"], steps="60 × {q} × {K_s} × {K_f} / {T_r}"),
        C.make("Trucks per excavator (productivity sheet)", "N = T_r / (t_load + t_spot)",
               [I("T_r", "Trip time", P, "E22", "min"), I("t_load", "Loading", P, "E13", "min"), I("t_spot", "Spotting", P, "E24", "min")],
               C.res("N", "Trucks per excavator", P, "E45", "", dp=2),
               check=lambda d: d["T_r"] / (d["t_load"] + d["t_spot"]), steps="{T_r} / ({t_load} + {t_spot})",
               note=f"Rounded to {v(P, 'F45')} per excavator, {v(P, 'E46')} trucks for 3 excavators. This sheet uses a 92 t truck and a 15 m³ excavator."),
    ]
    calcs = [
        group("Truck selection", sel, intro="Nine truck models from Caterpillar, Komatsu and Hitachi were compared for the 22 m³ excavator."),
        group("Road speeds and travel time", speeds),
        group("Haulage cost", cost),
        group("Truck productivity sheet", prod),
    ]
    return {
        "id": "haulage", "kind": "nfc", "nfc": 3, "badge": "NFC 3", "padText": "ТЭЭВЭРЛЭХ",
        "aliases": ["3", "03", "nfc3", "nfc-3", "nfc-03", "node-03", "tag-3", "truck", "trucks", "transport"],
        "title": "Truck haulage",
        "subtitle": "CAT 785C dump trucks, 130 t payload, 3.8 km haul",
        "pin": {"label": "3", "position": [-1110.0, -34.7, -131.5]},
        "meshes": ["haul_roads", "central_ramp", "nfc_pad_3"],
        "camera": {"target": [-900, -40, 20], "dir": [0.45, 0.7, 0.56], "radius": 620},
        "summary": "Dump trucks carry the rock dug by the excavators from the benches to the internal dump. The team "
                   "compared nine truck models and chose the CAT 785C: four passes of the 22 m³ bucket fill its body "
                   "99 %, at the lowest cost per cubic metre.",
        "howItWorks": [
            "The truck backs up to the excavator and is loaded in 4 passes (about 2.4 minutes).",
            "It drives 3.8 km loaded: face road, connector, an 8 % ramp, the surface road and the dump road (10.1 minutes).",
            "It tips its load at the dump edge (48 s); a bulldozer pushes the rock over.",
            "It drives back empty (8.2 minutes) and spots at the excavator again (90 s).",
        ],
        "onTheModel": "The grey-brown roads with the small light poles. From the −50 m working bench the ramps climb along "
                      "both end walls to the −20 m level, then run along the front of the internal dump. The straight "
                      "central ramp cuts through the dump down to the pit floor. Pad 3 on the rail carries this tag.",
        "teamContext": {"source": "Team presentation, slides '3D model · transport section' and 'Lighting'",
                        "items": ["Load → haul → dump cycle.",
                                  "Trucks run along the end-bench roads to the internal dump.",
                                  "On the model, the trucks move along road grooves with an LED strip under them.",
                                  "Wooden or printed poles with a small glowing wire line the roads."]},
        "keyFigures": [
            {"label": "Fleet", "value": f"{v(T, 'L61')} trucks", "sub": f"{v(T, 'L60')} per excavator"},
            {"label": "Round trip", "value": f"{v(T, 'L59')/60:.1f} min"},
            {"label": "Fleet output", "value": f"{v(T, 'L63'):,.0f} m³/h"},
            {"label": "Haulage cost", "value": f"₮{v(H, 'E4'):,.0f}/m³", "sub": "used in the total"},
        ],
        "calculations": calcs,
        "whatIf": haulage_what_if(),
        "sources": ["Workbook sheets 'DUMP SONGOLT' (truck selection), 'HURDD' (speeds), 'HAUAL BUTEL' (productivity) and 'HAUAL ZARDAL + ZARDAL' (cost)"],
    }


def haulage_what_if():
    """Inputs of the CAT 785C fleet formulas (sheet DUMP SONGOLT), so the app can redo them for other truck counts and speeds."""
    T = TRK
    cell = lambda c, unit, name: {"value": v(T, c), "unit": unit, "name": name, "ref": {"sheet": T, "sheetEn": SHEET_EN.get(T, T), "cell": c}}
    w = {
        "n": cell("L56", "", "Bucket passes per truck"), "EKf": cell("L55", "m³", "Rock in one bucket"),
        "t_load": cell("L58", "s", "Loading"), "t_spot": cell("N24", "s", "Spotting at the excavator"), "t_dump": cell("N25", "s", "Dumping"),
        "t_loaded": cell("N26", "s", "Travel loaded"), "t_empty": cell("N27", "s", "Travel empty"), "L": cell("D6", "km", "Haul distance"),
        "k_res": cell("N19", "", "Reserve factor"), "N_ex": cell("J52", "", "Working excavators"), "K_u": cell("J54", "", "Time use factor"),
        "q_f": cell("N16", "L/h", "Fuel use of one truck"), "p_f": cell("J53", "₮/L", "Diesel price"),
        "w_h": cell("D58", "₮/h", "Driver wage incl. social insurance"),
        "truckPrice": {"value": v(T, "L62") / v(T, "L61"), "unit": "₮", "name": "Price of one truck (fleet investment ÷ fleet)",
                       "ref": {"sheet": T, "sheetEn": SHEET_EN.get(T, T), "cell": "L62 / L61"}},
        "results": {"T": v(T, "L59"), "N_e": v(T, "L60"), "N": v(T, "L61"), "Q": v(T, "L63"), "Z_h": v(T, "L64"), "c": v(T, "L65")},
    }
    # the formulas the app uses must give the workbook's own results with the workbook's inputs
    x = {k: (val["value"] if isinstance(val, dict) and "value" in val else None) for k, val in w.items()}
    Tt = x["t_load"] + x["t_spot"] + x["t_dump"] + x["t_loaded"] + x["t_empty"]
    N = round(Tt / (x["t_load"] + x["t_spot"]) * x["k_res"]) * x["N_ex"]
    Q = N * 3600 * x["n"] * x["EKf"] / Tt * x["K_u"]
    I_f = N * x["truckPrice"]
    Zh = x["q_f"] * N * x["p_f"] * 1.1 + I_f / 60000 * 0.1 + I_f / (8760 * 10) + x["w_h"] * N
    r = w["results"]
    for name, mine, theirs in (("T", Tt, r["T"]), ("N", N, r["N"]), ("Q", Q, r["Q"]), ("Z_h", Zh, r["Z_h"]), ("c", Zh / Q, r["c"])):
        assert abs(mine - theirs) <= 1e-6 * max(1, abs(theirs)), f"what-if {name}: {mine} vs workbook {theirs}"
    return w

# ---------------------------------------------------------------------------------------------------------------
# NFC 4: dumping
# ---------------------------------------------------------------------------------------------------------------
def dumping():
    I = C.inp
    O = DMP
    calcs = [group("Dump size and truck traffic", [
        C.make("Dump area needed per year", "S = V · K_r / (H_d · K_u)",
               [I("V", "Waste per year", O, "E13", "m³"), I("K_r", "Swell after dumping", O, "E14", ""),
                I("H_d", "Dump tier height", O, "E6", "m"), I("K_u", "Uneven-fill factor", O, "E15", "")],
               C.res("S", "Dump area per year", O, "E12", "m²", dp=0),
               check=lambda d: d["V"] * d["K_r"] / (d["H_d"] * d["K_u"]), steps="{V} × {K_r} / ({H_d} × {K_u})",
               note=f"About {v(O, 'F12'):.0f} m × {v(O, 'F12'):.0f} m."),
        C.make("Waste arriving per hour (mine capacity)", "V_h = V / (24 · K_u · N_d)",
               [I("V", "Waste per year", O, "E13", "m³"), I("K_u", "Time use factor", O, "E18", ""),
                I("N_d", "Working days per year", O, "E17", "")],
               C.res("V_h", "Waste per hour", O, "E16", "m³/h"),
               check=lambda d: d["V"] / (24 * d["K_u"] * d["N_d"]), steps="{V} / (24 × {K_u} × {N_d})"),
        C.make("Waste arriving per hour (excavators)", "V_h,e = Q_h · N_e",
               [I("Q_h", "Excavator hourly output", O, "E20", "m³/h"), I("N_e", "Excavators", O, "E21", "")],
               C.res("V_h,e", "Waste per hour", O, "E19", "m³/h"),
               check=lambda d: d["Q_h"] * d["N_e"], steps="{Q_h} × {N_e}"),
        C.make("Trucks tipping per hour", "N_h = V_h,e · γ / q",
               [I("V_h,e", "Waste per hour", O, "E19", "m³/h"), I("γ", "Loose density used", O, "E27", "t/m³"),
                I("q", "Rock in one truck", O, "E26", "t")],
               C.res("N_h", "Trucks per hour", O, "E25", ""),
               check=lambda d: d["V_h,e"] * d["γ"] / d["q"], steps="{V_h,e} × {γ} / {q}"),
        C.make("Trucks tipping at the same time", "N_s = N_h · t / 60",
               [I("N_h", "Trucks per hour", O, "E25", ""), I("t", "Tipping and turning time", O, "E31", "min")],
               C.res("N_s", "Trucks at once", O, "E30", "", dp=2),
               check=lambda d: d["N_h"] * d["t"] / 60, steps="{N_h} × {t} / 60"),
        C.make("Length of dump edge for tipping", "L_t = N_s · l",
               [I("N_s", "Trucks at once", O, "E30", "", dp=2), I("l", "Strip width one truck needs", O, "E33", "m")],
               C.res("L_t", "Tipping length", O, "E32", "m"),
               check=lambda d: d["N_s"] * d["l"], steps="{N_s} × {l}"),
        C.make("Total working front of the dump", "L = 60 · (N_t + N_l + 0.5 · N_t)",
               [I("N_t", "Tipping sections", O, "E34", "", dp=2), I("N_l", "Levelling sections", O, "E35", "", dp=2)],
               C.res("L", "Dump front", O, "E38", "m"),
               check=lambda d: 60 * (d["N_t"] + d["N_l"] + 0.5 * d["N_t"]), steps="60 × ({N_t} + {N_l} + 0.5 × {N_t})",
               explain="The front is split into sections where trucks tip, where the dozer levels, and a reserve."),
    ]), group("Bulldozer on the dump (CAT D10)", [
        C.make("Spill cross-section from one truck", "S = V_a / B_a",
               [I("V_a", "Rock tipped from one truck", O, "E46", "m³"), I("B_a", "Truck body width", O, "E47", "m")],
               C.res("S", "Cross-section", O, "E45", "m²"),
               check=lambda d: d["V_a"] / d["B_a"], steps="{V_a} / {B_a}"),
        C.make("Blade load cross-section", "S_b = 0.5 · h² · cot θ",
               [I("h", "Blade height", O, "E51", "m"), I("θ", "Angle of the pushed rock", O, "E52", "°")],
               C.res("S_b", "Blade load", O, "E50", "m²", dp=3),
               check=lambda d: 0.5 * d["h"] ** 2 * cot(d["θ"]), steps="0.5 × {h}² × cot {θ}°"),
        C.make("Dozer pushes per truck load", "n = S′ / S_b",
               [I("S′", "Rock left on the dump top", O, "E48", "m²"), I("S_b", "Blade load", O, "E50", "m²", dp=3)],
               C.res("n", "Pushes", O, "E49", "", dp=2),
               check=lambda d: d["S′"] / d["S_b"], steps="{S′} / {S_b}"),
        C.make("Dozer work per shift", "V_sh = T_s · V_h · K_rem / 100",
               [I("T_s", "Shift length", O, "E23", "h"), I("V_h", "Waste per hour", O, "E16", "m³/h"),
                I("K_rem", "Share of rock the dozer moves", O, "E40", "%")],
               C.res("V_sh", "Dozer work", O, "E41", "m³/shift"),
               check=lambda d: d["T_s"] * d["V_h"] * d["K_rem"] / 100, steps="{T_s} × {V_h} × {K_rem} / 100"),
        table("Dump and dozer data", ["Parameter", "Value"],
              [["Dump tiers", fmt(v(O, "E5"))], ["Tier height", f"{fmt(v(O, 'E6'))} m"], ["Dump slope angle", f"{fmt(v(O, 'E9'))}°"],
               ["Stable dump angle", f"{fmt(v(O, 'E42'))}°"], ["Bulldozer", f"{v(O, 'C7')}, {fmt(v(O, 'E8'))} t, {fmt(v(O, 'E11'))} kW"],
               ["U-blade", f"{v(O, 'J16')} m high, {v(O, 'J17')} m wide, {v(O, 'J18')} m³"]],
              refs=[ref(O, "B4:J52")]),
    ])]
    return {
        "id": "dumping", "kind": "nfc", "nfc": 4, "badge": "NFC 4", "padText": "ОВООЛОХ",
        "aliases": ["4", "04", "nfc4", "nfc-4", "nfc-04", "node-04", "tag-4", "dump", "internal-dump", "spoil"],
        "title": "Internal dump",
        "subtitle": "Waste placed back inside the pit; a CAT D10 bulldozer shapes the dump",
        "pin": {"label": "4", "position": [605.0, -19.8, 212.3]},
        "meshes": ["internal_dump", "spoil_rows", "nfc_pad_4"],
        "camera": {"target": [420, -45, 160], "dir": [-0.18, 0.7, 0.69], "radius": 640},
        "summary": "All waste rock stays inside the pit. Trucks tip their loads on the upper tier at about −20 m, and a "
                   "bulldozer pushes the rock over the edge and levels the top. The dragline's spoil rows form the lower "
                   "tier. As mining moves east, the dump follows and fills the empty space.",
        "howItWorks": [
            "Trucks reverse to the dump edge and tip.",
            "A CAT D10 bulldozer pushes the rock left on top over the slope, about 4 to 5 pushes per truck load.",
            "The dump edge is split into sections for tipping, levelling and reserve.",
            "The slope stands at its natural angle of 36°; the stable overall angle is 34°.",
        ],
        "onTheModel": "The two large flat plateaus at the front of the pit are the truck-built tier, at −19.8 m. Below "
                      "them, towards the dragline cut, the ribbed rows are dragline spoil. The central ramp runs between "
                      "the two plateaus. Pad 4 on the rail carries this tag.",
        "teamContext": {"source": "Team presentation, slide '3D model · internal dump'",
                        "items": ["Waste is dumped inside the mine.",
                                  "Lower tier: rows of dragline spoil.",
                                  "Upper tier: soil carried by trucks, dumped in steps.",
                                  "The bulldozer pushes from the edge.",
                                  "As the excavation moves forward, the area behind it is filled.",
                                  "2 tiers: the truck dump sits on top of the dragline spoil."]},
        "keyFigures": [
            {"label": "Dump area per year", "value": f"{v(O, 'E12')/1e4:.1f} ha"},
            {"label": "Trucks per hour", "value": f"{v(O, 'E25'):.1f}"},
            {"label": "Dump front", "value": f"{v(O, 'E38'):.0f} m"},
            {"label": "Dozer pushes per load", "value": f"{v(O, 'E49'):.1f}"},
        ],
        "calculations": calcs,
        "sources": ["Workbook sheet 'OVOLG' (bulldozer dump calculation)"],
    }

# ---------------------------------------------------------------------------------------------------------------
# Extra stops
# ---------------------------------------------------------------------------------------------------------------
def coal_seams():
    I = C.inp
    strata = [["Topsoil", "0 to −10 m", "10 m", "Dark brown", "Excavator and trucks"],
              ["Overburden", "−10 to −20 m", "10 m", "Light tan", "Excavator and trucks"],
              ["Coal seam 1", "−20 to −30 m", "10 m", "Black", "Coal excavator"],
              ["Interburden 1", "−30 to −40 m", "10 m", "Tan", "Excavator and trucks"],
              ["Coal seam 2", "−40 to −50 m", "10 m", "Black", "Coal excavator"],
              ["Interburden 2", "−50 to −100 m", "50 m", "Grey-brown", "Dragline"],
              ["Coal seam 3", "−100 to −112 m", "12 m", "Black", "Coal excavator"]]
    props = [["Compressive strength", f"{fmt(v(UG, 'E2'))} MPa", f"{fmt(v(UG, 'E4'))} MPa"],
             ["Tensile strength", f"{fmt(v(UG, 'E3'))} MPa", f"{fmt(v(UG, 'E5'))} MPa"],
             ["Density", f"{fmt(v(UG, 'E6'))} t/m³", f"{fmt(v(UG, 'E7'))} t/m³"],
             ["Shear strength (sheet)", f"{v(UG, 'E8'):.2f} MPa", f"{v(UG, 'E9'):.2f} MPa"],
             ["Brittleness σc/σt (sheet)", f"{v(UG, 'E10'):.2f}", f"{v(UG, 'E11'):.2f}"],
             ["Hardness f (sheet)", f"{v(UG, 'E12'):.2f}", f"{v(UG, 'E13'):.2f}"]]
    calcs = [group("Layers and rock", [
        table("Layers in the model", ["Layer", "Depth", "Thickness", "Colour", "Removed by"], strata,
              note="Depths from the model specs (v11). The workbook uses 10 m for every coal seam and waste layers of 10, 20 and 50 m."),
        table("Rock properties", ["Property", "Coal", "Waste (soil)"], props, refs=[ref(UG, "B2:F13")]),
        C.make("Brittleness", "m = σ_c / σ_t",
               [I("σ_c", "Compressive strength", UG, "E4", "MPa"), I("σ_t", "Tensile strength", UG, "E5", "MPa")],
               C.res("m", "Brittleness (sheet row 5, first value)", UG, "E10", "", dp=2),
               check=lambda d: d["σ_c"] / d["σ_t"], steps="{σ_c} / {σ_t}"),
        C.make("Hardness coefficient (waste)", "f = σ_c / 30 + √(σ_c / 3)",
               [I("σ_c", "Compressive strength of waste", UG, "E4", "MPa")],
               C.res("f", "Hardness coefficient", UG, "E13", "", dp=2),
               check=lambda d: d["σ_c"] / 30 + math.sqrt(d["σ_c"] / 3), steps="{σ_c} / 30 + √({σ_c} / 3)"),
    ]), group("Coal production", [
        C.make("Annual coal output", "Q = A · h · L_f · n",
               [I("A", "Working area width", UG, "E21", "m"), I("h", "Coal bench height", UG, "E15", "m"),
                I("L_f", "Front length", UG, "E20", "m"), I("n", "Coal seams", UG, "E14", "")],
               C.res("Q", "Coal per year", UG, "E23", "m³/yr"),
               check=lambda d: d["A"] * d["h"] * d["L_f"] * d["n"], steps="{A} × {h} × {L_f} × {n}"),
        C.make("Annual coal output in tonnes", "Q_t = Q · γ_coal",
               [I("Q", "Coal per year", UG, "E23", "m³/yr"), I("γ_coal", "Coal density", UG, "E6", "t/m³")],
               C.res("Q_t", "Coal per year", UG, "F23", "t/yr"),
               check=lambda d: d["Q"] * d["γ_coal"], steps="{Q} × {γ_coal}"),
        C.make("Coal digging cost (CAT 6030)", "c = Z / (3 · Q_sh)",
               [I("Z", "Cost per shift (3 machines)", EXC, "E45", "₮"), I("Q_sh", "Shift output of one machine", EXC, "E16", "m³")],
               C.res("c", "Cost per m³ of coal", EXC, "E44", "₮/m³", dp=1),
               check=lambda d: d["Z"] / (3 * d["Q_sh"]), steps="{Z} / (3 × {Q_sh})"),
    ])]
    return {
        "id": "coal-seams", "kind": "stop", "badge": "Stop A", "aliases": ["a", "coal", "seams", "geology", "layers"],
        "title": "Coal seams and rock",
        "subtitle": "Three horizontal coal seams under 112 m of layered rock",
        "pin": {"label": "A", "position": [605.0, -20.0, -762.7]},
        "meshes": ["coal_seams"],
        "camera": {"target": [450, -40, -600], "dir": [-0.12, 0.84, 0.53], "radius": 780},
        "summary": "The mine has three flat coal seams. The waste between them (overburden and interburden) has to be "
                   "removed before the coal can be dug. How strong and heavy each rock is decides how hard it is to dig "
                   "and how much a truck carries.",
        "howItWorks": [
            "Seams 1 and 2 lie in the upper 50 m and are reached by the stepped excavator benches.",
            "Seam 3 lies under 50 m of interburden, which the dragline strips.",
            "On the model every surface is painted with the colour of the rock just below it, so the bench floors show the layers.",
        ],
        "onTheModel": "The black bands: seam 1 (−20 to −30 m) and seam 2 (−40 to −50 m) on the east benches, and seam 3 "
                      "(−100 to −112 m), the floor of the dragline cut.",
        "teamContext": {"source": "Team presentation, slide 'System structure'",
                        "items": ["Transport part (upper layers): excavators dig, trucks carry the soil to the dump.",
                                  "Non-transport part (lower layer): the soil above the lower seam is stripped by dragline."]},
        "keyFigures": [
            {"label": "Coal seams", "value": "3"},
            {"label": "Coal per year", "value": f"{v(UG, 'F23')/1e6:.0f} Mt"},
            {"label": "Coal density", "value": f"{fmt(v(UG, 'E6'))} t/m³"},
            {"label": "Coal strength", "value": f"{fmt(v(UG, 'E2'))} MPa"},
        ],
        "calculations": calcs,
        "sources": ["Workbook sheet 'ugugdul' (input data)", "Model specs v11 (layer depths and colours)"],
    }

def central_ramp():
    I = C.inp
    calcs = [group("Ramp grade", [
        C.make("Grade of the central ramp", "i = Δh / L",
               [I("Δh", "Height difference (pit edge to floor)", value=112, unit="m"),
                I("L", "Ramp length (x = 370.9 to 1,207.1 m in the DWG)", value=round(1207.1 - 370.9, 1), unit="m")],
               C.res("i", "Grade", value=round(112 / (1207.1 - 370.9) * 100, 2), unit="%", dp=1),
               check=lambda d: round(d["Δh"] / d["L"] * 100, 2), steps="{Δh} / {L} × 100",
               explain="Measured on the model drawing (specs v11)."),
        C.make("Design ramp grade in the speed sheet", "i_d",
               [I("i_d", "Ramp (trench) road grade", SPD, "D6", "%")],
               C.res("i_d", "Design grade", SPD, "D6", "%"),
               check=lambda d: d["i_d"], steps="{i_d}"),
        C.make("Road length needed at the design grade", "L_d = Δh / i_d",
               [I("Δh", "Height to climb", value=112, unit="m"), I("i_d", "Design grade", SPD, "D6", "%")],
               C.res("L_d", "Ramp length at 8 %", value=112 / (v(SPD, "D6") / 100), unit="m", dp=0),
               check=lambda d: d["Δh"] / (d["i_d"] / 100), steps="{Δh} / ({i_d} / 100)"),
        table("Downhill speed by grade (speed sheet)", ["Grade, %", "Downhill speed, km/h"],
              [["0–6", "48–56"], ["7–8", "33–40"], ["9–10", "27–32"], ["11–12", "21–25"], ["over 12", "under 21"]],
              refs=[ref(SPD, "K46:M51")], note="At 13.4 % the central ramp falls in the 'over 12 %' row."),
    ])]
    return {
        "id": "central-ramp", "kind": "stop", "badge": "Stop B", "aliases": ["b", "ramp", "main-ramp"],
        "title": "Central ramp",
        "subtitle": "One straight haul road from the pit edge to the −112 m floor",
        "pin": {"label": "B", "position": [0.0, -48.7, 162.3]},
        "meshes": ["central_ramp"],
        "camera": {"target": [0, -60, 60], "dir": [0.4, 0.72, 0.56], "radius": 580},
        "summary": "A ramp is a sloping road that lets trucks drive in and out of the pit. The central ramp runs in one "
                   "straight line from the front edge of the pit, between the two dump plateaus, down to the floor of the "
                   "dragline cut.",
        "howItWorks": [
            "Grade = height difference ÷ length. Steeper ramps are shorter but slower and harder on engines and brakes.",
            "The truck speed sheet designs ramps at 8 %; the central ramp on the model falls 112 m in 836 m, 13.4 %.",
            "At grades over 12 % the speed sheet limits loaded trucks going downhill to under 21 km/h.",
        ],
        "onTheModel": "The straight light strip between the two dump plateaus. In version 11 of the model, ten points on its "
                      "edges that sat below the ramp line were moved back, so the ramp now falls evenly with no dip at the top.",
        "teamContext": None,
        "keyFigures": [
            {"label": "Grade", "value": "13.4 %"},
            {"label": "Design grade", "value": f"{fmt(v(SPD, 'D6'))} %"},
            {"label": "Length", "value": "836 m"},
            {"label": "Drop", "value": "112 m"},
        ],
        "calculations": calcs,
        "sources": ["Model specs v11 (central ramp fix)", "Workbook sheet 'HURDD' (speeds)"],
    }

def road_upkeep():
    I = C.inp
    G, GC = GRW, GRC
    calcs = [group("Grader output", [
        C.make("Effective blade width", "L_e = L_b · cos α",
               [I("L_b", "Blade length", G, "E11", "m"), I("α", "Blade angle", G, "E12", "°")],
               C.res("L_e", "Width cleared per pass", G, "E10", "m"),
               check=lambda d: d["L_b"] * math.cos(math.radians(d["α"])), steps="{L_b} × cos {α}°"),
        C.make("Hourly output", "Q_h = v · (L_e − L_o) · 1000 · K_w",
               [I("v", "Working speed", G, "E9", "km/h"), I("L_e", "Effective blade width", G, "E10", "m"),
                I("L_o", "Overlap", G, "E13", "m"), I("K_w", "Working-ability factor", G, "E14", "")],
               C.res("Q_h", "Area graded per hour", G, "E8", "m²/h", dp=0),
               check=lambda d: d["v"] * (d["L_e"] - d["L_o"]) * 1000 * d["K_w"], steps="{v} × ({L_e} − {L_o}) × 1000 × {K_w}"),
        C.make("Shift output", "Q_sh = Q_h · 12 · K_u · K_mv",
               [I("Q_h", "Hourly output", G, "E8", "m²/h"), I("K_u", "Time use factor", G, "E27", ""),
                I("K_mv", "Movement factor", G, "E16", "")],
               C.res("Q_sh", "Area per shift", G, "E15", "m²/shift", dp=0),
               check=lambda d: d["Q_h"] * 12 * d["K_u"] * d["K_mv"], steps="{Q_h} × 12 × {K_u} × {K_mv}"),
        C.make("Road area to grade per shift", "S = S_yr / (n_s · 350)",
               [I("S_yr", "Road area per year", G, "E6", "m²"), I("n_s", "Shifts per day", G, "E18", "")],
               C.res("S", "Area per shift", G, "E22", "m²", dp=0),
               check=lambda d: d["S_yr"] / (d["n_s"] * 350), steps="{S_yr} / ({n_s} × 350)"),
        C.make("Graders needed", "N = S · n_t / Q_sh · k_res",
               [I("S", "Area per shift", G, "E22", "m²"), I("n_t", "Passes per day", G, "E23", ""),
                I("Q_sh", "Shift output", G, "E15", "m²"), I("k_res", "Reserve factor", G, "E25", "")],
               C.res("N", "Graders (ratio)", G, "E24", ""),
               check=lambda d: d["S"] * d["n_t"] / d["Q_sh"] * d["k_res"], steps="{S} × {n_t} / {Q_sh} × {k_res}",
               note="Rounded up to 1 grader."),
    ]), group("Grader cost (CAT 16M)", [
        C.make("Cost per shift", "Z = (wage + social insurance + depreciation + fuel + oil + maintenance + tyres) · 1.1",
               [I("wage", "Driver wage (₮4.5 M/month ÷ 14)", GC, "E10", "₮"), I("si", "Social insurance (27 %)", GC, "E13", "₮"),
                I("dep", "Depreciation (US$1.335 M × 3,600 ₮/$, 10 years)", GC, "E15", "₮"),
                I("fuel", "Fuel (35 L/h × ₮4,500 × 12 h × 0.83)", GC, "E17", "₮"), I("oil", "Oil (20 % of fuel)", GC, "E20", "₮"),
                I("rep", "Maintenance", GC, "E21", "₮"), I("tyres", "Tyres (6 tyres, 4,000 h life)", GC, "E27", "₮")],
               C.res("Z", "Cost per shift", GC, "E9", "₮/shift", dp=0),
               check=lambda d: (d["wage"] + d["si"] + d["dep"] + d["fuel"] + d["oil"] + d["rep"] + d["tyres"]) * 1.1,
               steps="({wage} + {si} + {dep} + {fuel} + {oil} + {rep} + {tyres}) × 1.1"),
        C.make("Cost per year", "Z_yr = Z · n_sh · N",
               [I("Z", "Cost per shift", GC, "E9", "₮"), I("n_sh", "Shifts per year", GC, "E7", ""), I("N", "Graders", GC, "E8", "")],
               C.res("Z_yr", "Cost per year", GC, "E6", "₮/yr", dp=0),
               check=lambda d: d["Z"] * d["n_sh"] * d["N"], steps="{Z} × {n_sh} × {N}"),
        C.make("Cost per square metre of road", "c = Z_yr / S_sh / n_sh",
               [I("Z_yr", "Cost per year", GC, "E6", "₮"), I("S_sh", "Road area per shift", GC, "E5", "m²"),
                I("n_sh", "Shifts per year", GC, "E7", "")],
               C.res("c", "Cost per m²", GC, "E4", "₮/m²", dp=1),
               check=lambda d: d["Z_yr"] / d["S_sh"] / d["n_sh"], steps="{Z_yr} / {S_sh} / {n_sh}"),
    ])]
    return {
        "id": "road-upkeep", "kind": "stop", "badge": "Stop C", "aliases": ["c", "grader", "roads", "auxiliary"],
        "title": "Road maintenance",
        "subtitle": "One CAT 16M motor grader keeps the haul roads smooth",
        "pin": {"label": "C", "position": [1110.0, -34.7, -131.5]},
        "meshes": ["haul_roads", "central_ramp"],
        "camera": {"target": [900, -40, 20], "dir": [-0.45, 0.7, 0.56], "radius": 620},
        "summary": "A motor grader scrapes and levels the haul roads so trucks can drive at speed and their tyres last "
                   "longer. The team worked out that one CAT 16M can grade all 12.6 million m² of road a year.",
        "howItWorks": [
            "The grader drives along the road at about 12 km/h with its 5.5 m blade turned at 40°.",
            "Each pass clears about 4.2 m; neighbouring passes overlap by 0.6 m.",
            "The whole road network is graded once a day.",
        ],
        "onTheModel": "The haul roads on both end walls and along the dump, shown here on the south (right) end wall.",
        "teamContext": None,
        "keyFigures": [
            {"label": "Graded per hour", "value": f"{v(G, 'E8'):,.0f} m²"},
            {"label": "Graders", "value": "1"},
            {"label": "Cost per year", "value": money(v(GC, "E6"))},
            {"label": "Cost per m²", "value": f"₮{v(GC, 'E4'):,.0f}"},
        ],
        "calculations": calcs,
        "sources": ["Workbook sheets 'tuslah pro' (grader work) and 'tuslah pro zardal' (grader cost)"],
    }

def lighting():
    calcs = [group("Measured on the 3D model", [
        table("Light poles", ["Item", "Value"],
              [["Poles", "30 (15 in section LS-N, 15 in section LS-S)"],
               ["Route at each end", "−50 m working bench → end-wall ramps → −20 m end-wall bench → −20 m road along the dump"],
               ["Spacing on the model", "about 9.8 mm (≈ 122 m in the real mine)"],
               ["Pole on the model", "post Ø1.3 → Ø1.0 mm, 4.6 mm tall, lamp ball Ø1.7 mm; 5.9 mm in all"],
               ["Scale", "not to scale; enlarged so they can be printed and seen"],
               ["Printing", "fine layers (0.08–0.12 mm) or a 0.2–0.25 mm nozzle for the posts"]]),
        table("Lighting plan from the presentation", ["Where", "What"],
              [["Road grooves", "LED strip under the moving dump trucks"],
               ["Along the roads", "wooden or printed poles with a small glowing wire"],
               ["Frame and mine", "LED strip around the frame and lighting towers"],
               ["Budget", "₮60,000"]]),
    ])]
    return {
        "id": "lighting", "kind": "stop", "badge": "Stop D", "aliases": ["d", "lights", "poles", "light-poles"],
        "title": "Mine lighting",
        "subtitle": "30 light poles along the haul roads",
        "pin": {"label": "D", "position": [-731.8, 53.0, 476.5]},
        "meshes": ["light_poles_north", "light_poles_south"],
        "camera": {"target": [-760, -20, 330], "dir": [0.25, 0.55, 0.8], "radius": 560},
        "summary": "Lighting lets the mine work two 12-hour shifts a day, around the clock. On the model the poles are tiny "
                   "printed posts with a white lamp on top, placed along the roads the trucks use at night.",
        "howItWorks": [
            "Poles stand along the outer edge of the haul road, about every 120 m.",
            "Section LS-N lights the north (left) end and LS-S the south (right) end.",
        ],
        "onTheModel": "The small dark posts with white lamp balls along both end walls and along the road in front of the dump.",
        "teamContext": {"source": "Team presentation, slide 'Lighting'",
                        "items": ["In the road grooves: an LED strip under the moving dump trucks.",
                                  "Along the roads: wooden or printed poles with a small glowing wire.",
                                  "Frame and mine: LED around the frame to highlight the model, and lighting towers.",
                                  "Lighting budget ₮60,000."]},
        "keyFigures": [{"label": "Poles", "value": "30"}, {"label": "Sections", "value": "2"},
                       {"label": "Spacing", "value": "≈122 m"}, {"label": "Shifts", "value": "2 × 12 h"}],
        "calculations": calcs,
        "sources": ["Model specs v11 (light poles)", "Measured on the STL", "Team presentation, lighting slide"],
    }


# ---------------------------------------------------------------------------------------------------------------
# Review notes (workbook audit, 2026-11-29). Shown in the app only with ?review=1. Numbers marked "≈" are recomputed
# from the workbook's own inputs with the change described.
# ---------------------------------------------------------------------------------------------------------------
REVIEW = {
    "overview": [
        ("fix", "Total cost: the haulage line uses ₮8,616/m³ (fleet cost ÷ 6.5 Mm³) × 15 Mm³ = ₮129.2 bn, 2.3 times the fleet's own yearly cost on the haulage sheet (₮56.0 bn). With ₮56.0 bn the total is ≈ ₮100.3 bn, ≈ ₮8,360 per tonne of coal."),
        ("fix", "Annual volumes: coal assumes all 3 seams advance 100 m a year, but the dragline stripping above seam 3 uses 50 m. Either the dragline strips 12.5 Mm³ (ratio ≈ 1.67 m³/t) or seam 3 gives half the coal (6.25 Mm³ in all, ratio ≈ 1.375 m³/t)."),
        ("check", "13 cells read from two other files (a 'process (3).xlsx' in another user's Downloads and 'Copy of process op.xlsx' on OneDrive). They hold frozen values, for example a 6.5 Mm³ capacity, instead of this workbook's 7.5 Mm³."),
        ("minor", "Drilling and blasting and the dump bulldozer have no cost in the total."),
    ],
    "dig-load": [
        ("fix", "Electricity (and the 15 % oil that follows it) is counted for one excavator, while wages, depreciation and repairs are for three. For three machines: ≈ ₮2,182/m³ (CAT 6040) and ≈ ₮2,012/m³ (CAT 6030) instead of ₮1,328 and ₮1,128."),
        ("fix", "With the reserve factor the sheet needs 3.38 coal and 3.15 waste excavators, which round up to 4 each. Even without reserve, 3 CAT 6030 dig 7.32 Mm³ a year, 97.6 % of the 7.5 Mm³ plan."),
        ("check", "Bench height (cells E5, M5) comes from another file ([1]ugugdul!E4 = 10). In this workbook ugugdul!E4 is the waste strength, 50 MPa; the bench height is ugugdul!E15."),
        ("minor", "The CAT 6040 cycle reuses the 15 m³ fill time (9.81 s); for 22 m³ the same formula gives 10.05 s (cycle 43.45 s)."),
        ("minor", "Annual output by machine hours applies the 0.8 readiness factor twice (it is already inside the 5,657 h)."),
    ],
    "dragline": [
        ("fix", "Shift output multiplies by the 2 h break time (E46) as if it were a factor. With a 10 h working shift it is ≈ 15,484 m³/shift, not 37,161. As written, one day's output equals 30.8 hours of full-rate digging; the day and year formulas also apply 0.83 again."),
        ("fix", "The selected dumping radius, 102 m, is below the 117.9 m the sheet requires (its own check F19 is FALSE). The formula also subtracts a constant 30 m; without it the requirement is 147.9 m."),
        ("check", "Hourly output multiplies by the swell factor 1.35 and by the rehandling coefficient 0.40. The usual form divides by the swell factor, which gives ≈ 2,754 m³/h before any rehandling allowance."),
        ("check", "The average swing time is 2.2 s for a 91° swing, which is very short for a dragline with a 50 m³ bucket (the presentation's example used a 60 s cycle)."),
        ("check", "Repair factor 5.4×10⁻⁵ is 10 times the excavators' 5.5×10⁻⁶ and makes repairs 69 % of the shift cost. With 5.4×10⁻⁶ the unit cost is ≈ ₮1,378/m³."),
        ("check", "The swell factor in the geometry (E9 = 1.6) is linked to the coal density cell ugugdul!E6; the output uses 1.35. The block length is 1,050 m here and 2,500 m in the input data (a strip would take ≈ 110 days, not 46)."),
    ],
    "haulage": [
        ("fix", "Loading time uses the coal backhoe's cycle (35.39 s) for the waste trucks, which the CAT 6040 loads (43.21 s). With 43.21 s: trip 23.4 min, 6 trucks per excavator, 18 trucks, ≈ ₮2,284/m³. The CAT 785C still ranks first."),
        ("fix", "The haulage cost sheet (₮8,616/m³, used in the total) is built for 18 CAT 777E trucks (₮3.514 bn each, 50 L/h) and 6.5 Mm³ a year, not for the 21 CAT 785C chosen on the selection sheet. Its fleet cost per shift (78,877,247) is typed in, = 18 × 4,382,069."),
        ("check", "The truck comparison uses rock of 2.7 t/m³ (input data: 2.2) and two swell factors (1.3 for five trucks, 1.6 for four). Tyre cost (row 39) is empty, so tyres are missing from the comparison."),
        ("check", "Selection costs are per loose m³ in the body; per bank m³ (× 1.45) the CAT 785C costs ≈ ₮3,238/m³. Depreciation uses 8,760 h a year; trucks work about 7,070 h."),
        ("minor", "Speeds: empty trucks on the surface road are slower (18.2 km/h) than loaded (25 km/h); the empty ramp speed 31.0 km/h is above the 30 km/h ramp limit. Average speeds are simple averages; distance-weighted they are 22.6 and 27.9 km/h."),
        ("minor", "Productivity sheet: output multiplies the payload by K_s·K_f (+17 %), and 92 t of this rock is 72.5 m³ loose, more than the 60.2 m³ body."),
    ],
    "dumping": [
        ("fix", "The 'loose density' (E27 = 1.3) is linked to the coal swell factor. Waste loose density is 2.2 / 1.45 ≈ 1.52 t/m³."),
        ("check", "Typed values: 6.5 Mm³ a year (E13), excavator output 409.3 m³/h (E20, the excavator sheet gives 747.7) and the spill area 9.86 m² (E48). The truck data (60.2 m³, 6.105 m body, 97.5 t) are for the CAT 777E, not the CAT 785C."),
        ("check", "F48 has a misplaced bracket (the cot difference sits inside COT), so it returns 106 m²; that is why E48 was typed."),
        ("minor", "The rock type reads 'granodiorite-porphyry' (from another template). The sheet's note says 2 pushes; the formula gives 4.39."),
    ],
    "coal-seams": [
        ("fix", "Rows 4–6 of the input sheet mix the coal and waste columns. Consistent values: coal brittleness 8.30, shear strength 9.63 MPa, f 4.91; waste 7.46, 12.79 MPa, 5.75."),
        ("minor", "Layer thicknesses differ: workbook seams 10/10/10 m and waste 10/20/50 m; model seams 10/10/12 m and waste 20/10/50 m; presentation seams 11/11/22 m."),
    ],
    "road-upkeep": [
        ("check", "Social insurance here is 27 % (other sheets 12.5–13.5 %); the road area (12,614,000 m²) is typed in from another file; working days are 320 here and 350 elsewhere."),
    ],
    "central-ramp": [
        ("check", "The central ramp (13.4 %) is steeper than the 8 % design grade used for truck speeds."),
    ],
}

# ---------------------------------------------------------------------------------------------------------------
def main():
    nodes = [overview(), dig_load(), dragline(), haulage(), dumping(), coal_seams(), central_ramp(), road_upkeep(), lighting()]
    for n in nodes:
        if n["id"] in REVIEW:
            n["review"] = [{"level": lvl, "text": txt} for lvl, txt in REVIEW[n["id"]]]
    n_calc = sum(1 for n in nodes for g in n["calculations"] for it in g["items"] if "formula" in it)
    n_ver = sum(1 for n in nodes for g in n["calculations"] for it in g["items"] if it.get("verified"))
    data = {
        "schema": "open-pit-nfc/nodes@1",
        "generated": datetime.date.today().isoformat(),
        "project": {
            "name": "Open Pit Project",
            "course": "Open-pit mining technology, independent work 1 and 2",
            "description": "Interactive companion to the 3D-printed model of an open-pit coal mine.",
            "workbook": "il uurhai/tootsoo/dahij zasav alf.xlsx",
        },
        "model": {
            "file": "model/open-pit.glb",
            "units": "metres (real mine), Y up, ground level y = 0",
            "scale": 12500,
            "fromPrint": "x = (X − 101.602) × 12.5, y = (Z − 14.0) × 12.5, z = −(Y − 74.983) × 12.5 with X, Y, Z in print millimetres",
            "zones": {
                "east_benches": "Working benches on the east side, 0 to −50 m (waste faces)",
                "coal_seams": "All coal faces: seams 1, 2 and 3",
                "dragline_cut": "The −50 m dragline bench and the cut down to −100 m",
                "spoil_rows": "Dragline spoil rows (lower tier of the internal dump)",
                "internal_dump": "Truck-built tier of the internal dump at −19.8 m",
                "haul_roads": "End-wall ramps and the −20 m road along the dump",
                "central_ramp": "Straight central ramp, 13.4 %",
                "pit_rim_walls": "Ground surface, west wall and end walls",
                "light_poles_north": "15 light poles, section LS-N",
                "light_poles_south": "15 light poles, section LS-S",
                "nfc_rail": "Tilted NFC rail at the front",
                "nfc_pad_1": "Pad 1 on the rail (digging and loading)", "nfc_pad_2": "Pad 2 (dragline)",
                "nfc_pad_3": "Pad 3 (haulage)", "nfc_pad_4": "Pad 4 (dumping)",
                "project_name": "Raised 'OPEN PIT PROJECT' lettering", "base": "Base and outer sides",
            },
        },
        "stats": {"calculations": n_calc, "verifiedAgainstWorkbook": n_ver},
        "settings": {"reviewNotes": "Shown only when the address has review=1, for example ?tag=dragline&review=1"},
        "nodes": nodes,
    }
    out = os.path.join(ROOT, "data", "nodes.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"wrote {out}: {len(nodes)} stops, {n_calc} formula cards ({n_ver} re-computed and matched to the workbook)")

if __name__ == "__main__":
    main()
