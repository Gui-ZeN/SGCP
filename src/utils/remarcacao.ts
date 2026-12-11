/**
 * Remarcar um candidato (pedido do RH, decisão do Guilherme em 11/12/2026):
 * "marcamos o processo e a pessoa não pode vir e pede para remarcar — para não
 * ficar Ausente". O candidato do dia original fica "Remarcado para dd/mm" e
 * sai das contas desse dia; no dia novo entra outro candidato, "convocado".
 * Aqui só as regras puras; quem grava é App › remarcarCandidato.
 */
import type { Candidato, Selecao } from '../types';
import { normalizarNome } from './catalogo';
import { normalizarTelefone } from './bancoCandidatos';

/** DD/MM/AAAA → AAAA-MM-DD ('' se não for data). */
export const isoDeBR = (br: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((br || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
/** AAAA-MM-DD → DD/MM/AAAA ('' se não for data). */
export const brDeIso = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/**
 * O erro da nova data, ou null. `novaISO` vem do seletor de data; `hojeISO`,
 * de `dataISOLocal()`. Hoje vale (a pessoa pode vir à tarde); passado e o
 * próprio dia da seleção, não.
 */
export function erroDaNovaData(novaISO: string, dataDoDiaBR: string, hojeISO: string): string | null {
  if (!brDeIso(novaISO)) return 'Escolha a nova data.';
  if (novaISO < hojeISO) return 'Essa data já passou. Escolha hoje ou um dia à frente.';
  if (novaISO === isoDeBR(dataDoDiaBR)) return 'É o mesmo dia desta seleção. Escolha outro dia.';
  return null;
}

/**
 * A seleção do dia novo que recebe a pessoa, se já existir — "a mesma vaga":
 *  - a original tem vagas (`vagaIds`): a do dia novo atende TODAS elas. Basta
 *    a vaga para dizer cargo e sede; se atendesse só parte, a pessoa chamada
 *    para a vaga B cairia numa seleção que não é dela;
 *  - sem vagas (o pedagógico chama "Professor(a)" sem vaga): mesmo cargo, mesma
 *    sede e mesma origem (geral/pedagógico), sem ligar para acento e caixa.
 *    Não exige que a do dia novo esteja sem vaga: mesmo cargo na mesma sede é
 *    a mesma chamada.
 * Mais de uma: a agendada primeiro (a realizada já fechou os números).
 */
export function selecaoDestino(selecoes: Selecao[], origem: Selecao, novaDataBR: string): Selecao | undefined {
  const vagas = origem.vagaIds || [];
  const mesma = (s: Selecao) => vagas.length
    ? vagas.every(id => s.vagaIds?.includes(id))
    : normalizarNome(s.cargo) === normalizarNome(origem.cargo)
      && normalizarNome(s.sede) === normalizarNome(origem.sede)
      && s.origem === origem.origem;
  const candidatas = selecoes.filter(s => s.id !== origem.id && s.data === novaDataBR && mesma(s));
  return candidatas.find(s => s.status === 'agendado') || candidatas[0];
}

/**
 * A seleção do dia novo, quando ainda não existe: os mesmos cargo, sede,
 * vagas, origem, setor, gestor e responsável da original, agendada, com a
 * pessoa remarcada como o 1º convocado (os números passam a sair da lista).
 */
export function novaSelecaoDaRemarcacao(origem: Selecao, novaDataBR: string): Omit<Selecao, 'id'> {
  return {
    data: novaDataBR, cargo: origem.cargo, sede: origem.sede, origem: origem.origem,
    setor: origem.setor || '', gestor: origem.gestor || '', responsavel: origem.responsavel || '',
    vagaIds: origem.vagaIds || [], vagaCodigos: origem.vagaCodigos || [],
    ...(origem.escopo ? { escopo: origem.escopo } : {}),
    convocados: 1, compareceram: 0, ausentes: 0, desistiram: 0, contratados: 0,
    status: 'agendado',
  };
}

/**
 * A pessoa já está no dia novo? (2º clique, ou nova tentativa depois de uma
 * falha no meio). Mesma pessoa só com os telefones batendo, ou com o mesmo
 * nome e NENHUM dos dois com telefone (auditoria de 11/12/2026):
 *  - 'nao'     → não está: inclui (telefones diferentes = outra pessoa);
 *  - 'mesma'   → mesmo telefone: não inclui, e a original pode ser marcada;
 *  - 'nome'    → mesmo nome, nenhum telefone: conta como ela, mas pode ser
 *                homônimo — não inclui, marca e AVISA para conferir;
 *  - 'duvida'  → mesmo nome, só um dos dois com telefone: não dá para dizer.
 *                Não inclui nem marca a original (ela não estaria em lugar
 *                nenhum) — avisa e o RH decide.
 */
export type PresencaNoDestino = 'nao' | 'mesma' | 'nome' | 'duvida';
export function jaConvocadaNoDestino(lista: Pick<Candidato, 'nome' | 'telefone'>[], pessoa: Pick<Candidato, 'nome' | 'telefone'>): PresencaNoDestino {
  const tel = normalizarTelefone(pessoa.telefone);
  const nome = normalizarNome(pessoa.nome);
  if (tel && lista.some(c => normalizarTelefone(c.telefone) === tel)) return 'mesma';
  const xaras = lista.filter(c => normalizarNome(c.nome) === nome);
  if (!tel && xaras.some(c => !normalizarTelefone(c.telefone))) return 'nome';
  // Mesmo nome e um lado sem telefone. (Os dois com telefones diferentes: outra pessoa.)
  if (xaras.some(c => !tel || !normalizarTelefone(c.telefone))) return 'duvida';
  return 'nao';
}

/**
 * Seleção de números DIGITADOS e sem nomes não recebe a pessoa (auditoria de
 * 11/12/2026): o 1º nome passa os números a sair da lista, e os convocados
 * digitados virariam 1. Devolve a mensagem de recusa, ou null.
 */
export function recusaDoDestino(destino: Pick<Selecao, 'data' | 'convocados' | 'numerosPelaLista'>, listaDoDestino: unknown[]): string | null {
  if (destino.numerosPelaLista || listaDoDestino.length > 0 || !(Number(destino.convocados) > 0)) return null;
  return `A seleção de ${destino.data.slice(0, 5)} tem números lançados sem nomes. Lance os nomes nela antes, ou escolha outra data.`;
}

/**
 * As seleções que a remarcação enxerga: as da tela mais as que ela mesma
 * criou nesta sessão e a escuta ainda não trouxe (auditoria de 11/12/2026:
 * duas remarcações seguidas para um dia sem seleção criavam duas).
 */
/**
 * As criadas que a escuta já trouxe saem da lista (auditoria de 11/12/2026):
 * se alguém excluir a seleção depois, ela não pode "ressuscitar" como destino
 * — a pessoa seria gravada numa seleção que não existe mais.
 */
export function aindaNaoVistas(criadas: Selecao[], daTela: Selecao[]): Selecao[] {
  const ids = new Set(daTela.map(s => s.id));
  return criadas.filter(s => !ids.has(s.id));
}

export function selecoesConhecidas(daTela: Selecao[], criadas: Selecao[]): Selecao[] {
  const ids = new Set(daTela.map(s => s.id));
  return [...daTela, ...criadas.filter(s => !ids.has(s.id))];
}

/** O que o candidato do dia novo leva da linha original (auditoria de 11/12/2026: a contratação se perdia). */
export function extrasDaRemarcacao(c: Pick<Candidato, 'telefone' | 'vagaId' | 'contratado' | 'motivoNaoContratado'>): Pick<Candidato, 'telefone' | 'vagaId' | 'contratado' | 'motivoNaoContratado'> {
  return {
    ...(c.telefone ? { telefone: c.telefone } : {}),
    ...(c.vagaId ? { vagaId: c.vagaId } : {}),
    // Só Contratado/Banco vão junto: "Não contratado" é avaliação de um dia em
    // que a pessoa não foi avaliada, e no dia novo contaria como não contratado
    // ainda convocada (auditoria de 11/12/2026).
    ...(c.contratado === 'sim' || c.contratado === 'banco' ? { contratado: c.contratado } : {}),
  };
}
