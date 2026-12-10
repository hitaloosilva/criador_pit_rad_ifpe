#!/usr/bin/env python3
"""Gera site/data/ppc/musica-2024.json a partir da transcrição do Quadro 11 (Res. CONSUP 253/2024, pp. 55-57 do PDF).
Colunas: (nome, código, período, aulas/sem no período, CH h/a = h/r, prática como componente, carga de extensão, tipo, nota)
Hora-aula de 60 min: CH h/r = CH h/a. CH = aulas/sem × 20 semanas letivas.
"""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[1]
N1 = [  # Núcleo I - formação geral e específica
 ("História da Música Ocidental","HMO",1,3,60,0,0),
 ("Teoria e Percepção Musical 1","TPM 1",1,4,80,0,0),
 ("Teoria e Percepção Musical 2","TPM 2",2,4,80,0,0),
 ("Teoria e Percepção Musical 3","TPM 3",3,4,80,0,0),
 ("Instrumento/Canto 1","INST 1",1,2,40,0,0),
 ("Instrumento/Canto 2","INST 2",2,2,40,0,20),
 ("História da Música Brasileira Popular 1","HMBP 1",4,2,40,0,0),
 ("História da Música Brasileira Popular 2","HMBP 2",5,2,40,0,0),
 ("História da Música Brasileira Popular 3","HMBP 3",6,2,40,0,0),
 ("Harmonia Funcional 1","HAR 1",3,2,40,0,0),
 ("Editoração Musical","EDIM",1,2,40,0,0),
 ("Língua Portuguesa","LINGP",1,4,80,0,0),
 ("Metodologia Científica","METC",1,2,40,0,0),
 ("Língua Inglesa 1","LINIG 1",1,2,40,0,0),
 ("Língua Inglesa 2","LINIG 2",2,2,40,0,0),
 ("Libras","LIBRAS",3,3,60,0,0),
 ("Educação Inclusiva","EDUIN",2,3,60,10,0),
 ("Prática de Leitura e Produção de Texto Acadêmico","PLPTA",2,2,40,20,0),
 ("Fundamentos Históricos e Filosóficos da Educação","FHFED",1,3,60,20,0),
 ("Sociologia da Educação","SOCIO",2,2,40,15,0),
 ("Gestão de Processos Educativos","GEST",6,2,40,20,0),
 ("Política e Legislação da Educação Brasileira","POLT",3,2,40,0,0),
 ("Didática e Avaliação da Aprendizagem","DAVA",4,4,80,20,0),
 ("Metodologia do Ensino da Música 1","MTEM 1",3,3,60,20,0),
 ("Metodologia do Ensino da Música 2","MTEM 2",4,3,60,20,0),
 ("Psicologia da Educação 1","PSE 1",3,2,40,10,0),
 ("Psicologia da Educação 2","PSE 2",4,2,40,10,0),
]
N2 = [  # Núcleo II - aprofundamento
 ("Harmonia Funcional 2","HAR 2",4,2,40,0,0),
 ("Prática de Conjunto 1 (Coral)","PCONJ 1",2,3,60,15,0),
 ("Prática de Conjunto 4","PCONJ 4",5,3,60,0,30),
 ("Regência 1","REG 1",7,2,40,15,0),
 ("Teoria e Percepção Musical 4","TPM 4",4,4,80,0,0),
 ("Teoria e Percepção Musical 5","TPM 5",5,2,40,0,0),
 ("Música Pernambucana","MPE",2,2,40,0,0),
 ("Harmonia Funcional 3","HAR 3",5,2,40,0,0),
 ("Regência 2","REG 2",8,2,40,15,0),
 ("Instrumento/Canto 3","INST 3",3,2,40,0,20),
 ("Instrumento/Canto 4","INST 4",4,2,40,0,20),
 ("Instrumento/Canto 5","INST 5",5,2,40,0,20),
 ("Instrumento/Canto 6","INST 6",6,2,40,0,20),
 ("Instrumento/Canto 7","INST 7",7,2,40,0,20),
 ("Instrumento Complementar 2","INSTC 2",6,2,40,15,0),
 ("Prática de Conjunto 3","PCONJ 3",4,3,60,0,30),
 ("Harmonia Funcional 4 / Fisiologia da Voz / Oficina de bateria e percussão (obrigatórias conforme habilitação)","HAR 4 / FISIO / OFCM",6,2,40,0,0),
 ("Instrumento/Canto 8 (Recital)","INST 8",8,2,40,0,0),
 ("Processos Criativos em Música Popular","PCMP",7,3,60,0,20),
 ("Metodologia da Pesquisa 1","PESQ 1",7,2,40,0,0),
 ("Metodologia da Pesquisa 2","PESQ 2",8,1,20,0,0),
 ("Instrumento Complementar 1","INSTC 1",5,2,40,15,0),
 ("Metodologia do Ensino da Música 3","MTEM 3",5,3,60,20,0),
 ("Metodologia do Ensino da Música 4","MTEM 4",6,3,60,20,0),
 ("Prática de Conjunto 2","PCONJ 2",3,3,60,20,0),
 ("Laboratório de Ensino de Música 1","LEM 1",7,2,40,40,40),
 ("Laboratório de Ensino de Música 2","LEM 2",8,2,40,40,40),
]
EXT = [("Práticas Curriculares de Extensão 1","PCEXT 1",5,20),("Práticas Curriculares de Extensão 2","PCEXT 2",6,20),("Práticas Curriculares de Extensão 3","PCEXT 3",7,20)]
EST = [("Estágio Curricular Supervisionado 1","ESTAG 1",5,80),("Estágio Curricular Supervisionado 2","ESTAG 2",6,100),("Estágio Curricular Supervisionado 3","ESTAG 3",7,100),("Estágio Curricular Supervisionado 4","ESTAG 4",8,120)]
SEMANAS = 20

