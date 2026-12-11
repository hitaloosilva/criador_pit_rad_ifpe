#!/usr/bin/env python3
"""Enriquece os PPCs: minutagem da hora-aula, optativas nomeadas e carga de extensão por componente.

- minutos_hora_aula: duração declarada na matriz de cada PPC (hora-aula). Usada para converter
  aulas/semana em hora-relógio: h/r = h/a × minutos / 60.
- Optativas: as vagas genéricas "Optativa" são substituídas pelo catálogo nomeado do quadro de optativos
  (uma entrada por componente, sem período fixo). Assim nenhum nome "Optativa" se repete.
- ch_extensao: carga horária de extensão curricularizada declarada no componente (h/r).
"""
import json, pathlib, re
ROOT = pathlib.Path(__file__).resolve().parents[1]
DIR = ROOT / "site" / "data" / "ppc"

MINUTOS = {
    "es-368-2026": 45, "es-2019-2": 45, "ads-379-2026": 45, "agro-integrado-382-2026": 45,
    "musica-2024": 60,
    "agroind-integrado-2016": 50, "agroind-subsequente-2019": 50,
    "agro-integrado-2020": 50, "agro-subsequente-2020": 50,
    "tec-integrado-2020": 50, "tec-integrado-2022": 50, "tec-subsequente-2014": 50,
}

ES368_OPT = [
    "Libras", "Tópicos Avançados em Programação I", "Tópicos Avançados em Programação II",
    "Tópicos Avançados em Banco de Dados", "Física de Circuitos Elétricos", "Cálculo Numérico",
    "Tópicos Avançados em Redes de Computadores", "Tópicos Avançados em Infraestrutura de TI para Sistemas na Internet",
    "Tópicos Avançados em IHC", "Tópicos Avançados em Computação Inteligente",
    "Elaboração de TCC: texto, ABNT e formatação", "Computação Física", "Aprendizagem de Máquina",
    "Padrões de Projeto de Software OO",
]  # Quadro 11, Res. 368/2026 (3 créditos = 60 h/a = 45 h/r cada)
ADS379_OPT = [
    "Libras", "Tópicos Avançados em Programação I", "Tópicos Avançados em Programação II",
    "Tópicos Avançados em Banco de Dados", "Tópicos Avançados em Redes de Computadores",
    "Tópicos Avançados em Infraestrutura de TI para Sistemas na Internet", "Tópicos Avançados em IHC",
    "Tópicos Avançados em Inteligência Computacional", "Elaboração de TCC: texto, ABNT e formatação",
    "Computação Física", "Aprendizagem de Máquina",
]  # Quadro 9, Res. 379/2026 (3 créditos = 60 h/a = 45 h/r cada)
MUSICA_OPT = [
    "Educação, Diversidade e Direitos Humanos", "Tópicos em Pedagogia Instrumental/Vocal",
    "Seminários Temáticos em Música e Educação Musical", "Música, Tecnologia e Sustentabilidade",
    "Música, Cultura e Sociedade", "Construção de Instrumentos Musicais", "Contraponto",
    "Teoria e Percepção Musical 6",
]  # Quadro 12, Res. 253/2024 (2 créditos = 40 h/a = 40 h/r cada; a partir do 3º período)

def optativas(nomes, ch):
    return [{"nome": n, "periodo": None, "ch_total_horas": float(ch), "ch_semanal": None, "tipo": "optativo",
             "pagina_pdf": 0, "observacao": "componente optativo do catálogo (sem período fixo)"} for n in nomes]

def main():
    for f in sorted(DIR.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        pid = d["ppc_id"]
        d["minutos_hora_aula"] = MINUTOS.get(pid)
        comps = d["componentes"]
        # remove vagas genéricas "Optativa" (substituídas pelo catálogo)
        comps = [c for c in comps if c["nome"] not in ("Optativa", "Optativa I", "Optativa II", "Componente Curricular Optativo")]
        if pid == "es-368-2026":
            comps += optativas(ES368_OPT, 45)
        elif pid == "ads-379-2026":
            comps += optativas(ADS379_OPT, 45)
        elif pid == "musica-2024":
            comps += optativas(MUSICA_OPT, 40)
        # carga de extensão por componente (declarada na observação, quando existir)
        for c in comps:
            m = re.search(r"carga de extensão: (\d+(?:[.,]\d+)?) h", c.get("observacao", ""))
            c["ch_extensao"] = float(m.group(1).replace(",", ".")) if m else 0.0
        d["componentes"] = comps
        f.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
        opt = sum(1 for c in comps if c["tipo"] == "optativo")
        print(f"{pid:28s} min={d['minutos_hora_aula']}  componentes={len(comps)}  optativos={opt}  com_extensao={sum(1 for c in comps if c['ch_extensao'])}")

if __name__ == "__main__":
    main()
