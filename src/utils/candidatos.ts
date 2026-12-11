/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Candidatos de um dia de seleção — as abas nominais da planilha de Seleções
 * ("GERAL 2026", "PEDAGÓGICO 2026") trazidas para o sistema.
 *
 * Os números do dia (convocados, compareceram…) SAEM DA LISTA. Antes o RH
 * lançava o nome numa aba e contava de novo na QUANTI, e as duas não batiam:
 * medido em 23/09/2026 em 120 dias de 2026, "ausentes" só batia em 91 e
 * "compareceram" em 83 — quem desistiu na entrevista entrava ora como
 * ausente, ora não.
 *
 * Decisões de 23/09/2026:
 *  - compareceram = todos menos Ausente (e menos quem ainda está sem resultado);
 *  - desistiu COMPARECEU: veio, e depois desistiu;
 *  - contratação é campo à parte do resultado.
 */
import type { Selecao } from '../types';
import { normalizeKey } from '../lib/spreadsheetImport';

export type ResultadoCandidato =
  | 'convocado' | 'ausente' | 'compareceu' | 'aprovado'
  | 'r_observacao' | 'r_restricao' | 'risco' | 'fora_perfil' | 'desistiu'
  | 'sem_interesse' | 'sem_retorno' | 'trabalhando' | 'remarcado';

export const RESULTADOS: { id: ResultadoCandidato; rotulo: string }[] = [
  { id: 'convocado', rotulo: 'Convocado (sem resultado)' },
  { id: 'ausente', rotulo: 'Ausente' },
  // Pedido do RH (07/12/2026): contam como NÃO compareceu (ver `naoCompareceu`).
  { id: 'sem_interesse', rotulo: 'Sem interesse na vaga' },
  { id: 'sem_retorno', rotulo: 'Sem retorno' },
  { id: 'trabalhando', rotulo: 'Trabalhando atualmente' },
  // Pedido do RH (11/12/2026): ver `foiRemarcado`.
  { id: 'remarcado', rotulo: 'Remarcado' },
  { id: 'compareceu', rotulo: 'Compareceu' },
  { id: 'aprovado', rotulo: 'Aprovado' },
  { id: 'r_observacao', rotulo: 'R. Observação' },
  { id: 'r_restricao', rotulo: 'R. Restrição' },
  { id: 'risco', rotulo: 'Risco' },
  { id: 'fora_perfil', rotulo: 'Fora do perfil' },
  { id: 'desistiu', rotulo: 'Desistiu' },
];

export const rotuloDoResultado = (id: ResultadoCandidato) => RESULTADOS.find(r => r.id === id)?.rotulo || id;

/**
 * Não veio à seleção (Guilherme, 07/12/2026): Ausente e os três resultados de
 * quem nem chegou a vir — somam em `ausentes`, nunca em compareceram nem em
 * desistiram.
 */
const NAO_COMPARECEU = new Set<string>(['ausente', 'sem_interesse', 'sem_retorno', 'trabalhando']);
export const naoCompareceu = (resultado: string) => NAO_COMPARECEU.has(resultado);
/**
 * Remarcado (pedido do RH, decisão do Guilherme em 11/12/2026): a pessoa não
 * pôde vir e pediu outro dia. Não é falta. SAI de todas as contas do dia
 * original — não é convocado, ausente, compareceu, desistiu nem contratado —
 * e conta só no dia novo, onde entra outro candidato, "convocado"
 * (App › remarcarCandidato). ⚠️ Todo cálculo que lê a lista de candidatos
 * tira o remarcado ANTES de contar: um resultado desconhecido cai em
 * "compareceu" (lista − ausentes − pendentes).
 */
export const foiRemarcado = (resultado: string) => resultado === 'remarcado';
/** "Remarcado para 18/12" — dia e mês da nova data (DD/MM/AAAA). */
export const rotuloRemarcado = (remarcadoPara?: string) =>
  remarcadoPara ? `Remarcado para ${remarcadoPara.slice(0, 5)}` : 'Remarcado';
/** "Não veio" no Kanban: quem já está num "não veio" específico mantém; o resto vira Ausente. */
export const resultadoAoNaoVir = <R extends string>(atual: R): R | 'ausente' => (naoCompareceu(atual) ? atual : 'ausente');

/** Meios de contato tentados com quem ficou "Sem retorno" (07/12/2026). */
export const MEIOS_DE_CONTATO = ['WhatsApp', 'Ligação', 'SMS', 'E-mail'];