comps = []
def add(nome, cod, per, aulas, ch, pratica, ext, tipo, obs):
    comps.append({"nome": nome, "periodo": per, "ch_total_horas": float(ch), "ch_semanal": aulas,
                  "tipo": tipo, "pagina_pdf": 55 if per and per<=5 and tipo=="obrigatorio" and nome in [x[0] for x in N1] else 56,
                  "observacao": f"código {cod}; {aulas} aula(s)/sem no {per}º período; prática como componente: {pratica} h; carga de extensão: {ext} h" + (f"; {obs}" if obs else "")})
for n,c,p,a,ch,pr,ex in N1: add(n,c,p,a,ch,pr,ex,"obrigatorio","Núcleo I")
for n,c,p,a,ch,pr,ex in N2:
    note = "Núcleo II; agrupamento de 3 componentes obrigatórios por habilitação (Harmonia Funcional 4, Fisiologia da Voz, Oficina de bateria e percussão)" if c.startswith("HAR 4") else "Núcleo II"
    add(n,c,p,a,ch,pr,ex,"obrigatorio",note)
for n,c,p,ch in EXT: add(n,c,p,1,ch,0,0,"extensao","Extensão específica (Quadro 10; 1 aula/sem; projeto cadastrado na Coordenação de Extensão)")
for n,c,p,ch in EST: add(n,c,p,0,ch,0,0,"estagio","Estágio profissional supervisionado; CH por período da linha 'Carga horária de estágio'")
comps.append({"nome":"Componente Curricular Optativo","periodo":None,"ch_total_horas":40.0,"ch_semanal":None,"tipo":"optativo","pagina_pdf":56,"observacao":"OPT; sem período fixo na matriz; catálogo de optativos no Quadro 12 (p. 56-57), não transcrito"})
comps.append({"nome":"Estudos Integradores para Enriquecimento Curricular","periodo":None,"ch_total_horas":200.0,"ch_semanal":None,"tipo":"outro","pagina_pdf":56,"observacao":"Núcleo III; atividades de enriquecimento curricular (200 h); sem período"})

# --- verificações ---
def soma(lista): return sum(c["ch_total_horas"] for c in lista)
nucleo1 = soma(comps[:len(N1)]); nucleo2 = soma(comps[len(N1):len(N1)+len(N2)])
aulas_por_periodo = {p: 0 for p in range(1,9)}
for n,c,p,a,ch,pr,ex in N1+N2: aulas_por_periodo[p]+=a
# extensão específica não entra no total de aulas semanais do quadro
print("Núcleo I CH:", nucleo1, "(esperado 1400)")
print("Núcleo II CH:", nucleo2, "(esperado 1240)")
print("Extensão:", soma([c for c in comps if c["tipo"]=="extensao"]), "(esperado 60)")
print("Estágio:", soma([c for c in comps if c["tipo"]=="estagio"]), "(esperado 400)")
print("Aulas/sem por período:", [aulas_por_periodo[p] for p in range(1,9)], "(esperado 22,20,21,22,16,13,11,7)")
total = soma(comps)
print("CH total do curso:", total, "(esperado 3340)")

d = {
 "ppc_id": "musica-2024", "curso_nome": "Licenciatura em Música", "curso_chave": "Licenciatura em Música",
 "campus": "Belo Jardim", "resolucao": "Resolução CONSUP/IFPE nº 253, de 10 de setembro de 2024 (reformulação integral)",
 "ano_aprovacao": 2024, "fonte": "Resolução nº 253 2024_Projeto Pedagógico do curso de Licenciatura em Música do IFPE.pdf (Google Drive, pasta 'PPC 2024. Atual')",
 "semanas_letivas": SEMANAS, "unidade_ch_pdf": "hora-aula de 60 min; CH h/a = h/r",
 "componentes": comps,
 "notas_extracao": [
   "Matriz (Quadro 11) transcrita das imagens das páginas 55–57 do PDF e conferida: somas por núcleo (1400/1240/60/400/200), CH total 3340 h e aulas semanais por período (22/20/21/22/16/13/11/7) batem com o quadro.",
   "CH de cada componente = aulas/sem × 20 semanas letivas.",
   "Quadro 12 (catálogo de componentes optativos, p. 56–57) não foi transcrito; apenas a linha OPT (40 h) entrou.",
   "Instrumento/Canto 1–8 e Instrumento Complementar 1–2 são nomes-padrão; no registro acadêmico recebem o nome do instrumento da habilitação.",
   "Harmonia Funcional 4, Fisiologia da Voz e Oficina de bateria/percussão são obrigatórias conforme habilitação; registradas como uma linha de 40 h no 6º período.",
   "Os totais do Quadro 11 incluem 60 h de extensão específica e 200 h de estudos integradores (Núcleo III), registrados sem período."
 ]
}
out = ROOT / "site" / "data" / "ppc" / "musica-2024.json"
out.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
print("gravado", out.name, len(comps), "componentes")
