/**
 * Números do relatório mensal de indicadores do RH (29/10/2026), no modelo do
 * deck que a Universidade monta à mão no Canva ("Indicadores de Setembro"):
 * vagas do mês, funil das seleções por grupo e por cargo, desistências,
 * experiência e integração por sede, treinamentos. Funções puras; a folha sai
 * em utils/relatorioMensalHtml.ts.
 *
 * Conferido com setembro/2026 da Universidade: solicitadas (25), desistentes
 * (17) e o treinamento da Recepção (24 de 30) batem com o deck; o que não bate
 * é lançamento que falta no sistema, e aparece em utils/pendenciasDoMes.ts.
 */
import { rotuloDoSegundoPrazo } from './date';
import type { Vaga, Selecao, Experiencia, Integracao, Treinamento } from '../types';
import { anoMes } from './filtroIndicadores';
import { motivosDesistencia, integracaoPorSede, totalGeral, type CumprimentoSede } from './indicadores';
import { contaComoRealizada, origemDoSetor } from './selecao';
import { MOTIVOS_DESISTENCIA } from './candidatos';
import { normalizeKey } from '../lib/spreadsheetImport';

export type Grupo = 'Infraestrutura' | 'Atendimento' | 'Pedagógico' | 'Administrativo' | 'Seleções Gerais';
export const GRUPOS: Grupo[] = ['Infraestrutura', 'Atendimento', 'Pedagógico', 'Administrativo', 'Seleções Gerais'];

/**
 * Tabela fixa tirada das listas de cargos do deck de setembro (decisão do
 * Guilherme, 29/10/2026). Cargo fora dela: Pedagógico se a seleção é da aba
 * pedagógica (professores do Colégio), senão Seleções Gerais — é o "resto" no
 * deck (I.A.C, Analista de MKT, ASB, TSB).
 */
const CARGOS_DO_GRUPO: [Grupo, string[]][] = [
  ['Infraestrutura', ['asg', 'auxiliar de servicos gerais', 'chefe de manutencao', 'tme', 'encarregado de limpeza']],
  ['Atendimento', ['auxiliar de cantina', 'atendente recepcionista', 'recepcionista']],
  ['Pedagógico', ['assistente de secretaria', 'assistente de laboratorio', 'auxiliar de laboratorio', 'agente academico', 'apoio de coordenacao']],
  ['Administrativo', ['auxiliar de departamento pessoal', 'auxiliar de dp', 'assistente de tesouraria', 'assistente de rh',
    'assistente administrativo', 'assistente adm', 'apoio administrativo']],
];

// Os motivos são gravados pela chave normalizada ("nao compareceu para os testes"): volta a grafia da lista.
const GRAFIA_DO_MOTIVO = new Map(MOTIVOS_DESISTENCIA.map(m => [normalizeKey(m), m]));
export const grafiaDoMotivo = (k: string) => GRAFIA_DO_MOTIVO.get(k) || k.charAt(0).toUpperCase() + k.slice(1);

