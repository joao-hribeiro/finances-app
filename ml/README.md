# ML — Classificação de Transações

Pasta isolada para experimentos e pipeline de Machine Learning em Python.

## Estrutura

- `data/raw/` *(ignorado pelo git)*: dados brutos reais (`financeiro-completo.json`, `pluggy_2026_jan_nov.json`).
- `data/processed/` *(ignorado pelo git)*: datasets processados e relatórios detalhados (`training_dataset.parquet`, `match_report.json`).
- `data_sample/`: amostras sintéticas/fictícias para demonstração e reprodução.
- `notebooks/`: notebooks de exploração e experimentação (`main.ipynb`). Limpe os outputs antes de commitar.
- `src/`: scripts Python reutilizáveis (`match_pluggy_training.py`).
- `models/` *(ignorado pelo git)*: modelos serializados (`.pkl`, `.joblib`) e vetorizadores.
- `reports/`: métricas agregadas (`metrics.json`) e gráficos públicos (PNG/SVG) sem dados individuais.

## Ambiente Python

```powershell
cd ml
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

## Gerar dataset de treino

```powershell
python ml/src/match_pluggy_training.py `
  --manual ml/data/raw/financeiro-completo.json `
  --pluggy ml/data/raw/pluggy_2026_jan_nov.json `
  --out-dir ml/data/processed
```
