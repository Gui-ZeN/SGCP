/**
 * O Excel dos indicadores de seleção do mês (pedido do RH, aprovado em
 * 03/12/2026), ao lado do PDF do Relatório mensal. Duas abas:
 *  - Resumo do mês: contratados, não contratados e desistências por sede e por
 *    cargo, e os motivos de cada um;
 *  - Pessoas: uma linha por candidato não contratado ou desistente.
 * Puro (só monta as linhas), para ser testado; quem baixa é
 * utils/xlsxExporter.ts › exportarAbas.
 *
 * Mesmo recorte do PDF: as seleções do mês com resultado lançado para todos
 * (`ehRealizada`). Desistências e os motivos delas saem dos números da seleção,
 * como no PDF; "não contratado" e o motivo, da lista de nomes — é só nela que
 * existem.
 *
 * ⚠️ A aba Pessoas leva nome de candidato: quem chama só monta para quem a
 * regra deixa ler candidatos (RH sem Visualizador).
 */
import type { Candidato, Selecao } from '../types';
import { doMes, grafiaDoMotivo } from './relatorioMensal';
import { ehRealizada } from './selecao';
import { motivosDesistencia } from './indicadores';
import { MOTIVOS_NAO_CONTRATACAO, CONTRATACOES, rotuloDoResultado, naoContratadoDeFato } from './candidatos';
import { normalizeKey } from '../lib/spreadsheetImport';
import { MESES_LONGOS } from './filtroIndicadores';

/** Célula do write-excel-file (só o que usamos). `value: null` = vazia. */
export interface Celula {
  type?: StringConstructor | NumberConstructor;
  value: string | number | null;
  fontWeight?: 'bold';
  textColor?: string;
  backgroundColor?: string;
}
export interface Aba { sheet: string; columns: { width: number }[]; data: Celula[][]; stickyRowsCount?: number }

const CABECALHO = { fontWeight: 'bold' as const, textColor: '#ffffff', backgroundColor: '#1e293b' };
const txt = (v: string, negrito = false): Celula => ({ type: String, value: v || null, ...(negrito ? { fontWeight: 'bold' as const } : {}) });
const num = (v: number, negrito = false): Celula => ({ type: Number, value: v, ...(negrito ? { fontWeight: 'bold' as const } : {}) });
const cab = (titulos: string[]): Celula[] => titulos.map(t => ({ type: String, value: t, ...CABECALHO }));

/**
 * As seleções que entram no Excel do mês — e cujos candidatos se leem. Pela
 * seleção, não por faixa de `dataISO`: candidato antigo sem ela sumia do
 * Excel sem aviso (auditoria de 03/12/2026).
 */
export const selecoesDoExcel = (selecoes: Selecao[], ano: number, mes: number): Selecao[] => {
  const noMes = doMes(ano, mes);
  return selecoes.filter(s => noMes(s.data) && ehRealizada(s));
};

/** Quantas pessoas a aba Pessoas listou (para o registro do download, sem nomes). */
export const pessoasNoExcel = (abas: Aba[]): number => {
  const linhas = abas.find(a => a.sheet === 'Pessoas')?.data || [];
  return linhas.slice(1).filter(l => l.length > 1).length; // a linha de "nenhum" tem uma célula só
};

const GRAFIA_NAO_CONTRATACAO = new Map(MOTIVOS_NAO_CONTRATACAO.map(m => [normalizeKey(m), m]));
// Sem contratação lançada: célula vazia, não o "—" do select.
const rotuloContratacao = (c?: string) => (c ? CONTRATACOES.find(o => o.id === c)?.rotulo || c : '');
const ordemBR = (d: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec((d || '').trim()); return m ? Number(m[3] + m[2] + m[1]) : 0; };
const porNome = (a: string, b: string) => a.localeCompare(b, 'pt-BR');

interface Linha { nome: string; selecoes: number; contratados: number; naoContratados: number; desistencias: number }