const norm = (s?: string) => (s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function grupoDoCargo(cargo: string, origem?: string): Grupo {
  const n = norm(cargo);
  for (const [grupo, prefixos] of CARGOS_DO_GRUPO) if (prefixos.some(p => n === p || n.startsWith(p + ' '))) return grupo;
  return origem === 'pedagogico' ? 'Pedagógico' : 'Seleções Gerais';
}

/** `contratados`: vagas concluídas no mês, não a marcação nas seleções (ver `dadosDoRelatorio`). Por cargo, fica 0. */
export interface Funil { convocados: number; presentes: number; ausentes: number; desistentes: number; contratados: number }
export interface FunilDoCargo extends Funil { cargo: string; grupo: Grupo }

export interface ExperienciaDaSede {
  sede: string;
  /** Avaliações (45 ou 90 dias) que venceram no mês. */
  programadas: number;
  /** Com desfecho lançado. */
  realizadas: number;
  prorrogadas: number;
  efetivadas: number;
  desligados: number;
  pediram: number;
  /** Venceu e continua sem desfecho no sistema. */
  semDesfecho: number;
  /** Do mês, mas ainda não chegou o dia (relatório do mês corrente): fora da participação. */
  aVencer: number;
}

/** `ids`: as turmas somadas — de onde vêm as fotos anexadas para o destaque. */
export interface TreinamentoDoMes { tema: string; previstos: number; presentes: number; turmas: number; sedes: string[]; ids: string[] }

export interface DadosDoRelatorio {
  vagas: { solicitadas: number; fechadas: number; mediaDias: number | null };
  selecao: { total: Funil; grupos: { grupo: Grupo; total: Funil; cargos: string[] }[]; cargos: FunilDoCargo[]; motivos: { name: string; total: number }[] };
  experiencia: ExperienciaDaSede[];
  /** null = unidade sem integração no mês. */
  integracao: { geral: CumprimentoSede; sedes: CumprimentoSede[] } | null;
  treinamentos: TreinamentoDoMes[];
}

/** DD/MM/AAAA ou AAAA-MM-DD → AAAA-MM-DD, para comparar com hoje. */
const isoDe = (d?: string) => {
  const s = (d || '').trim(), br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  return br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : s.slice(0, 10);
};
export const doMes = (ano: number, mes: number) => (d?: string) => { const am = anoMes(d); return !!am && am[0] === ano && am[1] === mes; };
const vazio = (): Funil => ({ convocados: 0, presentes: 0, ausentes: 0, desistentes: 0, contratados: 0 });
const somar = (f: Funil, s: Selecao) => {
  f.convocados += Number(s.convocados) || 0; f.presentes += Number(s.compareceram) || 0;
  f.ausentes += Number(s.ausentes) || 0; f.desistentes += Number(s.desistiram) || 0;
};

/**
 * Experiência pelas avaliações que VENCERAM no mês (1º ou 2º período), com o
 * desfecho lido do status atual: no 1º período, quem seguiu (prorrogado ou já
 * efetivado) conta como prorrogação; no 2º, efetivado é efetivação. Encerrado
 * separa quem pediu para sair de quem foi desligado. Sem desfecho e com o dia
 * ainda por vir (mês corrente) é "a vencer", não pendência.
 */
export type DesfechoDaAvaliacao = 'pediram' | 'desligados' | 'prorrogadas' | 'efetivadas' | 'aVencer' | 'semDesfecho';
/** A avaliação que vence no mês e o desfecho dela; null = não vence no mês. Ver experienciaDoMes. */
export function avaliacaoDoMes(e: Experiencia, ano: number, mes: number, hojeISO: string): { desfecho: DesfechoDaAvaliacao; vence: string; marco: string } | null {
  const noMes = doMes(ano, mes);
  const primeiro = noMes(e.termino1), segundo = noMes(e.termino2);
  if (!primeiro && !segundo) return null;
  const vence = primeiro ? e.termino1 : e.termino2, marco = primeiro ? '45 dias' : rotuloDoSegundoPrazo(e.escopo);
  const desfecho: DesfechoDaAvaliacao = e.status === 'ENCERRADO' ? (e.tipoEncerramento === 'a_pedido' ? 'pediram' : 'desligados')
    : primeiro && e.status !== 'EM_ANALISE' ? 'prorrogadas'
    : segundo && e.status === 'EFETIVADO' ? 'efetivadas'
    : isoDe(vence) >= hojeISO ? 'aVencer' : 'semDesfecho';
  return { desfecho, vence, marco };
}

/**
 * As avaliações da pessoa no mês. Na Universidade os prazos ficam a 30 dias um
 * do outro e os dois podem cair no mesmo mês: quem já passou do 1º tem as duas.
 */
export function avaliacoesDoMes(e: Experiencia, ano: number, mes: number, hojeISO: string) {
  const a = avaliacaoDoMes(e, ano, mes, hojeISO);
  if (!a) return [];
  const noMes = doMes(ano, mes);
  if (!noMes(e.termino1) || !noMes(e.termino2) || (e.status !== 'PRORROGADO' && e.status !== 'EFETIVADO')) return [a];
  const desfecho: DesfechoDaAvaliacao = e.status === 'EFETIVADO' ? 'efetivadas' : isoDe(e.termino2) >= hojeISO ? 'aVencer' : 'semDesfecho';
  return [a, { desfecho, vence: e.termino2, marco: rotuloDoSegundoPrazo(e.escopo) }];
}

export function experienciaDoMes(lista: Experiencia[], ano: number, mes: number, hojeISO: string): ExperienciaDaSede[] {
  const porSede = new Map<string, ExperienciaDaSede>();
  for (const e of lista) {
    for (const a of avaliacoesDoMes(e, ano, mes, hojeISO)) {
      const sede = (e.sede || '').trim() || '—';
      const l = porSede.get(sede) || { sede, programadas: 0, realizadas: 0, prorrogadas: 0, efetivadas: 0, desligados: 0, pediram: 0, semDesfecho: 0, aVencer: 0 };
      l.programadas++;
      l[a.desfecho]++;
      if (a.desfecho !== 'aVencer' && a.desfecho !== 'semDesfecho') l.realizadas++;
      porSede.set(sede, l);
    }
  }
  return [...porSede.values()].sort((a, b) => b.programadas - a.programadas || a.sede.localeCompare(b.sede, 'pt-BR'));
}

/** Treinamentos do mês somados por tema: o mesmo tema em várias sessões é uma ação só no deck (Recepção: 15 + 15). */
export function treinamentosDoMes(lista: Treinamento[], ano: number, mes: number): TreinamentoDoMes[] {
  const noMes = doMes(ano, mes);
  const porTema = new Map<string, TreinamentoDoMes>();
  for (const t of lista) {
    if (!noMes(t.dataInicio)) continue;
    const k = norm(t.tema);
    const l = porTema.get(k) || { tema: (t.tema || '').trim(), previstos: 0, presentes: 0, turmas: 0, sedes: [], ids: [] };
    l.previstos += Number(t.qtdPrevista) || 0; l.presentes += Number(t.qtdRealizada) || 0; l.turmas++; l.ids.push(t.id);
    for (const s of t.sedes?.length ? t.sedes : [t.unidade]) if (s && !l.sedes.includes(s)) l.sedes.push(s);
    porTema.set(k, l);
  }
  return [...porTema.values()].sort((a, b) => b.previstos - a.previstos);
}

export function dadosDoRelatorio(e: {
  ano: number; mes: number;
  vagas: Vaga[]; selecoes: Selecao[]; experiencias: Experiencia[]; integracoes: Integracao[]; treinamentos: Treinamento[];
  comIntegracao: boolean;
  /** AAAA-MM-DD; o que vence a partir de hoje ainda não é pendência. */
  hojeISO: string;
}): DadosDoRelatorio {
  const noMes = doMes(e.ano, e.mes);

  // Vagas: cancelada fica fora de todo indicador (27/10/2026).
  const vagas = e.vagas.filter(v => v.status !== 'CANCELADA');
  const fechadas = vagas.filter(v => v.status === 'FECHADA' && noMes(v.conclusao));
  const comTempo = fechadas.filter(v => (v.tempoProcesso || 0) > 0);

  const doMesSel = e.selecoes.filter(s => noMes(s.data));
  // Dia todo remarcado não aconteceu: sem linha zerada (11/12/2026).
  const realizadas = doMesSel.filter(contaComoRealizada);

  const total = vazio();
  const porCargo = new Map<string, FunilDoCargo & { pedagogico: boolean }>();
  for (const s of realizadas) {
    somar(total, s);
    const k = norm(s.cargo);
    const l = porCargo.get(k) || { cargo: (s.cargo || '—').trim(), grupo: 'Seleções Gerais' as Grupo, pedagogico: false, ...vazio() };
    somar(l, s);
    if (s.origem === 'pedagogico') l.pedagogico = true;
    porCargo.set(k, l);
  }
  // Grupo pelo cargo inteiro, não pela 1ª seleção que chegou: o mesmo cargo nas
  // duas abas cai em Pedagógico em qualquer ordem (auditoria, 29/10/2026).
  const cargos: FunilDoCargo[] = [...porCargo.values()]
    .map(({ pedagogico, ...c }) => ({ ...c, grupo: grupoDoCargo(c.cargo, pedagogico ? 'pedagogico' : 'geral') }))
    .sort((a, b) => b.convocados - a.convocados);
  // Contratados = vagas concluídas no mês, no grupo do cargo da vaga (decisão do
  // Guilherme, 30/10/2026): a Universidade não marca "Contratado" no Resumo do
  // Dia — setembro dava 0 pelas seleções e 14 pelas vagas.
  const contratadasPorGrupo = new Map<Grupo, number>();
  for (const v of fechadas) {
    const g = grupoDoCargo(v.vaga, origemDoSetor(v.setor));
    contratadasPorGrupo.set(g, (contratadasPorGrupo.get(g) || 0) + 1);
  }
  total.contratados = fechadas.length;
  const grupos = GRUPOS.map(grupo => {
    const doGrupo = cargos.filter(c => c.grupo === grupo);
    const t = vazio();
    for (const c of doGrupo) { t.convocados += c.convocados; t.presentes += c.presentes; t.ausentes += c.ausentes; t.desistentes += c.desistentes; }
    t.contratados = contratadasPorGrupo.get(grupo) || 0;
    return { grupo, total: t, cargos: doGrupo.map(c => c.cargo) };
  }).filter(g => g.total.convocados > 0 || g.total.contratados > 0);
  const motivos = motivosDesistencia(realizadas).map(m => ({ ...m, name: grafiaDoMotivo(m.name) }));

  const experiencia = experienciaDoMes(e.experiencias, e.ano, e.mes, e.hojeISO);

  let integracao: DadosDoRelatorio['integracao'] = null;
  if (e.comIntegracao) {
    const doMesInt = e.integracoes.filter(i => noMes(i.admissao));
    if (doMesInt.length) {
      const sedes = integracaoPorSede(doMesInt);
      integracao = { geral: totalGeral(sedes), sedes };
    }
  }

  return {
    vagas: {
      solicitadas: vagas.filter(v => noMes(v.solicitacao)).length,
      fechadas: fechadas.length,
      mediaDias: comTempo.length ? Math.round(comTempo.reduce((t, v) => t + (v.tempoProcesso || 0), 0) / comTempo.length) : null,
    },
    selecao: { total, grupos, cargos, motivos },
    experiencia,
    integracao,
    treinamentos: treinamentosDoMes(e.treinamentos, e.ano, e.mes),
  };
}