/** Resultados que pedem o motivo (a mesma lista MOTIVOS_DESISTENCIA). */
export const temMotivo = (r: string) => r === 'desistiu' || r === 'sem_interesse';

/**
 * Troca de resultado feita FORA da tabela (Kanban da vaga): a mesma limpeza
 * do `comMudanca` da tabela — motivo só em Desistiu/Sem interesse, contatos só
 * em Sem retorno. Sem isso, um motivo velho do "Sem interesse" passava a contar
 * como motivo de DESISTÊNCIA quando o Kanban marcava "Desistiu" (auditoria de
 * 07/12/2026). Só mexe quando o resultado muda. A nova data do remarcado
 * (`remarcadoPara`) só existe enquanto ele é "Remarcado" (11/12/2026).
 */
export function limparAoTrocarResultado<C extends { resultado?: string; motivo?: string; contatos?: string[]; remarcadoPara?: string }>(campos: C): C {
  if (campos.resultado === undefined) return campos;
  return {
    ...campos,
    ...(temMotivo(campos.resultado) ? {} : { motivo: '' }),
    ...(campos.resultado === 'sem_retorno' ? {} : { contatos: [] }),
    ...(foiRemarcado(campos.resultado) ? {} : { remarcadoPara: '' }),
  };
}

export type Contratacao = 'sim' | 'banco' | 'nao' | '';

export const CONTRATACOES: { id: Contratacao; rotulo: string }[] = [
  { id: '', rotulo: '—' },
  { id: 'sim', rotulo: 'Contratado' },
  { id: 'banco', rotulo: 'Banco' },
  { id: 'nao', rotulo: 'Não contratado' },
];

/** As colunas de motivo da aba QUANTI Geral, na grafia do cabeçalho. */
export const MOTIVOS_DESISTENCIA = [
  'Já está trabalhando / Recebendo seguro',
  'Recebeu uma proposta melhor / Conseguiu outro emprego',
  'Não ter refeição / alimentação',
  'Sem interesse na vaga',
  'Local de trabalho distante',
  'Horário da vaga', // pedido do RH (04/11/2026): ia só na observação, e o motivo ficava vazio
  'Motivos pessoais',
  'Não compareceu para os testes',
  'Informou que o salário é abaixo do atual / mercado',
  'Não compareceu para admissão / Sem retorno ao RH',
  'Documentação incompleta',
  'Sem disponibilidade para se deslocar entre as sedes',
];

/**
 * Por que a pessoa ficou "Não contratado" (pedido do RH, aprovado em
 * 03/12/2026). Lista fixa; opcional, como o da desistência — quem fica sem
 * motivo aparece nas pendências (utils/pendenciasDoMes.ts).
 */
export const MOTIVOS_NAO_CONTRATACAO = [
  'Reprovado na entrevista com o gestor',
  'Não passou nos testes',
  // Texto neutro (revisão de segurança, 03/12/2026): vai ao lado do nome no
  // Excel, que circula por e-mail; "restrição no histórico" sugeria antecedentes.
  'Não aprovado na análise de referências',
  'Perfil não adequado à vaga',
  'Documentação pendente ou irregular',
  'Pretensão salarial incompatível',
  'Vaga preenchida por outro candidato',
  'Vaga cancelada ou suspensa',
  'Não retornou o contato',
];

/** O mínimo que o cálculo precisa de cada candidato. */
export interface CandidatoDoDia {
  resultado: ResultadoCandidato;
  contratado?: Contratacao;
  /** Rótulo do motivo, quando desistiu ou ficou "Sem interesse na vaga". */
  motivo?: string;
  /** Rótulo do motivo, quando "Não contratado". Campo à parte do `motivo` (que é da desistência). */
  motivoNaoContratado?: string;
}

/**
 * "Não contratado" que conta como tal (Guilherme, 03/12/2026): quem DESISTIU
 * fica só na desistência — o motivo dela basta; não pede motivo de não
 * contratação nem entra nessa contagem.
 */
export const naoContratadoDeFato = (c: Pick<CandidatoDoDia, 'contratado' | 'resultado'>) =>
  c.contratado === 'nao' && c.resultado !== 'desistiu';

export type NumerosDoDia = Pick<Selecao, 'convocados' | 'compareceram' | 'ausentes' | 'desistiram' | 'contratados' | 'status'>
  & { motivos: Record<string, number>; naoContratados: number; motivosNaoContratacao: Record<string, number>;
    motivosSemInteresse: Record<string, number> };

