#!/usr/bin/env python3
"""Importa la estructura del Excel de la porra a JSON para la web.

Uso:
    python scripts/import_excel.py Excel-Mundial-2026.xlsx

Genera:
    src/data/tournamentData.json
    api/data/tournamentData.json
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path
from zipfile import ZipFile
import xml.etree.ElementTree as ET

NS = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_to_idx(col: str) -> int:
    n = 0
    for c in col:
        n = n * 26 + ord(c.upper()) - 64
    return n - 1


def cell_to_rc(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    if not m:
        raise ValueError(f"Referencia de celda no válida: {ref}")
    return int(m.group(2)) - 1, col_to_idx(m.group(1))


def load_shared_strings(zf: ZipFile) -> list[str]:
    if "xl/sharedStrings.xml" not in zf.namelist():
        return []
    root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
    strings = []
    for si in root.findall("main:si", NS):
        strings.append("".join(t.text or "" for t in si.findall(".//main:t", NS)))
    return strings


def load_sheets(zf: ZipFile) -> dict[str, str]:
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    relmap = {rel.attrib["Id"]: rel.attrib["Target"] for rel in rels}
    workbook = ET.fromstring(zf.read("xl/workbook.xml"))
    rel_id_key = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    sheets = {}
    for sheet in workbook.findall("main:sheets/main:sheet", NS):
        target = relmap[sheet.attrib[rel_id_key]].lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        sheets[sheet.attrib["name"]] = target
    return sheets


def read_sheet(zf: ZipFile, sheet_path: str, shared_strings: list[str]) -> dict[tuple[int, int], object]:
    root = ET.fromstring(zf.read(sheet_path))
    cells = {}
    for c in root.findall(".//main:c", NS):
        ref = c.attrib.get("r")
        if not ref:
            continue
        row, col = cell_to_rc(ref)
        cell_type = c.attrib.get("t")
        value_el = c.find("main:v", NS)
        inline_el = c.find("main:is", NS)
        value = None
        if cell_type == "s" and value_el is not None:
            value = shared_strings[int(value_el.text)]
        elif cell_type == "inlineStr" and inline_el is not None:
            value = "".join(t.text or "" for t in inline_el.findall(".//main:t", NS))
        elif cell_type == "b" and value_el is not None:
            value = value_el.text == "1"
        elif value_el is not None:
            raw = value_el.text
            if raw is None:
                value = None
            elif re.fullmatch(r"-?\d+(\.\d+)?", raw):
                value = float(raw)
                if value.is_integer():
                    value = int(value)
            else:
                value = raw
        cells[(row, col)] = value
    return cells


def excel_serial_to_iso(value: object) -> str | None:
    if value in (None, ""):
        return None
    dt = datetime(1899, 12, 30) + timedelta(days=float(value))
    return dt.strftime("%Y-%m-%dT%H:%M:%S+02:00")


def round_name(stage: object) -> str:
    return {
        "J1": "Jornada 1",
        "J2": "Jornada 2",
        "J3": "Jornada 3",
        "1/16": "Dieciseisavos",
        "1/8": "Octavos",
        "1/4": "Cuartos",
        "1/2": "Semifinales",
        "3-4": "3º y 4º puesto",
        "F": "Final",
    }.get(str(stage), str(stage))


def build_data(excel_path: Path) -> dict:
    with ZipFile(excel_path) as zf:
        shared_strings = load_shared_strings(zf)
        sheets = load_sheets(zf)
        wc = read_sheet(zf, sheets["WORLDCUP"], shared_strings)
        pool = read_sheet(zf, sheets["Pool"], shared_strings)

    groups = {}
    for row in range(0, 100):
        if wc.get((row, 0)) == "NombreEquipo" and wc.get((row, 1)):
            group = str(wc[(row, 1)])
            groups[group] = [str(wc[(rr, 0)]) for rr in range(row + 1, row + 5) if wc.get((rr, 0))]

    team_to_group = {team: group for group, teams in groups.items() for team in teams}
    matches = []
    for (row, col), value in list(wc.items()):
        if col != 33 or not isinstance(value, int) or not 1 <= value <= 104:
            continue
        raw_stage = wc.get((row, 22))
        round_code = wc.get((row, 25))
        home = wc.get((row, 26))
        away = wc.get((row, 31))
        if not home or not away:
            continue
        is_group = value <= 72
        group = (team_to_group.get(str(home)) or team_to_group.get(str(away))) if is_group else None
        stage = round_code if is_group else raw_stage
        matches.append({
            "id": value,
            "stage": str(stage),
            "stageName": round_name(stage),
            "phase": "groups" if is_group else "knockout",
            "group": group,
            "dateTime": excel_serial_to_iso(wc.get((row, 23))),
            "home": str(home),
            "away": str(away),
            "homeFlag": wc.get((row, 27)) or "",
            "awayFlag": wc.get((row, 30)) or "",
        })
    matches.sort(key=lambda item: item["id"])

    qualification_slots = []
    for row in range(129, 161):
        code = pool.get((row, 2))
        label = pool.get((row, 1))
        if code:
            qualification_slots.append({"code": str(code), "label": str(label or "Clasificado")})

    honor_key_map = {
        "🥇Campeón": "champion",
        "🥈Subcampeón": "runnerUp",
        "🥉3º puesto": "thirdPlace",
        "Bota de Oro  (máximo goleador)": "goldenBoot",
        "Bota de Plata (2º máximo goleador)": "silverBoot",
        "Bota de Bronce (3º máximo goleador)": "bronzeBoot",
        "Balón de Oro  (mejor jugador)": "goldenBall",
        "Balón de Plata (2º mejor jugador)": "silverBall",
        "Balón de Bronce (3º mejor jugador)": "bronzeBall",
    }
    honors = []
    for row in range(249, 258):
        label = pool.get((row, 1))
        default = pool.get((row, 2))
        if label:
            honors.append({"key": honor_key_map.get(str(label), str(label)), "label": str(label), "default": str(default or "")})

    return {
        "title": "Porra Mundial USA/MEX/CAN 2026",
        "source": f"{excel_path.name} / hoja Pool y WORLDCUP",
        "timezone": "Europe/Madrid",
        "groups": groups,
        "matches": matches,
        "qualificationSlots": qualification_slots,
        "thirdPlaceSlotCodes": sorted({slot["code"] for slot in qualification_slots if slot["code"].startswith("3")}),
        "honors": honors,
        "scoringRules": {
            "exactScore": 3,
            "correctOutcome": 1,
            "knockoutWinner": 2,
            "groupExactPosition": 2,
            "qualifiedExactTeam": 2,
            "champion": 8,
            "runnerUp": 5,
            "thirdPlace": 4,
            "award": 3,
        },
    }


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Uso: python scripts/import_excel.py ruta/al/Excel-Mundial-2026.xlsx")
    root = Path(__file__).resolve().parents[1]
    data = build_data(Path(sys.argv[1]))
    for output in [root / "src/data/tournamentData.json", root / "api/data/tournamentData.json"]:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"OK -> {output}")
    print(f"Importados {len(data['matches'])} partidos y {sum(len(v) for v in data['groups'].values())} equipos.")


if __name__ == "__main__":
    main()
