# PIT e RAD – Docentes IFPE (Campus Belo Jardim)

Aplicação estática (Hugo) para preencher e calcular o **Plano Individual de Trabalho (PIT)** e o **Relatório de Atividades Desenvolvidas (RAD)**, conforme a Resolução CONSUP/IFPE nº 8/2020. Publicada em GitHub Pages: <https://hitaloosilva.github.io/criador_pit_rad_ifpe/>.

Os dados ficam no navegador de cada docente (localStorage). Não há servidor. Backup e restauração são feitos por arquivo `.json` na própria aplicação.

## Estrutura

```
site/                 Site Hugo (fonte da aplicação)
  config.yaml         configuração (baseURL de produção)
  layouts/index.html  página única: cabeçalho IFPE + dados embutidos
  static/js/app.js    lógica: importação do PIT, editor, validação, RAD, horário
  static/css/app.css  tema com a identidade visual do IFPE
  static/img/         logotipo e favicon do IFPE
  static/vendor/      SheetJS (leitura/escrita de .xlsx no navegador)
  data/normatizacao.json  grupos, faixas de aula e Anexo I (Res. 8/2020)
  data/ppc/*.json         componentes curriculares por PPC (curso + ano)
ppcs/                 PPCs e resoluções organizados por curso e ano (PDFs, fora do git)
scripts/              geração e normalização dos dados dos PPCs
  normaliza_ch_seriada.py   converte CH total em CH por série (integrados)
  musica_2024_matriz.py     gera musica-2024.json a partir da transcrição do Quadro 11
  dados_brutos/            JSONs antes da normalização
tests/e2e/            teste automatizado: importa o PIT .xlsx no site (puppeteer)
.github/workflows/    publicação automática no GitHub Pages
fontes/               insumos locais: PIT de exemplo, planilhas de horário (fora do git)
```

## Rodar localmente

Requer Hugo extended 0.154.5 ou superior.

```bash
cd site
hugo server          # http://localhost:1313/
```

Testes de ponta a ponta (precisam do `hugo server` na porta 1313 e do Google Chrome instalado):

```bash
cd tests/e2e
npm install
npm run editar    # cria PIT, edita aulas/apoio/pesquisa/extensão/administrativo, edita RAD, recarrega e copia
npm run horario   # importa o HORÁRIO GERAL, sugere aulas e exporta .xlsx
npm run automatico # horas automáticas por PPC (conversão hora-aula → hora-relógio) e optativas
npm run documento  # layout da planilha na tela e no .xlsx (abas, mesclagens, cores e bordas)
```

## Uso pelo docente

1. **Início**: importe o PIT do semestre anterior (.xlsx). O RAD do semestre é criado automaticamente.
2. **PIT**: edite identificação, aulas (escolha o PPC e o componente), apoio, pesquisa, extensão e administrativo. Atividades do Anexo I têm o limite mostrado na linha.
3. **Validação**: grupo docente e limites da Res. 8/2020, com erros e alertas.
4. **RAD**: relato, status e comprovação de cada atividade; atividades não previstas no PIT.
5. **Novo PIT a partir deste**: gera o PIT do semestre seguinte, sem o RAD.
6. **Documento**: PIT e RAD no mesmo layout das planilhas de entrada (cabeçalho, seções e tabelas). Baixe a planilha `.xlsx` (abas PIT e RAD, com formatação) ou use *Imprimir / salvar em PDF*. Tudo fica salvo no navegador, automaticamente.

## Publicação

O push na branch `main` dispara o workflow `.github/workflows/hugo.yml`, que compila `site/` e publica em GitHub Pages. Em *Settings → Pages*, a fonte deve ser **GitHub Actions**.

## Dados dos PPCs

- Cada PPC informa `minutos_hora_aula` (45, 50 ou 60). Aulas/semana viram hora-relógio com `h/r = h/a × minutos / 60`; ao escolher um componente, a aplicação preenche carga total, carga semanal, preparação e extensão.
- `scripts/enriquece_ppc.py` acrescenta a minutagem e o catálogo de optativas (Res. 368/2026, 379/2026, 253/2024; a matriz 2019.2 já traz as suas).

- Cada arquivo de `site/data/ppc/` é um PPC identificado por `ppc_id` (curso + ano). `periodo` é o período ou a série; `ch_total_horas` é a CH do componente naquele período (hora-relógio).
- Versões: o ano usado é o do documento (aprovação ou edição), como nas pastas de `ppcs/`.
- Pendências conhecidas: PPCs de Operador Industrial de Alimentos e Técnico em Enfermagem não foram publicados pela instituição; o PPC de Música 2010 não tem a matriz no PDF; o Quadro 12 de optativos de Música 2024 não foi transcrito.

## Privacidade

Dados de PIT e RAD são pessoais. Nunca são enviados a servidor algum: ficam no navegador. Não versionar planilhas de docentes (`fontes/` está no `.gitignore`).
