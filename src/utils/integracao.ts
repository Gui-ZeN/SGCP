/**
 * Vaga concluída → Integração (29/10/2026). Até aqui a conclusão só levava a
 * pessoa à Experiência; a Integração dependia de planilha, e de julho em diante
 * (quando a Universidade passou a concluir pelo sistema) quase ninguém entrou
 * lá. Decisão do Guilherme: toda vaga concluída com aprovado entra, sem opção,
 * como "Não realizado" — a não ser que a pessoa já esteja na Integração.
 */
import type { Experiencia, Integracao, Vaga } from '../types';
import { normalizarNome } from './catalogo';

export function integracaoDaVaga(
  vaga: Pick<Vaga, 'vaga' | 'setor' | 'sede' | 'solicitante' | 'codigo'>,
  nome: string,
  admissao: string,
): Omit<Integracao, 'id'> {
  return {
    nome: nome.trim(),
    funcao: vaga.vaga,
    setor: vaga.setor || '',
    sede: vaga.sede,
    admissao,
    supervisor: vaga.solicitante || '',
    status: 'Não realizado',
    observacao: `Veio da vaga nº ${vaga.codigo}.`,
  };
}

/**
 * A vaga salva pelo Editar ficou concluída com aprovado, e ele ainda não está na
 * Integração? Só o botão Concluir criava: preencher o aprovado depois, ou concluir
 * pelo Status, deixava a pessoa de fora (04/11/2026). Sem data de admissão: o Editar
 * não pergunta, e o RH preenche na Integração.
 */
export function integracaoAoEditar(
  vaga: Pick<Vaga, 'vaga' | 'setor' | 'sede' | 'solicitante' | 'codigo' | 'status' | 'aprovado'>,
  campos: Partial<Pick<Vaga, 'status' | 'aprovado'>>,
  integracoes: Pick<Integracao, 'nome'>[],
): Omit<Integracao, 'id'> | null {
  const status = campos.status ?? vaga.status, nome = (campos.aprovado ?? vaga.aprovado ?? '').trim();
  if (status !== 'FECHADA' || !nome || jaNaIntegracao(nome, integracoes)) return null;
  return integracaoDaVaga(vaga, nome, '');
}

/** Já está na Integração? Pelo nome, sem acento nem caixa (a Integração não guarda matrícula). */
export function jaNaIntegracao(nome: string, integracoes: Pick<Integracao, 'nome'>[]): boolean {
  const alvo = normalizarNome(nome);
  return !!alvo && integracoes.some(i => normalizarNome(i.nome) === alvo);
}

/**
 * Faltou e foi remarcada (16/11/2026): volta a "Não realizado" com a nova data
 * em "Quando", e a observação guarda a falta — senão o histórico sumia.
 */
export function remarcacao(i: Pick<Integracao, 'dataIntegracao' | 'observacao'>, novaData: string, hojeBR: string): Pick<Integracao, 'status' | 'dataIntegracao' | 'observacao'> {
  const nota = `Faltou em ${(i.dataIntegracao || '').trim() || hojeBR}; remarcada para ${novaData.trim()}.`;
  return { status: 'Não realizado', dataIntegracao: novaData.trim(), observacao: [(i.observacao || '').trim(), nota].filter(Boolean).join(' ') };
}

/** Data do seletor (AAAA-MM-DD) e horário opcional (HH:MM) → texto de "Quando", no formato que o RH já usa: "26/11/2026 às 14h". */
export function quandoTexto(iso: string, hora: string): string {
  const [a, m, d] = iso.split('-');
  const [h, min] = hora.split(':');
  return `${d}/${m}/${a}` + (h ? ` às ${Number(h)}h${min && min !== '00' ? min : ''}` : '');
}

/**
 * Vaga concluída → Experiência, automática como a Integração (18/11/2026). Antes
 * dependia de uma caixa no Concluir, e o Editar nunca criava: de setembro a
 * novembro, 3 a 4 aprovados por mês e por unidade ficaram de fora.
 */
export function experienciaDaVaga(
  vaga: Pick<Vaga, 'id' | 'vaga' | 'setor' | 'sede' | 'solicitante' | 'codigo'>,
  nome: string,
  admissao: string,
  observacoes = '',
): Omit<Experiencia, 'id' | 'termino1' | 'termino2'> {
  return {
    colaborador: nome.trim(),
    funcao: vaga.vaga,
    setor: vaga.setor || '',
    sede: vaga.sede,
    dataAdmissao: admissao,
    supervisor: vaga.solicitante || '',
    status: 'EM_ANALISE',
    observacoes: observacoes.trim(),
    vagaId: vaga.id,
    vagaCodigo: vaga.codigo,
  };
}

/** Pelo Editar: mesma regra da Integração. Sem admissão — o Editar não pergunta, o RH preenche na Experiência. */
export function experienciaAoEditar(
  vaga: Pick<Vaga, 'id' | 'vaga' | 'setor' | 'sede' | 'solicitante' | 'codigo' | 'status' | 'aprovado'>,
  campos: Partial<Pick<Vaga, 'status' | 'aprovado'>>,
  experiencias: Pick<Experiencia, 'colaborador'>[],
): Omit<Experiencia, 'id' | 'termino1' | 'termino2'> | null {
  const status = campos.status ?? vaga.status, nome = (campos.aprovado ?? vaga.aprovado ?? '').trim();
  if (status !== 'FECHADA' || !nome || jaNaExperiencia(nome, experiencias)) return null;
  return experienciaDaVaga(vaga, nome, '');
}

export function jaNaExperiencia(nome: string, experiencias: Pick<Experiencia, 'colaborador'>[]): boolean {
  return jaNaIntegracao(nome, experiencias.map(e => ({ nome: e.colaborador })));
}
