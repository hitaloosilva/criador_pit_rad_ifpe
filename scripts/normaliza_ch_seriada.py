#!/usr/bin/env python3
"""Normaliza PPCs integrados (anuais seriados) para uma linha por componente x série.

Entrada: JSONs originais em .work/ppc_raw/ (ch_total_horas = CH total do componente no curso).
Saída: site/data/ppc/<id>.json com ch_total_horas = CH do componente na série (h/r),
periodo = série (1, 2, 3) e ch_total_componente_curso preservado para conferência.

Regras:
- agro-integrado-2020: aulas/sem por série vêm da observação do PPC; a CH total do
  componente é dividida proporcionalmente às aulas de cada série (preserva o total impresso).
- agroind-integrado-2016: aulas/sem por série transcritas da matriz 7.4 (pág. 26, imagem).
  CH por série = aulas × 33,2 h/r (40 semanas × 50 min = 33,2 h/r por aula semanal),
  conferido contra os totais impressos.
Estágio e componentes sem série permanecem como estão.
"""
import json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / ".work" / "ppc_raw"
OUT = ROOT / "site" / "data" / "ppc"

# Transcrição da matriz 7.4 (agroindústria 2016): nome -> (aulas 1º, 2º, 3º)
AGROIND_2016 = {
    "Língua Portuguesa": (3, 3, 3), "Informática": (1, 0, 0),
    "Introdução à Metodologia Científica": (1, 0, 0), "Arte": (2, 0, 0),
    "Língua Inglesa": (2, 2, 2), "Língua Espanhola (opcional)": (0, 2, 2),
    "Educação Física": (2, 2, 2), "Sociologia": (2, 2, 2), "Filosofia": (2, 2, 2),
    "Geografia": (2, 2, 2), "História": (2, 2, 2), "Ética Profissional": (0, 2, 0),
    "Gestão e Empreendimentos Agroindustriais": (0, 0, 2), "Segurança do Trabalho": (1, 0, 0),
    "Biologia": (2, 2, 2), "Química": (2, 2, 2), "Física": (2, 2, 2), "Matemática": (3, 3, 3),
    "Educação Ambiental e Resíduos Agroindustriais": (1, 0, 0), "Química dos Alimentos": (0, 2, 0),
    "Microbiologia dos Alimentos": (2, 0, 0), "Nutrição": (1, 0, 0),
    "Análise Físico-Química de Alimentos": (0, 2, 0), "Análise Microbiológica de Alimentos": (0, 2, 0),
    "Análise Sensorial": (2, 0, 0), "Segurança Alimentar": (0, 2, 0), "Conservação de Alimentos": (0, 2, 0),
    "Tecnologia no Processamento de Produtos Lácteos": (0, 0, 5),
    "Tecnologia no Processamento de Frutas e Hortaliças": (0, 0, 3),
    "Tecnologia no Processamento de Produtos Cárneos": (0, 0, 3),
    "Tecnologia no Processamento de Massas Alimentícias": (0, 0, 3),
    "Tecnologia no Processamento de Saneantes": (0, 2, 0),
}
H_POR_AULA = 33.2  # 40 semanas x 50 min, em h/r

def parse_aulas_obs(obs):
    m = re.search(r"\(1º/2º/3º\):\s*([\d\-]+)/([\d\-]+)/([\d\-]+)", obs)
    if not m:
        return None
    return tuple(0 if t == "-" else int(t) for t in m.groups())

def expand(comps, aulas_fn, ch_fn):
    out = []
    for c in comps:
        if c.get("periodo") is None:
            out.append(c); continue
        aulas = aulas_fn(c)
        if aulas is None:
            out.append(c); continue
        total_curso = c["ch_total_horas"]
        for i, a in enumerate(aulas, start=1):
            if a == 0:
                continue
            nova = dict(c)
            nova["periodo"] = i
            nova["ch_total_horas"] = ch_fn(c, a, aulas, total_curso)
            nova["ch_semanal"] = a
            nova["ch_total_componente_curso"] = total_curso
            nova["observacao"] = f"anual seriado; série {i}º ano; {a} aula(s)/sem (h/a); CH total do componente no curso: {total_curso} h/r"
            out.append(nova)
    return out

def main():
    # --- agro-integrado-2020: divisão proporcional ---
    d = json.loads((RAW / "agro-integrado-2020.json").read_text(encoding="utf-8"))
    def aulas_agro(c):
        return parse_aulas_obs(c.get("observacao", "")) if c["periodo"] is not None else None
    def ch_agro(c, a, aulas, total):
        return round(total * a / sum(aulas), 2) if c["ch_total_horas"] else None
    comps = expand(d["componentes"], aulas_agro, ch_agro)
    # conferência: soma por componente == total impresso
    tot = {}
    for c in comps:
        if c.get("ch_total_componente_curso") is not None and c.get("ch_total_horas") is not None:
            tot.setdefault(c["nome"], [c["ch_total_componente_curso"], 0])[1] += c["ch_total_horas"]
    erros = [(k, v) for k, v in tot.items() if abs(v[0] - v[1]) > 0.5]
    if erros:
        print("ALERTA agro-2020 soma != total:", erros, file=sys.stderr)
    d["componentes"] = comps
    d["notas_extracao"] = d.get("notas_extracao", []) + [
        "NORMALIZADO: ch_total_horas agora é a CH do componente em cada série (h/r), dividida proporcionalmente às aulas/sem por série (observação original). ch_total_componente_curso guarda o total do curso."]
    (OUT / "agro-integrado-2020.json").write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")

    # --- agroind-integrado-2016: transcrição da matriz (imagem) ---
    d = json.loads((RAW / "agroind-integrado-2016.json").read_text(encoding="utf-8"))
    def aulas_ag(c):
        return AGROIND_2016.get(c["nome"]) if c["periodo"] is not None else None
    def ch_ag(c, a, aulas, total):
        return None if c["ch_total_horas"] is None and a == 0 else round(a * H_POR_AULA, 2)
    # Espanhola (optativa, CH "-" na matriz): mantém CH nula por série
    def ch_ag_safe(c, a, aulas, total):
        if c["nome"].startswith("Língua Espanhola"):
            return None
        return ch_ag(c, a, aulas, total)
    comps = expand(d["componentes"], aulas_ag, ch_ag_safe)
    nomes_sem_mapa = [c["nome"] for c in d["componentes"] if c["periodo"] is not None and c["nome"] not in AGROIND_2016]
    if nomes_sem_mapa:
        print("ALERTA agroind-2016 sem transcrição:", nomes_sem_mapa, file=sys.stderr)
    s = [0, 0, 0]
    for c in comps:
        if c.get("periodo") and not c["nome"].startswith("Língua Espanhola"):
            s[c["periodo"] - 1] += c["ch_semanal"]
    print("agroind-2016 aulas/sem por série (sem optativa):", s)
    d["componentes"] = comps
    d["notas_extracao"] = d.get("notas_extracao", []) + [
        "NORMALIZADO: uma linha por componente x série. Aulas/sem por série transcritas da matriz 7.4 (pág. 26, imagem) e conferidas contra o total de aulas 35/38/40. CH por série = aulas × 33,2 h/r. ch_total_componente_curso guarda o total do curso."]
    (OUT / "agroind-integrado-2016.json").write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")

    # --- musica-2010: ano do documento e nota de resolução ---
    m = OUT / "musica-2010.json"
    dm = json.loads(m.read_text(encoding="utf-8"))
    dm["ano_aprovacao"] = 2010
    m.write_text(json.dumps(dm, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ok")

if __name__ == "__main__":
    main()