export function excelDoMes(e: {
  ano: number; mes: number;
  /** "Colégio" / "Universidade", para o título. */
  unidade: string;
  /** As seleções da unidade (o recorte do mês é feito aqui). */
  selecoes: Selecao[];
  /** Os candidatos lidos para o mês; os de seleção fora do recorte ficam de fora. */
  candidatos: Candidato[];
  /** Vagas concluídas no mês — é o "contratados" do PDF. */
  vagasConcluidas: number;
}): Aba[] {
  const realizadas = selecoesDoExcel(e.selecoes, e.ano, e.mes);
  const porId = new Map(realizadas.map(s => [s.id, s]));
  const doRecorte = e.candidatos.filter(c => porId.has(c.selecaoId));
  const naoContratados = doRecorte.filter(naoContratadoDeFato);
  const naoPorSelecao = new Map<string, number>();
  for (const c of naoContratados) naoPorSelecao.set(c.selecaoId, (naoPorSelecao.get(c.selecaoId) || 0) + 1);

  // ── Resumo ──
  const agrupar = (chave: (s: Selecao) => string): Linha[] => {
    const m = new Map<string, Linha>();
    for (const s of realizadas) {
      const nome = chave(s).trim() || '—';
      const k = normalizeKey(nome);
      const l = m.get(k) || { nome, selecoes: 0, contratados: 0, naoContratados: 0, desistencias: 0 };
      l.selecoes++;
      l.contratados += Number(s.contratados) || 0;
      l.naoContratados += naoPorSelecao.get(s.id) || 0;
      l.desistencias += Number(s.desistiram) || 0;
      m.set(k, l);
    }
    return [...m.values()].sort((a, b) => porNome(a.nome, b.nome));
  };
  const total = (l: Linha[]): Linha => l.reduce((t, x) => ({ ...t, selecoes: t.selecoes + x.selecoes, contratados: t.contratados + x.contratados,
    naoContratados: t.naoContratados + x.naoContratados, desistencias: t.desistencias + x.desistencias }), { nome: 'Total', selecoes: 0, contratados: 0, naoContratados: 0, desistencias: 0 });
  const tabela = (titulo: string, l: Linha[]): Celula[][] => {
    const t = total(l);
    return [
      cab([titulo, 'Seleções', 'Contratados', 'Não contratados', 'Desistências']),
      ...l.map(x => [txt(x.nome), num(x.selecoes), num(x.contratados), num(x.naoContratados), num(x.desistencias)]),
      [txt(t.nome, true), num(t.selecoes, true), num(t.contratados, true), num(t.naoContratados, true), num(t.desistencias, true)],
    ];
  };
  const motivos = (titulo: string, lista: { name: string; total: number }[], semMotivo: number): Celula[][] => {
    const itens = [...lista, ...(semMotivo > 0 ? [{ name: 'Sem motivo informado', total: semMotivo }] : [])];
    return [
      cab([titulo, 'Quantidade']),
      ...(itens.length ? itens.map(m => [txt(m.name), num(m.total)]) : [[txt('Nenhum no mês'), num(0)]]),
      [txt('Total', true), num(itens.reduce((t, m) => t + m.total, 0), true)],
    ];
  };

  const contaNao = new Map<string, { name: string; total: number }>();
  for (const c of naoContratados) {
    const m = (c.motivoNaoContratado || '').trim();
    if (!m) continue;
    const k = normalizeKey(m);
    const x = contaNao.get(k) || { name: GRAFIA_NAO_CONTRATACAO.get(k) || m, total: 0 };
    x.total++;
    contaNao.set(k, x);
  }
  const motivosNao = [...contaNao.values()].sort((a, b) => b.total - a.total || porNome(a.name, b.name));
  const semMotivoNao = naoContratados.length - motivosNao.reduce((t, m) => t + m.total, 0);
  const motivosDes = motivosDesistencia(realizadas).map(m => ({ ...m, name: grafiaDoMotivo(m.name) }));
  const desistencias = realizadas.reduce((t, s) => t + (Number(s.desistiram) || 0), 0);
  const semMotivoDes = Math.max(0, desistencias - motivosDes.reduce((t, m) => t + m.total, 0));

  const mesLongo = MESES_LONGOS[e.mes - 1] || '';
  const vazio: Celula[] = [];
  const resumo: Celula[][] = [
    [txt(`Seleções de ${mesLongo} de ${e.ano} — ${e.unidade}`, true)],
    [txt('Seleções do mês com resultado lançado para todos (as mesmas do PDF). Contratados = marcados "Contratado" na seleção.')],
    [txt('Vagas concluídas no mês (o "contratados" do PDF)'), num(e.vagasConcluidas)],
    vazio,
    ...tabela('Sede', agrupar(s => s.sede || '')),
    vazio,
    ...tabela('Cargo', agrupar(s => s.cargo || '')),
    vazio,
    ...motivos('Motivo da não contratação', motivosNao, semMotivoNao),
    vazio,
    ...motivos('Motivo da desistência', motivosDes, semMotivoDes),
  ];

  // ── Pessoas ──
  const pessoas = doRecorte
    .filter(c => c.contratado === 'nao' || c.resultado === 'desistiu')
    .map(c => ({ c, s: porId.get(c.selecaoId)! }))
    .sort((a, b) => ordemBR(a.s.data) - ordemBR(b.s.data) || porNome(a.s.cargo || '', b.s.cargo || '') || porNome(a.c.nome, b.c.nome));
  const linhasPessoas: Celula[][] = pessoas.map(({ c, s }) => [
    txt(s.data), txt(c.nome), txt(s.cargo || ''), txt(s.sede || ''),
    txt(rotuloDoResultado(c.resultado)), txt(rotuloContratacao(c.contratado)),
    txt(c.resultado === 'desistiu' ? (c.motivo || '').trim() || 'Sem motivo informado' : ''),
    txt(naoContratadoDeFato(c) ? (c.motivoNaoContratado || '').trim() || 'Sem motivo informado' : ''),
  ]);

  return [
    { sheet: 'Resumo do mês', columns: [{ width: 44 }, { width: 12 }, { width: 14 }, { width: 16 }, { width: 14 }], data: resumo },
    {
      sheet: 'Pessoas', stickyRowsCount: 1,
      columns: [{ width: 12 }, { width: 34 }, { width: 28 }, { width: 20 }, { width: 22 }, { width: 16 }, { width: 40 }, { width: 40 }],
      data: [
        cab(['Data', 'Nome', 'Cargo', 'Sede', 'Resultado', 'Contratação', 'Motivo da desistência', 'Motivo da não contratação']),
        ...(linhasPessoas.length ? linhasPessoas : [[txt('Nenhum candidato não contratado ou desistente neste mês.')]]),
      ],
    },
  ];
}
