#!/usr/bin/env python3
"""
Concilia transações manuais classificadas com transações brutas do Pluggy
para gerar um dataset de treino sem depender da categoria
automática fornecida pelo Pluggy

Etapas de pareamento:
  - Passo 1 (1:1 exato): mesma data e valor dentro da tolerância (apenas pares únicos).
  - Passo 2 (1:1 janela): diferença de até `--max-days` dias e mesmo valor (melhor par único).
  - Passo 3 (2:1 soma): 2 pagamentos do Pluggy somados em 1 lançamento manual
    (desativável com `--no-group-2to1`).
  - Casos ambíguos ou sem correspondência são exportados separadamente em
    `match_report.json` para revisão manual.

Fontes de dados do Pluggy:
  - Arquivo local JSON via `--pluggy`.
  - Consulta direta à API via `--fetch-pluggy` (requer `PLUGGY_CLIENT_ID`,
    `PLUGGY_CLIENT_SECRET` e `PLUGGY_ITEM_ID`; período padrão de 2026-01-01 a
    2026-11-30, ajustável com `--from-date` / `--to-date`).

Saídas geradas em `--out-dir`:
  - `training_dataset.parquet`: amostras conciliadas prontas para treino.
  - `match_report.json`: resumo numérico, ambiguidades e não pareadas.

Dependências:
  - Apenas stdlib do Python 3.10+ para conciliação e chamada à API.
  - `pyarrow` apenas para gravar `training_dataset.parquet`.

Exemplo de uso:
  python ml/src/match_pluggy_training.py \\
    --manual ml/data/raw/financeiro-completo.json \\
    --pluggy ml/data/raw/pluggy_2026_jan_nov.json \\
    --out-dir ml/data/processed
"""

from __future__ import annotations

import argparse
import json
import os
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any

PLUGGY_BASE_URL = "https://api.pluggy.ai"
DEFAULT_FROM_DATE = "2026-01-01"
DEFAULT_TO_DATE = "2026-11-30"


def strip_accents(value: str) -> str:
    return "".join(
        ch
        for ch in unicodedata.normalize("NFD", value)
        if unicodedata.category(ch) != "Mn"
    )


def norm_key(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", strip_accents(str(value)).lower()).strip()


def parse_iso_date(value: Any) -> date | None:
    if not value:
        return None
    text = str(value).strip()[:10]
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError:
        return None


def round_cents(value: Any) -> float | None:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if num != num:  # NaN
        return None
    return round(num, 2)


@dataclass
class ManualTx:
    id: str
    title: str
    type: str  # "expense" | "income"
    amount: float
    tx_date: date
    category_name: str
    category_id: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class PluggyTx:
    id: str
    description: str
    raw_description: str
    merchant_name: str
    payer_name: str
    mcc: str | None
    type: str  # "expense" | "income"
    amount: float
    tx_date: date  # prefers purchaseDate when available
    posted_date: date
    purchase_date: date | None
    account_type: str  # "BANK" | "CREDIT"
    raw: dict[str, Any] = field(default_factory=dict)


def _pluggy_get_json(url: str, api_key: str) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"X-API-KEY": api_key})
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise SystemExit(
            f"Erro HTTP {exc.code} ao consultar Pluggy ({url}): {body}"
        ) from exc