export function numerosDoDia(todos: CandidatoDoDia[]): NumerosDoDia {
  // Remarcado conta só no dia novo (11/12/2026): fora até do total de convocados.
  const candidatos = todos.filter(c => !foiRemarcado(c.resultado));
  const conta = (f: (c: CandidatoDoDia) => boolean) => candidatos.filter(f).length;
  const motivos: Record<string, number> = {};
  const motivosNaoContratacao: Record<string, number> = {};
  const motivosSemInteresse: Record<string, number> = {};
  for (const c of candidatos) {
    if (naoContratadoDeFato(c) && c.motivoNaoContratado?.trim()) {
      const k = normalizeKey(c.motivoNaoContratado);
      motivosNaoContratacao[k] = (motivosNaoContratacao[k] || 0) + 1;
    }
    if (!c.motivo?.trim()) continue;
    // A mesma chave que o import da QUANTI grava — senão o motivo dito no
    // sistema e o importado da planilha virariam duas barras no painel.
    const k = normalizeKey(c.motivo);
    // ⚠️ "Sem interesse na vaga" usa a lista da desistência, mas conta à parte:
    // em `motivos` ele faria `desistentesSemMotivo` (desistiram − soma) mentir.
    if (c.resultado === 'desistiu') motivos[k] = (motivos[k] || 0) + 1;
    else if (c.resultado === 'sem_interesse') motivosSemInteresse[k] = (motivosSemInteresse[k] || 0) + 1;
  }
  const pendentes = conta(c => c.resultado === 'convocado');
  const ausentes = conta(c => naoCompareceu(c.resultado));
  return {
    convocados: candidatos.length,
    ausentes,
    compareceram: candidatos.length - ausentes - pendentes,
    desistiram: conta(c => c.resultado === 'desistiu'),
    contratados: conta(c => c.contratado === 'sim'),
    motivos,
    naoContratados: conta(naoContratadoDeFato),
    motivosNaoContratacao,
    motivosSemInteresse,
    // Um pendente contaria como 0 presente e derrubaria a taxa por algo que só
    // não foi lançado ainda: o dia só entra no funil quando todos têm resultado.
    status: pendentes > 0 ? 'agendado' : 'realizado',
  };
}

/** O que ESTA aba gravou há pouco num candidato (`null` = removido). */
export interface GravacaoRecente<C> { selecaoId: string; campos: Partial<C> | null; quando: number }

/**
 * A lista da seleção com as gravações recentes desta aba por cima.
 *
 * ⚠️ Dois resultados lançados em sequência (auditoria de 27/10/2026): a escuta
 * ainda não tinha trazido o 1º quando o 2º recalculava, e a seleção ficou com
 * 1 ausente de 2 e "agendada". Por cima vai só o recente (`validade`): depois
 * disso a escuta já tem o dado, e uma edição de outra pessoa vale.
 */
export function comGravacoesRecentes<C extends { id: string }>(
  base: C[],
  recentes: Map<string, GravacaoRecente<C>>,
  selecaoId: string,
  agora: number,
  validade = 60_000,
): C[] {
  const porId = new Map(base.map(c => [c.id, c]));
  for (const [id, r] of recentes) {
    if (r.selecaoId !== selecaoId || agora - r.quando > validade) continue;
    if (r.campos === null) porId.delete(id);
    else porId.set(id, { ...porId.get(id), ...r.campos, id } as C);
  }
  return [...porId.values()];
}

/**
 * Os números a gravar na seleção depois de mexer na lista, ou `null` quando ela
 * não é recalculada:
 *  - dia de números digitados (sem `numerosPelaLista`) que já tinha candidatos;
 *  - importada com candidato sem resultado (27/10/2026): a planilha antiga trazia
 *    o nome sem dizer se a pessoa veio, e recalcular faria a seleção realizada
 *    virar "agendada" (fora dos Indicadores) só por corrigir um nome. Fica com
 *    os números da planilha até todos terem resultado — marcar "compareceu"
 *    para todos inventaria 432 presenças em 66 dias (decisão do Guilherme).
 */
export function recalculoDaSelecao(
  selecao: Pick<Selecao, 'numerosPelaLista' | 'importadoDe'>,
  lista: CandidatoDoDia[],
  jaTinha: boolean,
  jaPelaLista = false,
): ReturnType<typeof numerosDoDia> | null {
  if (!selecao.numerosPelaLista && !jaPelaLista && jaTinha) return null;
  const n = numerosDoDia(lista);
  if (selecao.importadoDe && n.status === 'agendado') return null;
  return n;
}