def fetch_pluggy_raw_transactions(
    *,
    from_date: str = DEFAULT_FROM_DATE,
    to_date: str = DEFAULT_TO_DATE,
    base_url: str = PLUGGY_BASE_URL,
) -> list[dict[str, Any]]:
    client_id = os.environ["PLUGGY_CLIENT_ID"]
    client_secret = os.environ["PLUGGY_CLIENT_SECRET"]
    item_id = os.environ["PLUGGY_ITEM_ID"]

    auth_req = urllib.request.Request(
        f"{base_url}/auth",
        data=json.dumps({"clientId": client_id, "clientSecret": client_secret}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(auth_req) as resp:
        api_key = json.loads(resp.read().decode("utf-8"))["apiKey"]

    accounts = _pluggy_get_json(
        f"{base_url}/accounts?itemId={urllib.parse.quote(item_id)}",
        api_key,
    ).get("results", [])

    all_txs: list[dict[str, Any]] = []
    for acc in accounts:
        params = urllib.parse.urlencode(
            {
                "accountId": acc["id"],
                "dateFrom": from_date,
                "dateTo": to_date,
            }
        )
        next_url: str | None = f"{base_url}/v2/transactions?{params}"
        while next_url:
            data = _pluggy_get_json(next_url, api_key)
            for tx in data.get("results", []):
                tx["accountType"] = acc.get("type", "BANK")
                all_txs.append(tx)
            nxt = data.get("next")
            if not nxt:
                break
            if nxt.startswith("http"):
                next_url = nxt
            elif nxt.startswith("/"):
                next_url = f"{base_url}{nxt}"
            elif nxt.startswith("?"):
                next_url = f"{base_url}/v2/transactions{nxt}"
            else:
                next_url = f"{base_url}/v2/transactions?{nxt}"

    return all_txs


def load_manual_transactions(
    path: Path,
    exclude_categories: set[str],
    *,
    from_date: date | None = None,
    to_date: date | None = None,
) -> tuple[list[ManualTx], int]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    cat_map: dict[str, str] = {}

    if isinstance(payload, dict):
        for cat in payload.get("categories", []) or []:
            if isinstance(cat, dict) and cat.get("id") and cat.get("name"):
                cat_map[str(cat["id"])] = str(cat["name"])
        rows = payload.get("transactions", []) or []
    elif isinstance(payload, list):
        rows = payload
    else:
        raise ValueError(f"Formato inválido em {path}: esperado objeto JSON ou lista.")

    items: list[ManualTx] = []
    skipped = 0

    for idx, row in enumerate(rows):
        if not isinstance(row, dict):
            skipped += 1
            continue

        tx_type = str(row.get("type", "")).lower().strip()
        if tx_type not in ("expense", "income"):
            skipped += 1
            continue

        amount = round_cents(row.get("amount"))
        tx_date = parse_iso_date(row.get("date"))
        if amount is None or amount <= 0 or tx_date is None:
            skipped += 1
            continue

        if (from_date and tx_date < from_date) or (to_date and tx_date > to_date):
            skipped += 1
            continue

        cat_id = row.get("category_id")
        cat_name = (
            row.get("category_name")
            or row.get("category")
            or (cat_map.get(str(cat_id)) if cat_id is not None else None)
            or ""
        )
        cat_name = str(cat_name).strip()

        if not cat_name or norm_key(cat_name) in exclude_categories:
            skipped += 1
            continue

        items.append(
            ManualTx(
                id=str(row.get("id") or f"manual-{idx}"),
                title=str(row.get("title") or row.get("description") or "").strip(),
                type=tx_type,
                amount=abs(amount),
                tx_date=tx_date,
                category_name=cat_name,
                category_id=str(cat_id) if cat_id is not None else None,
                raw=row,
            )
        )

    return items, skipped


def infer_pluggy_type(row: dict[str, Any], raw_amount: float, account_type: str) -> str:
    tx_type_raw = str(row.get("type") or "").upper().strip()
    if account_type == "CREDIT":
        if tx_type_raw == "CREDIT" or (not tx_type_raw and raw_amount < 0):
            return "income"
        return "expense"
    if tx_type_raw == "CREDIT" or (not tx_type_raw and raw_amount > 0):
        return "income"
    return "expense"


def extract_payer_name(row: dict[str, Any]) -> str:
    pd = row.get("paymentData")
    if not isinstance(pd, dict):
        return ""
    payer = pd.get("payer") if isinstance(pd.get("payer"), dict) else {}
    receiver = pd.get("receiver") if isinstance(pd.get("receiver"), dict) else {}
    return str(
        payer.get("name")
        or receiver.get("name")
        or pd.get("payerName")
        or ""
    ).strip()


def parse_pluggy_rows(
    rows: list[Any],
    default_account_type: str = "BANK",
    *,
    from_date: date | None = None,
    to_date: date | None = None,
) -> tuple[list[PluggyTx], int]:
    items: list[PluggyTx] = []
    skipped = 0
    seen_ids: set[str] = set()

    for row in rows:
        if not isinstance(row, dict) or row.get("id") is None:
            skipped += 1
            continue

        tx_id = str(row["id"])
        if tx_id in seen_ids:
            skipped += 1
            continue

        status = str(row.get("status") or "").upper().strip()
        if status in ("CANCELLED", "CANCELED"):
            skipped += 1
            continue

        raw_amount = round_cents(row.get("amount"))
        posted_date = parse_iso_date(row.get("date"))
        if raw_amount is None or raw_amount == 0 or posted_date is None:
            skipped += 1
            continue

        cc = row.get("creditCardMetadata")
        cc = cc if isinstance(cc, dict) else {}
        purchase_date = parse_iso_date(cc.get("purchaseDate"))
        effective_date = purchase_date or posted_date

        if (from_date and effective_date < from_date) or (to_date and effective_date > to_date):
            skipped += 1
            continue

        # Infer account type if metadata hints at credit card
        account_type = str(
            row.get("accountType")
            or ("CREDIT" if cc else default_account_type)
        ).upper()
        tx_type = infer_pluggy_type(row, raw_amount, account_type)

        merchant = row.get("merchant") if isinstance(row.get("merchant"), dict) else {}
        merchant_name = str(
            merchant.get("name") or merchant.get("businessName") or ""
        ).strip()

        mcc_raw = cc.get("payeeMCC")
        mcc = str(mcc_raw).strip() if mcc_raw not in (None, "") else None

        seen_ids.add(tx_id)
        items.append(
            PluggyTx(
                id=tx_id,
                description=str(row.get("description") or "").strip(),
                raw_description=str(row.get("descriptionRaw") or "").strip(),
                merchant_name=merchant_name,
                payer_name=extract_payer_name(row),
                mcc=mcc,
                type=tx_type,
                amount=abs(raw_amount),
                tx_date=effective_date,
                posted_date=posted_date,
                purchase_date=purchase_date,
                account_type=account_type,
                raw=row,
            )
        )

    return items, skipped


def load_pluggy_transactions(
    path: Path,
    default_account_type: str = "BANK",
    *,
    from_date: date | None = None,
    to_date: date | None = None,
) -> tuple[list[PluggyTx], int]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        rows = payload.get("results") or payload.get("transactions") or []
    elif isinstance(payload, list):
        rows = payload
    else:
        raise ValueError(f"Formato inválido em {path}: esperado objeto JSON ou lista.")
    return parse_pluggy_rows(
        rows,
        default_account_type,
        from_date=from_date,
        to_date=to_date,
    )


def build_training_sample(
    p: PluggyTx,
    m: ManualTx,
    match_level: str,
    date_diff_days: int,
    amount_diff: float,
    group_size: int = 1,
) -> dict[str, Any]:
    # Note: deliberately excludes Pluggy's `category` field
    return {
        "pluggy_id": p.id,
        "manual_id": m.id,
        "match_level": match_level,
        "group_size": group_size,
        "date_diff_days": date_diff_days,
        "amount_diff": round(amount_diff, 2),
        "type": p.type,
        "category_name": m.category_name,
        "category_id": m.category_id,
        "amount": round(p.amount, 2),
        "manual_total_amount": round(m.amount, 2),
        "date": p.tx_date.isoformat(),
        "posted_date": p.posted_date.isoformat(),
        "purchase_date": p.purchase_date.isoformat() if p.purchase_date else None,
        "manual_date": m.tx_date.isoformat(),
        "manual_title": m.title,
        "description": p.description,
        "raw_description": p.raw_description,
        "merchant_name": p.merchant_name,
        "payer_name": p.payer_name,
        "mcc": p.mcc,
        "account_type": p.account_type,
    }


def date_gap_days(m: ManualTx, p: PluggyTx) -> int:
    # Compare against both purchase_date (if present) and posted_date, taking closest
    diffs = [abs((m.tx_date - p.posted_date).days)]
    if p.purchase_date is not None:
        diffs.append(abs((m.tx_date - p.purchase_date).days))
    return min(diffs)


def run_matching(
    manual_txs: list[ManualTx],
    pluggy_txs: list[PluggyTx],
    *,
    amount_tol: float = 0.01,
    max_days: int = 3,
    group_day_gap: int = 1,
    enable_group_2to1: bool = True,
) -> dict[str, Any]:
    used_manual: set[str] = set()
    used_pluggy: set[str] = set()
    samples: list[dict[str, Any]] = []
    ambiguous: list[dict[str, Any]] = []

    def available_pluggy_for(m: ManualTx, day_limit: int) -> list[tuple[PluggyTx, int, float]]:
        matches: list[tuple[PluggyTx, int, float]] = []
        for p in pluggy_txs:
            if p.id in used_pluggy or p.type != m.type:
                continue
            a_diff = abs(p.amount - m.amount)
            if a_diff > amount_tol + 1e-9:
                continue
            d_diff = date_gap_days(m, p)
            if d_diff <= day_limit:
                matches.append((p, d_diff, a_diff))
        return matches

    # Build reverse collision check so we don't steal a Pluggy tx claimed by 2 manuals
    def resolve_1to1_pass(day_limit: int, label: str) -> int:
        m_candidates: dict[str, list[tuple[PluggyTx, int, float]]] = {}
        p_claims: dict[str, list[str]] = {}

        for m in manual_txs:
            if m.id in used_manual:
                continue
            cands = available_pluggy_for(m, day_limit)
            if not cands:
                continue
            min_d = min(c[1] for c in cands)
            best = [c for c in cands if c[1] == min_d]
            if len(best) == 1:
                m_candidates[m.id] = best
                p_id = best[0][0].id
                p_claims.setdefault(p_id, []).append(m.id)

        manual_by_id = {m.id: m for m in manual_txs}
        matched_count = 0

        for m_id, best in m_candidates.items():
            p, d_diff, a_diff = best[0]
            if len(p_claims.get(p.id, [])) != 1:
                continue
            m = manual_by_id[m_id]
            used_manual.add(m.id)
            used_pluggy.add(p.id)
            samples.append(build_training_sample(p, m, label, d_diff, a_diff, group_size=1))
            matched_count += 1

        return matched_count

    # Pass 1: 1:1 exact date (0 days)
    exact_count = resolve_1to1_pass(day_limit=0, label="exact_1to1")

    # Pass 2: 1:1 date window (±max_days)
    window_count = resolve_1to1_pass(day_limit=max_days, label="window_1to1") if max_days > 0 else 0

    # Pass 3: 2:1 grouped sum match (2 Pluggy payments -> 1 manual entry)
    group_2to1_count = 0
    if enable_group_2to1:
        sum_tol = amount_tol * 2
        pair_candidates: dict[str, list[tuple[PluggyTx, PluggyTx, int, float]]] = {}
        pluggy_claim_count: dict[str, int] = {}

        for m in manual_txs:
            if m.id in used_manual:
                continue
            pool = [
                p
                for p in pluggy_txs
                if p.id not in used_pluggy
                and p.type == m.type
                and p.amount < m.amount - 0.001
                and date_gap_days(m, p) <= max_days
            ]
            pool.sort(key=lambda x: x.amount)
            valid_pairs: list[tuple[PluggyTx, PluggyTx, int, float]] = []

            for i in range(len(pool)):
                p1 = pool[i]
                for j in range(i + 1, len(pool)):
                    p2 = pool[j]
                    s_diff = abs((p1.amount + p2.amount) - m.amount)
                    if s_diff > sum_tol + 1e-9:
                        if p1.amount + p2.amount > m.amount + sum_tol:
                            break
                        continue
                    between_days = abs((p1.tx_date - p2.tx_date).days)
                    if between_days > group_day_gap:
                        continue
                    max_d = max(date_gap_days(m, p1), date_gap_days(m, p2))
                    valid_pairs.append((p1, p2, max_d, s_diff))

            if len(valid_pairs) == 1:
                p1, p2, max_d, s_diff = valid_pairs[0]
                pair_candidates[m.id] = valid_pairs
                pluggy_claim_count[p1.id] = pluggy_claim_count.get(p1.id, 0) + 1
                pluggy_claim_count[p2.id] = pluggy_claim_count.get(p2.id, 0) + 1
            elif len(valid_pairs) > 1:
                ambiguous.append(
                    {
                        "reason": "multiple_2to1_pairs",
                        "manual": {
                            "id": m.id,
                            "title": m.title,
                            "date": m.tx_date.isoformat(),
                            "amount": m.amount,
                            "type": m.type,
                            "category_name": m.category_name,
                        },
                        "candidate_pairs": [
                            {
                                "pluggy_ids": [p1.id, p2.id],
                                "descriptions": [p1.description, p2.description],
                                "amounts": [p1.amount, p2.amount],
                                "dates": [p1.tx_date.isoformat(), p2.tx_date.isoformat()],
                                "sum_diff": round(s_diff, 2),
                            }
                            for p1, p2, _, s_diff in valid_pairs
                        ],
                    }
                )

        manual_by_id = {m.id: m for m in manual_txs}
        for m_id, valid_pairs in pair_candidates.items():
            p1, p2, max_d, s_diff = valid_pairs[0]
            if pluggy_claim_count.get(p1.id, 0) != 1 or pluggy_claim_count.get(p2.id, 0) != 1:
                continue
            m = manual_by_id[m_id]
            used_manual.add(m.id)
            used_pluggy.add(p1.id)
            used_pluggy.add(p2.id)
            samples.append(
                build_training_sample(p1, m, "group_2to1", max_d, s_diff, group_size=2)
            )
            samples.append(
                build_training_sample(p2, m, "group_2to1", max_d, s_diff, group_size=2)
            )
            group_2to1_count += 1

    # Pass 4: Collect remaining ambiguous 1:1 ties and unmatched manuals
    ambiguous_ids = {item["manual"]["id"] for item in ambiguous}
    unmatched_manual: list[dict[str, Any]] = []

    for m in manual_txs:
        if m.id in used_manual or m.id in ambiguous_ids:
            continue
        remaining_cands = available_pluggy_for(m, max_days)
        if remaining_cands:
            ambiguous.append(
                {
                    "reason": "multiple_or_contested_1to1",
                    "manual": {
                        "id": m.id,
                        "title": m.title,
                        "date": m.tx_date.isoformat(),
                        "amount": m.amount,
                        "type": m.type,
                        "category_name": m.category_name,
                    },
                    "candidates": [
                        {
                            "pluggy_id": p.id,
                            "description": p.description,
                            "merchant_name": p.merchant_name,
                            "amount": p.amount,
                            "date": p.tx_date.isoformat(),
                            "date_diff_days": d_diff,
                        }
                        for p, d_diff, _ in remaining_cands
                    ],
                }
            )
        else:
            unmatched_manual.append(
                {
                    "id": m.id,
                    "title": m.title,
                    "date": m.tx_date.isoformat(),
                    "amount": m.amount,
                    "type": m.type,
                    "category_name": m.category_name,
                }
            )

    summary = {
        "manual_total": len(manual_txs),
        "pluggy_total": len(pluggy_txs),
        "matched_exact_1to1": exact_count,
        "matched_window_1to1": window_count,
        "matched_group_2to1_manual_entries": group_2to1_count,
        "training_samples_total": len(samples),
        "ambiguous_manual_entries": len(ambiguous),
        "unmatched_manual_entries": len(unmatched_manual),
    }

    return {
        "summary": summary,
        "samples": samples,
        "ambiguous": ambiguous,
        "unmatched_manual": unmatched_manual,
    }


def write_parquet(samples: list[dict[str, Any]], parquet_path: Path) -> None:
    try:
        import pyarrow as pa
        import pyarrow.parquet as pq
    except ImportError as exc:
        raise SystemExit(
            "Para salvar em Parquet, instale a dependência: pip install pyarrow"
        ) from exc

    schema = pa.schema(
        [
            ("pluggy_id", pa.string()),
            ("manual_id", pa.string()),
            ("match_level", pa.string()),
            ("group_size", pa.int32()),
            ("date_diff_days", pa.int32()),
            ("amount_diff", pa.float64()),
            ("type", pa.string()),
            ("category_name", pa.string()),
            ("category_id", pa.string()),
            ("amount", pa.float64()),
            ("manual_total_amount", pa.float64()),
            ("date", pa.string()),
            ("posted_date", pa.string()),
            ("purchase_date", pa.string()),
            ("manual_date", pa.string()),
            ("manual_title", pa.string()),
            ("description", pa.string()),
            ("raw_description", pa.string()),
            ("merchant_name", pa.string()),
            ("payer_name", pa.string()),
            ("mcc", pa.string()),
            ("account_type", pa.string()),
        ]
    )

    if samples:
        columns = {field.name: [row.get(field.name) for row in samples] for field in schema}
        table = pa.table(columns, schema=schema)
    else:
        table = pa.table({field.name: [] for field in schema}, schema=schema)

    pq.write_table(table, parquet_path)


def write_outputs(result: dict[str, Any], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)

    parquet_path = out_dir / "training_dataset.parquet"
    write_parquet(result["samples"], parquet_path)

    report_path = out_dir / "match_report.json"
    report_path.write_text(
        json.dumps(
            {
                "summary": result["summary"],
                "ambiguous": result["ambiguous"],
                "unmatched_manual": result["unmatched_manual"],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Pareia transações manuais classificadas com cobranças brutas do Pluggy "
            "(1:1 exato, 1:1 janela de dias e 2:1 soma de dois pagamentos) "
            "para gerar dataset de treino do Naive Bayes."
        )
    )
    parser.add_argument(
        "--manual",
        required=True,
        type=Path,
        help="JSON com suas transações classificadas (financeiro.json ou lista).",
    )
    pluggy_group = parser.add_mutually_exclusive_group(required=True)
    pluggy_group.add_argument(
        "--pluggy",
        type=Path,
        help="JSON com as transações brutas da API do Pluggy.",
    )
    pluggy_group.add_argument(
        "--fetch-pluggy",
        action="store_true",
        help="Busca as transações direto da API do Pluggy usando PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_ID.",
    )
    parser.add_argument(
        "--save-pluggy-json",
        type=Path,
        default=None,
        help="Quando usado com --fetch-pluggy, salva o dump bruto em JSON neste caminho.",
    )
    parser.add_argument(
        "--from-date",
        default=DEFAULT_FROM_DATE,
        help=f"Data inicial YYYY-MM-DD (padrão: {DEFAULT_FROM_DATE}).",
    )
    parser.add_argument(
        "--to-date",
        default=DEFAULT_TO_DATE,
        help=f"Data final YYYY-MM-DD (padrão: {DEFAULT_TO_DATE}).",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("./training_out"),
        help="Pasta de saída para training_dataset.parquet e match_report.json.",
    )
    parser.add_argument(
        "--account-type",
        choices=["BANK", "CREDIT"],
        default="BANK",
        help="Tipo padrão de conta caso o JSON do Pluggy não informe (padrão: BANK).",
    )
    parser.add_argument(
        "--amount-tol",
        type=float,
        default=0.01,
        help="Tolerância em reais para comparação de valor (padrão: 0.01).",
    )
    parser.add_argument(
        "--max-days",
        type=int,
        default=3,
        help="Janela máxima de diferença de data em dias (padrão: 3).",
    )
    parser.add_argument(
        "--group-day-gap",
        type=int,
        default=1,
        help="Diferença máxima em dias entre os 2 pagamentos agrupados (padrão: 1).",
    )
    parser.add_argument(
        "--no-group-2to1",
        action="store_true",
        help="Desativa o pareamento 2:1 (soma de 2 pagamentos do Pluggy).",
    )
    parser.add_argument(
        "--exclude-categories",
        default="outros",
        help="Categorias separadas por vírgula a excluir do treino (padrão: outros).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Apenas imprime o resumo do matching sem gravar arquivos.",
    )
    args = parser.parse_args()

    from_date = parse_iso_date(args.from_date)
    to_date = parse_iso_date(args.to_date)
    if from_date is None or to_date is None:
        raise SystemExit("Datas inválidas. Use o formato YYYY-MM-DD em --from-date e --to-date.")

    exclude = {norm_key(c) for c in args.exclude_categories.split(",") if c.strip()}
    manual_txs, skipped_manual = load_manual_transactions(
        args.manual,
        exclude,
        from_date=from_date,
        to_date=to_date,
    )

    if args.fetch_pluggy:
        raw_pluggy = fetch_pluggy_raw_transactions(
            from_date=args.from_date,
            to_date=args.to_date,
        )
        if args.save_pluggy_json:
            args.save_pluggy_json.parent.mkdir(parents=True, exist_ok=True)
            args.save_pluggy_json.write_text(
                json.dumps(raw_pluggy, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            print(f"Dump bruto salvo em: {args.save_pluggy_json.resolve()}")
        pluggy_txs, skipped_pluggy = parse_pluggy_rows(
            raw_pluggy,
            args.account_type,
            from_date=from_date,
            to_date=to_date,
        )
    else:
        pluggy_txs, skipped_pluggy = load_pluggy_transactions(
            args.pluggy,
            args.account_type,
            from_date=from_date,
            to_date=to_date,
        )

    result = run_matching(
        manual_txs,
        pluggy_txs,
        amount_tol=args.amount_tol,
        max_days=args.max_days,
        group_day_gap=args.group_day_gap,
        enable_group_2to1=not args.no_group_2to1,
    )

    s = result["summary"]
    print("=== Resumo do Pareamento ===")
    print(f"Janela             : {args.from_date} a {args.to_date}")
    print(f"Manuais carregadas : {s['manual_total']} (ignoradas: {skipped_manual})")
    print(f"Pluggy carregadas  : {s['pluggy_total']} (ignoradas: {skipped_pluggy})")
    print(f"Match 1:1 exato    : {s['matched_exact_1to1']}")
    print(f"Match 1:1 janela   : {s['matched_window_1to1']} (até ±{args.max_days} dias)")
    print(f"Match 2:1 (soma)   : {s['matched_group_2to1_manual_entries']} lançamentos manuais")
    print(f"Amostras de treino : {s['training_samples_total']}")
    print(f"Ambíguos (revisar) : {s['ambiguous_manual_entries']}")
    print(f"Sem par            : {s['unmatched_manual_entries']}")

    if args.dry_run:
        print("\n[dry-run] Nenhum arquivo foi gravado.")
        return

    write_outputs(result, args.out_dir)
    print(f"\nArquivos gerados em: {args.out_dir.resolve()}")
    print("  - training_dataset.parquet")
    print("  - match_report.json")


if __name__ == "__main__":
    main()
